// Éclat Live, the presenter screen: what the room sees, on the whole screen. The lobby with the
// game code, each question with its countdown and its four options in the shapes of the phones, the
// right option and the best five once the question is closed, and the podium. The host's buttons
// are on it. It follows the game on its channel and reads it behind the host code, as the page of
// a game does. Nothing here says which option is right before the database closes the question.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Check, Loader2, Lock, Maximize, Minimize, Radio, SkipForward, Square, Trophy, Unlock, X } from "lucide-react";
import { HostCodeForm } from "@/components/admin/HostCodeForm";
import { ShapeIcon } from "@/components/live/LiveShapes";
import { useLivePresenter } from "@/hooks/useLivePresenter";
import { forgetHostCode, useHostCode } from "@/lib/liveHostCode";
import { LIVE_CLASS_LABELS, ordinal } from "@/lib/liveLabels";
import { ANSWER_SHAPES } from "@/lib/liveShapes";
import { fractionLeft, secondsLeft } from "@/lib/liveClock";
import type { LivePlayer, LiveQuestion, LiveStep } from "@/services/live";
import type { LivePublicGame, LiveStanding } from "@/services/livePlayer";
import { cn } from "@/lib/utils";

const points = (n: number) => n.toLocaleString("en-NG");

const OUTLINE = "border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white";
const GHOST = "text-slate-300 hover:bg-slate-800 hover:text-white";
const OPTION_COLOURS = [
    "bg-red-500 text-white",
    "bg-blue-500 text-white",
    "bg-yellow-400 text-slate-900",
    "bg-green-500 text-white",
];

/** The screen asks the browser for the whole display, and gives it back. */
function useFullScreen(): [boolean, () => void] {
    const [full, setFull] = useState(false);
    useEffect(() => {
        const onChange = () => setFull(document.fullscreenElement !== null);
        document.addEventListener("fullscreenchange", onChange);
        return () => document.removeEventListener("fullscreenchange", onChange);
    }, []);
    const toggle = () => {
        if (document.fullscreenElement) {
            void document.exitFullscreen?.().catch(() => undefined);
            return;
        }
        const asked = document.documentElement.requestFullscreen?.();
        asked?.catch(() => undefined);
    };
    return [full, toggle];
}

/** A bar that empties as time runs out. */
function Bar({ value }: { value: number }) {
    return (
        <div className="h-4 w-full rounded-full bg-slate-800 overflow-hidden" aria-hidden="true">
            <div className="h-full bg-cyan-400 transition-[width] duration-200 ease-linear" style={{ width: `${value * 100}%` }} />
        </div>
    );
}

/** The four options of a question, each in the shape and the colour its shape has on a phone. Once the question is closed, the right one is marked and the others dimmed. */
function Options({ question, right }: { question: LiveQuestion; right?: number }) {
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
            {ANSWER_SHAPES.map((shape, index) => {
                const option = question.options[index];
                const isRight = right !== undefined && index === right;
                const dimmed = right !== undefined && !isRight;
                return (
                    <div
                        key={shape.name}
                        data-testid={`presenter-option-${index}`}
                        className={cn(
                            "flex items-center gap-4 rounded-2xl p-4 md:p-6 text-left transition",
                            OPTION_COLOURS[index],
                            dimmed && "opacity-50",
                            isRight && "ring-4 ring-white ring-offset-4 ring-offset-slate-950",
                        )}
                    >
                        <ShapeIcon index={index} className="h-9 w-9 md:h-12 md:w-12 shrink-0" />
                        <span className="text-xl md:text-3xl font-bold leading-snug">{option?.text ?? ""}</span>
                        {option?.image_url && <img src={option.image_url} alt="" className="max-h-24 rounded" />}
                        {isRight && <Check className="ml-auto h-8 w-8 shrink-0" aria-label="The right answer" />}
                    </div>
                );
            })}
        </div>
    );
}

