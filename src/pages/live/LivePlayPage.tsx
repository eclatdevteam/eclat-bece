// Éclat Live, the play page: the one screen a player has, from the lobby to the podium. It shows
// what the room may see at each moment: the lobby, the four shapes while a question is on, the
// player's own result once the question is closed, and the podium. Nothing here says which shape is
// right before the database closes the question.
import { useEffect, useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { Loader2, Radio, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShapeButton } from "@/components/live/LiveShapes";
import { ANSWER_SHAPES } from "@/lib/liveShapes";
import { ordinal } from "@/lib/liveLabels";
import { useAuth } from "@/hooks/useAuth";
import { useLiveGame } from "@/hooks/useLiveGame";
import { forgetGuest, forgetPlayerId, recallGuest, recallPlayerId } from "@/lib/liveGuest";
import { answerPhase, fractionLeft, secondsLeft } from "@/lib/liveClock";
import type { LivePlayerIdentity, LiveStanding } from "@/services/livePlayer";

const points = (n: number) => n.toLocaleString("en-NG");

/** A bar that empties as time runs out. */
function Bar({ value }: { value: number }) {
    return (
        <div className="h-3 w-full rounded-full bg-slate-800 overflow-hidden" aria-hidden="true">
            <div className="h-full bg-cyan-400 transition-[width] duration-200 ease-linear" style={{ width: `${value * 100}%` }} />
        </div>
    );
}

function BackHome({ toJoin }: { toJoin?: boolean }) {
    return (
        <Button variant="outline" className="border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white" asChild>
            <Link to={toJoin ? "/live" : "/"}>{toJoin ? "Join a game" : "Back to Éclat"}</Link>
        </Button>
    );
}

function Standings({ top, limit = 5 }: { top: LiveStanding[]; limit?: number }) {
    return (
        <ol className="w-full space-y-1 text-left text-sm">
            {top.slice(0, limit).map((row, i) => (
                <li key={`${row.name}-${i}`} className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-2">
                    <span className="truncate">
                        <span className="text-slate-500 w-7 inline-block">{ordinal(i + 1)}</span>
                        <span className="font-medium">{row.name}</span>
                    </span>
                    <span className="font-bold tabular-nums">{points(row.score)}</span>
                </li>
            ))}
        </ol>
    );
}

export default function LivePlayPage() {
    const { gameId = "" } = useParams<{ gameId: string }>();
    const { user, loading } = useAuth();
    const guest = useMemo(() => (gameId ? recallGuest(gameId) : null), [gameId]);
    const who = useMemo<LivePlayerIdentity | null>(() => {
        if (!gameId || loading) return null;
        if (user) return { playerId: recallPlayerId(gameId), guestSecret: null };
        if (guest) return { playerId: guest.playerId, guestSecret: guest.secret };
        return null;
    }, [gameId, user, guest, loading]);
    const { view, now, answer } = useLiveGame(gameId, who?.playerId ?? null, who?.guestSecret ?? null, who !== null);

    // At the end of the game, and when the host takes a player out, the way back in is worth nothing: it is forgotten.
    useEffect(() => {
        if (view.phase === "ended" || view.phase === "removed") {
            forgetGuest(gameId);
            forgetPlayerId(gameId);
        }
    }, [gameId, view.phase]);

    const name = user
        ? (view.you?.name ?? (user.user_metadata?.full_name as string | undefined) ?? (user.user_metadata?.username as string | undefined) ?? null)
        : (guest?.nickname ?? null);

    let body: React.ReactNode;
    if (!loading && !who) {
        body = (
            <>
                <h1 className="text-2xl font-bold">You are not in this game.</h1>
                <p className="text-slate-400 mt-2">Join it with the game code.</p>
                <div className="mt-6">
                    <BackHome toJoin />
                </div>
            </>
        );
    } else if (view.phase === "joining") {
        body = (
            <p className="flex items-center gap-2 text-slate-300">
                <Loader2 className="h-5 w-5 animate-spin" />
                Joining the game...
            </p>
        );
    } else if (view.phase === "refused") {
        body = (
            <>
                <p role="alert" className="text-xl">
                    {view.message}
                </p>
                <div className="mt-6">
                    <BackHome toJoin />
                </div>
            </>
        );
    } else if (view.phase === "removed") {
        body = (
            <>
                <h1 className="text-2xl font-bold">{view.message}</h1>
                <div className="mt-6">
                    <BackHome />
                </div>
            </>
        );
    } else if (view.phase === "lobby") {
        body = (
            <>
                <h1 className="text-5xl font-black text-cyan-300">You're in.</h1>
                <p className="text-xl mt-4">Waiting for the host...</p>
                {name && <p className="text-slate-400 mt-6">You play as <span className="text-white font-semibold">{name}</span>.</p>}
                <p className="text-sm text-slate-500 mt-10">The game starts for everybody at once. Keep this page open.</p>
            </>
        );
    } else if (view.phase === "question") {
        const phase = view.opensAt !== null && view.closesAt !== null ? answerPhase(now, view.opensAt, view.closesAt) : "reading";
        const reading = view.game ? view.game.question_seconds * 1000 : 0;
        const readingLeft = view.opensAt !== null ? secondsLeft(now, view.opensAt) : 0;
        const answeringLeft = view.closesAt !== null ? secondsLeft(now, view.closesAt) : 0;
        const shapesDisabled = phase !== "answering" || view.choice !== null;
        body = (
            <>
                <p className="text-sm text-slate-400">
                    Question {(view.game?.current_index ?? 0) + 1} of {view.game?.question_count ?? 0}
                </p>
                {phase === "reading" ? (
                    <div className="w-full space-y-3 mt-2">
                        <p className="text-lg font-semibold">Read the question on the screen.</p>
                        <p className="text-6xl font-black tabular-nums">{readingLeft}</p>
                        <Bar value={view.opensAt !== null ? fractionLeft(now, view.opensAt - reading, view.opensAt) : 0} />
                    </div>
                ) : phase === "answering" ? (
                    <div className="w-full space-y-1">
                        <p className="text-4xl font-black tabular-nums">{answeringLeft}</p>
                        <Bar value={view.opensAt !== null && view.closesAt !== null ? fractionLeft(now, view.opensAt, view.closesAt) : 0} />
                    </div>
                ) : (
                    <p className="text-lg font-semibold">{view.choice ? "" : "Time's up."}</p>
                )}
                <div className="grid grid-cols-2 gap-3 w-full">
                    {ANSWER_SHAPES.map((shape) => (
                        <ShapeButton
                            key={shape.name}
                            index={shape.index}
                            disabled={shapesDisabled}
                            chosen={view.choice?.index === shape.index}
                            onClick={() => void answer(shape.index)}
                        />
                    ))}
                </div>
                <p role="status" className="text-lg font-semibold h-6">
                    {view.note}
                </p>
            </>
        );
    } else if (view.phase === "scores") {
        const result = view.choice
            ? view.choice.correct
                ? "Right!"
                : "Wrong."
            : view.live
                ? "Time's up."
                : null;
        body = (
            <>
                {result && <h1 className="text-5xl font-black">{result}</h1>}
                {view.choice?.points ? <p className="text-2xl font-bold text-cyan-300 mt-1">+{points(view.choice.points)}</p> : null}
                {view.you && (
                    <p className="text-lg mt-3">
                        Score <span className="font-bold tabular-nums">{points(view.you.score)}</span>
                        {view.you.place && view.players ? `, ${ordinal(view.you.place)} of ${view.players}` : ""}
                    </p>
                )}
                {view.top && view.top.length > 0 && (
                    <div className="w-full mt-6">
                        <Standings top={view.top} />
                    </div>
                )}
                <p className="text-sm text-slate-500 mt-6">The next question comes when the host starts it.</p>
            </>
        );
    } else {
        const podium = view.podium ?? [];
        body = (
            <>
                <Trophy className="h-12 w-12 text-yellow-300" />
                <h1 className="text-3xl font-black mt-2">The podium</h1>
                {podium.length > 0 ? (
                    <div className="w-full mt-6">
                        <Standings top={podium} limit={3} />
                    </div>
                ) : (
                    <p className="text-slate-400 mt-4">Nobody played this game.</p>
                )}
                {view.you?.place && (
                    <p className="text-xl mt-6">
                        You are <span className="font-bold">{ordinal(view.you.place)}</span>
                        {view.players ? ` of ${view.players}` : ""} with {points(view.you.score)} points.
                    </p>
                )}
                <p className="text-slate-400 mt-4">Thanks for playing.</p>
                <div className="mt-6">
                    <BackHome />
                </div>
            </>
        );
    }

    return (
        <div className="min-h-screen bg-slate-950 text-white flex flex-col selection:bg-[#3bc2f3]">
            <header className="px-4 py-3 flex items-center justify-between gap-3 text-sm text-slate-400">
                <span className="inline-flex items-center gap-2 font-bold text-cyan-300">
                    <Radio className="h-4 w-4" />
                    Éclat Live
                </span>
                <span className="truncate">{view.game?.title}</span>
            </header>
            <main className="flex-1 flex flex-col items-center justify-center text-center px-4 py-8 w-full max-w-md mx-auto">{body}</main>
        </div>
    );
}