/** The best five, for the room. */
function Standings({ top }: { top: LiveStanding[] }) {
    return (
        <ol className="mx-auto w-full max-w-2xl space-y-2 text-left" aria-label="The best five">
            {top.slice(0, 5).map((row, index) => (
                <li
                    key={`${row.name}-${index}`}
                    className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900 px-5 py-3 text-lg md:text-2xl"
                >
                    <span className="truncate">
                        <span className="inline-block w-12 text-cyan-300">{ordinal(index + 1)}</span>
                        <span className="font-semibold">{row.name}</span>
                    </span>
                    <span className="font-bold tabular-nums">{points(row.score)}</span>
                </li>
            ))}
        </ol>
    );
}

function DraftScreen({ game, busy, onOpen }: { game: LivePublicGame; busy: boolean; onOpen: () => void }) {
    return (
        <div className="space-y-6" data-testid="presenter-draft">
            <p className="text-xl md:text-2xl font-semibold text-cyan-300">Éclat Live</p>
            <h1 className="text-5xl md:text-7xl font-black">{game.title}</h1>
            <p className="text-lg md:text-2xl text-slate-300">
                {LIVE_CLASS_LABELS[game.class_year]} · {game.subject ?? "Mixed"} · {game.question_count} questions ·{" "}
                {game.question_seconds} s to read · {game.answer_seconds} s to answer
            </p>
            <p className="text-lg md:text-xl text-slate-400">The lobby is not open yet. Once it is, the game code appears here for the room.</p>
            <Button size="lg" onClick={onOpen} disabled={busy}>
                {busy && <Loader2 className="animate-spin" />}
                Open the lobby
            </Button>
        </div>
    );
}

function LobbyScreen({
    game,
    playing,
    busy,
    busyStep,
    onLock,
    onStart,
    onRemove,
}: {
    game: LivePublicGame;
    playing: LivePlayer[];
    busy: boolean;
    busyStep: LiveStep | "remove" | null;
    onLock: () => void;
    onStart: () => void;
    onRemove: (playerId: string) => void;
}) {
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    return (
        <div className="w-full space-y-4" data-testid="presenter-lobby">
            <p className="text-lg md:text-3xl text-slate-300">
                Join at <span className="font-bold text-white">{origin}/live</span>
            </p>
            <p className="text-slate-400 text-base md:text-xl">with the game code</p>
            <p
                className="text-[18vw] md:text-[11rem] leading-none font-black tracking-[0.1em] text-cyan-300 tabular-nums"
                data-testid="presenter-code"
            >
                {game.join_code}
            </p>
            <ul className="mx-auto flex max-h-[20vh] max-w-5xl flex-wrap justify-center gap-2 overflow-y-auto md:gap-3" aria-label="Players">
                {playing.map((player) => (
                    <li
                        key={player.id}
                        className="flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 py-1 pl-4 pr-1 text-lg md:text-2xl"
                    >
                        <span>{player.name ?? "A guest"}</span>
                        <button
                            type="button"
                            onClick={() => onRemove(player.id)}
                            disabled={busy}
                            aria-label={`Take ${player.name ?? "this guest"} out of the game`}
                            className="rounded-full p-1 text-slate-500 hover:bg-slate-800 hover:text-white disabled:opacity-50"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </li>
                ))}
            </ul>
            <p role="status" className="text-xl md:text-2xl text-slate-200">
                {playing.length === 0 ? "Waiting for players..." : `${playing.length} in the game`}
                {game.lobby_locked ? ". The lobby is locked." : ""}
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
                <Button size="lg" variant="outline" className={OUTLINE} onClick={onLock} disabled={busy}>
                    {busyStep === "lock_lobby" || busyStep === "unlock_lobby" ? (
                        <Loader2 className="animate-spin" />
                    ) : game.lobby_locked ? (
                        <Unlock />
                    ) : (
                        <Lock />
                    )}
                    {game.lobby_locked ? "Unlock the lobby" : "Lock the lobby"}
                </Button>
                <Button size="lg" onClick={onStart} disabled={busy}>
                    {busyStep === "start" && <Loader2 className="animate-spin" />}
                    Start the game
                </Button>
            </div>
        </div>
    );
}

function QuestionScreen({
    game,
    question,
    phase,
    opensAt,
    closesAt,
    now,
    answered,
    playersIn,
    busy,
    onSkip,
}: {
    game: LivePublicGame;
    question: LiveQuestion;
    phase: "reading" | "answering" | "over";
    opensAt: number;
    closesAt: number;
    now: number;
    answered: number | null;
    playersIn: number | null;
    busy: boolean;
    onSkip: () => void;
}) {
    // the reading runs to the opening, the answering to the close
    const value =
        phase === "reading" ? fractionLeft(now, opensAt - game.question_seconds * 1000, opensAt) : phase === "answering" ? fractionLeft(now, opensAt, closesAt) : 0;
    const seconds = phase === "reading" ? secondsLeft(now, opensAt) : secondsLeft(now, closesAt);
    return (
        <div className="w-full max-w-6xl space-y-4" data-testid="presenter-question" data-phase={phase}>
            <div className="flex items-baseline justify-between gap-4 text-lg font-semibold text-cyan-300 md:text-2xl">
                <span>
                    Question {game.current_index + 1} of {game.question_count}
                </span>
                {phase !== "reading" && (
                    <span data-testid="presenter-answered">
                        {answered ?? 0} of {playersIn ?? 0} answered
                    </span>
                )}
            </div>
            <Bar value={value} />
            <div className="flex items-center justify-between text-slate-400 md:text-xl">
                <span>{phase === "reading" ? "Read the question" : phase === "answering" ? "Answer now" : "Time's up"}</span>
                {phase !== "over" && (
                    <span className="tabular-nums" data-testid="presenter-seconds">{`${seconds}s`}</span>
                )}
            </div>
            <h1 className="text-2xl font-bold leading-tight md:text-5xl">{question.text}</h1>
            {question.passage && (
                <div className="mx-auto w-full max-h-[26vh] max-w-4xl overflow-y-auto rounded-xl border border-slate-800 bg-slate-900 p-4 text-left text-base text-slate-200 md:text-xl">
                    <p className="font-semibold text-white">{question.passage.title}</p>
                    <p className="whitespace-pre-wrap">{question.passage.text}</p>
                </div>
            )}
            {question.image_url && <img src={question.image_url} alt="" className="mx-auto max-h-[28vh] rounded-lg" />}
            {phase === "reading" ? (
                <p className="pt-2 text-2xl text-slate-300 md:text-4xl">Get ready…</p>
            ) : (
                <Options question={question} />
            )}
            <div className="pt-1">
                <Button size="lg" variant="outline" className={OUTLINE} onClick={onSkip} disabled={busy}>
                    {busy ? <Loader2 className="animate-spin" /> : <SkipForward />}
                    Skip the question
                </Button>
            </div>
        </div>
    );
}

function ScoresScreen({
    game,
    question,
    right,
    answered,
    playersIn,
    top,
    busy,
    onNext,
}: {
    game: LivePublicGame;
    question: LiveQuestion | null;
    right: number | undefined;
    answered: number | null;
    playersIn: number | null;
    top: LiveStanding[];
    busy: boolean;
    onNext: () => void;
}) {
    const last = game.current_index + 1 >= game.question_count;
    return (
        <div className="w-full max-w-6xl space-y-4" data-testid="presenter-scores">
            <p className="text-lg font-semibold text-cyan-300 md:text-2xl">
                Question {game.current_index + 1} of {game.question_count}
            </p>
            {question && <h1 className="text-xl font-bold leading-tight md:text-4xl">{question.text}</h1>}
            {question && right !== undefined && <Options question={question} right={right} />}
            <p className="text-slate-300 md:text-xl">
                {answered ?? 0} of {playersIn ?? 0} answered
            </p>
            <Standings top={top} />
            <Button size="lg" onClick={onNext} disabled={busy}>
                {busy && <Loader2 className="animate-spin" />}
                {last ? "Show the podium" : "Next question"}
            </Button>
        </div>
    );
}

function PodiumScreen({ podium, gameId }: { podium: LiveStanding[]; gameId: string }) {
    return (
        <div className="space-y-6" data-testid="presenter-podium">
            <Trophy className="mx-auto h-14 w-14 text-yellow-300 md:h-20 md:w-20" />
            <h1 className="text-5xl font-black md:text-7xl">The podium</h1>
            {podium.length === 0 ? (
                <p className="text-2xl text-slate-300">Nobody played this game.</p>
            ) : (
                <ol className="flex flex-col items-center justify-center gap-4 md:flex-row md:items-end">
                    {podium.map((row, index) => (
                        <li
                            key={`${row.name}-${index}`}
                            className={cn("w-64 rounded-2xl border bg-slate-900 px-6 py-6", index === 0 && "border-yellow-300 md:py-10")}
                        >
                            <p className="text-xl font-semibold text-cyan-300">{ordinal(index + 1)}</p>
                            <p className="truncate text-3xl font-black">{row.name}</p>
                            <p className="text-xl text-slate-300">{points(row.score)} points</p>
                        </li>
                    ))}
                </ol>
            )}
            <p className="text-2xl text-slate-400">Thanks for playing.</p>
            <Button size="lg" variant="outline" className={OUTLINE} asChild>
                <Link to={`/admin/live/${gameId}`}>Back to the game page</Link>
            </Button>
        </div>
    );
}

export default function AdminLiveHostPage() {
    const { gameId = "" } = useParams<{ gameId: string }>();
    const navigate = useNavigate();
    // The host code of this game as this tab remembers it, from the page of the game; a reload asks for it.
    const hostCode = useHostCode(gameId);
    const { view, now, phase, listening, refusal, busy, step, removePlayer, dismissNotice } = useLivePresenter(gameId, hostCode);
    const [notice, setNotice] = useState<string | null>(null);
    const [confirming, setConfirming] = useState<"end" | "start" | null>(null);
    const [full, toggleFull] = useFullScreen();

    // When the code no longer opens the game (wrong, locked, or the game is gone), the screen says so and asks for it again.
    useEffect(() => {
        if (refusal) {
            setNotice(refusal.message);
            forgetHostCode(gameId);
        }
    }, [refusal, gameId]);

    if (!hostCode) {
        return (
            <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center px-4 py-12 text-center">
                <div className="w-full max-w-md space-y-6">
                    <p className="inline-flex items-center gap-2 font-bold text-cyan-300">
                        <Radio className="h-5 w-5" />
                        Éclat Live
                    </p>
                    <h1 className="text-3xl font-bold">Present this live quiz</h1>
                    <p className="text-slate-400">Enter its host code. The game code of the players does not open it, and a wrong code is counted.</p>
                    {notice && (
                        <p role="alert" className="text-red-300">
                            {notice}
                        </p>
                    )}
                    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-left">
                        <HostCodeForm gameId={gameId} onAccepted={() => setNotice(null)} onCancel={() => navigate(`/admin/live/${gameId}`)} />
                    </div>
                    <Button variant="outline" className={OUTLINE} asChild>
                        <Link to={`/admin/live/${gameId}`}>Back to the game</Link>
                    </Button>
                </div>
            </div>
        );
    }

    const game = view.game;
    if (!game) {
        return (
            <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center gap-3 text-slate-300" role="status">
                <Loader2 className="h-5 w-5 animate-spin" />
                Opening the game...
            </div>
        );
    }

    const playing = (view.players ?? []).filter((player) => !player.removed);
    const inProgress = game.state === "lobby" || game.state === "question" || game.state === "scores";
    // the question of a result: its right option, from the message that closed it or from a read
    const right = view.question?.correct_index ?? view.closed?.correct_index;

    let body;
    if (game.state === "draft") {
        body = <DraftScreen game={game} busy={busy !== null} onOpen={() => void step("open_lobby")} />;
    } else if (game.state === "lobby") {
        body = (
            <LobbyScreen
                game={game}
                playing={playing}
                busy={busy !== null}
                busyStep={busy}
                onLock={() => void step(game.lobby_locked ? "unlock_lobby" : "lock_lobby")}
                onStart={() => (playing.length === 0 ? setConfirming("start") : void step("start"))}
                onRemove={(playerId) => void removePlayer(playerId)}
            />
        );
    } else if (game.state === "question" && view.question && view.opensAt !== null && view.closesAt !== null && phase) {
        body = (
            <QuestionScreen
                game={game}
                question={view.question}
                phase={phase}
                opensAt={view.opensAt}
                closesAt={view.closesAt}
                now={now}
                answered={view.answered}
                playersIn={view.playersIn}
                busy={busy !== null}
                onSkip={() => void step("close_question")}
            />
        );
    } else if (game.state === "question") {
        body = (
            <div className="flex items-center gap-3 text-slate-300" role="status">
                <Loader2 className="h-5 w-5 animate-spin" />
                Question {game.current_index + 1} is coming up...
            </div>
        );
    } else if (game.state === "scores") {
        body = (
            <ScoresScreen
                game={game}
                question={view.question}
                right={right}
                answered={view.closed?.answered ?? view.answered}
                playersIn={view.playersIn}
                top={view.top ?? []}
                busy={busy !== null}
                onNext={() => void step("next")}
            />
        );
    } else {
        body = <PodiumScreen podium={view.podium ?? []} gameId={gameId} />;
    }

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden bg-slate-950 text-white selection:bg-[#3bc2f3]">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900 px-4 py-2 text-xs text-slate-400">
                <span className="inline-flex items-center gap-2 font-bold text-cyan-300">
                    <Radio className="h-4 w-4" />
                    Éclat Live
                </span>
                <span className="max-w-[36vw] truncate">{game.title}</span>
                <span className="inline-flex items-center gap-1" role="status">
                    {inProgress ? (
                        listening ? (
                            <>
                                <Radio className="h-3.5 w-3.5 text-green-400" />
                                Following live
                            </>
                        ) : (
                            <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Reading the game every few seconds
                            </>
                        )
                    ) : null}
                </span>
                <span className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" className={GHOST} onClick={toggleFull}>
                        {full ? <Minimize /> : <Maximize />}
                        {full ? "Leave full screen" : "Full screen"}
                    </Button>
                    {inProgress && (
                        <Button variant="ghost" size="sm" className="text-red-300 hover:bg-red-950 hover:text-red-200" onClick={() => setConfirming("end")}>
                            <Square className="fill-current" />
                            End the game
                        </Button>
                    )}
                    <Button variant="ghost" size="sm" className={GHOST} asChild>
                        <Link to={`/admin/live/${gameId}`}>
                            <X />
                            Close the screen
                        </Link>
                    </Button>
                </span>
            </header>

            {view.notice && (
                <div
                    role="alert"
                    className="mx-4 mt-2 flex items-center justify-between gap-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-2 text-sm text-amber-200"
                >
                    <span>{view.notice}</span>
                    <button type="button" onClick={dismissNotice} aria-label="Dismiss" className="rounded p-1 hover:bg-slate-800">
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}

            <main className="flex w-full flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center">{body}</main>

            <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
                <AlertDialogContent className="border-slate-700 bg-slate-900 text-white">
                    {confirming === "end" ? (
                        <>
                            <AlertDialogHeader>
                                <AlertDialogTitle>End the game now?</AlertDialogTitle>
                                <AlertDialogDescription className="text-slate-300">
                                    The question on is closed and the podium is shown. Nobody plays on.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel className={OUTLINE}>Keep playing</AlertDialogCancel>
                                <AlertDialogAction
                                    className="bg-red-500 text-white hover:bg-red-600"
                                    onClick={() => {
                                        setConfirming(null);
                                        void step("end");
                                    }}
                                >
                                    End the game
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </>
                    ) : (
                        <>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Nobody has joined yet. Start anyway?</AlertDialogTitle>
                                <AlertDialogDescription className="text-slate-300">
                                    Once the game starts, nobody else can join. Wait for the room, or start as it is.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel className={OUTLINE}>Wait for players</AlertDialogCancel>
                                <AlertDialogAction
                                    onClick={() => {
                                        setConfirming(null);
                                        void step("start");
                                    }}
                                >
                                    Start anyway
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </>
                    )}
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
