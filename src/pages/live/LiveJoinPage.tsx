// Éclat Live, the join page: a player types the game code, then joins as themselves or, when the
// game allows it, as a guest under a nickname. The database says whether the code is a game's,
// whether the lobby is open, and who may join; the page shows its sentence and nothing more.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, Radio } from "lucide-react";
import { Navigation } from "@/components/Navigation";
import { Footer } from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { usePublicAuthAction } from "@/hooks/usePublicAuthAction";
import { makeGuestSecret, recallGuest, rememberGuest, rememberPlayerId } from "@/lib/liveGuest";
import { cleanNickname, nicknameIsFine } from "@/lib/liveNickname";
import {
    LivePlayerRefused,
    joinLiveGame,
    lookupLiveGame,
    type LivePublicGame,
} from "@/services/livePlayer";

/** What the page says of a game it found, by its state. */
const WORDS_FOR_STATE: Record<LivePublicGame["state"], string> = {
    draft: "Not open yet.",
    lobby: "The lobby is open. The host starts the game when everybody is in.",
    question: "That game has started already.",
    scores: "That game has started already.",
    ended: "That game is over.",
};

const sentenceOf = (error: unknown) =>
    error instanceof LivePlayerRefused ? error.message : "That did not work. Try again in a moment.";

export default function LiveJoinPage() {
    const { user, loading } = useAuth();
    const { handleLoginClick, handleGetStartedClick } = usePublicAuthAction();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [code, setCode] = useState(() => (searchParams.get("code") ?? "").replace(/\D/g, "").slice(0, 5));
    const [game, setGame] = useState<LivePublicGame | null>(null);
    const [looking, setLooking] = useState(false);
    const [joining, setJoining] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    const [nickname, setNickname] = useState("");

    const signedIn = Boolean(user) && !loading;
    const canPlay = signedIn || Boolean(game?.guests_allowed);
    const started = game?.state === "question" || game?.state === "scores";

    const find = async (value: string) => {
        if (!/^\d{5}$/.test(value)) return;
        setLooking(true);
        setRefusal(null);
        setGame(null);
        try {
            const found = await lookupLiveGame(value);
            // a guest of this browser who is in the game already goes straight back in
            if (!user && recallGuest(found.id)) {
                navigate(`/live/${found.id}`, { replace: true });
                return;
            }
            setGame(found);
        } catch (error) {
            setRefusal(sentenceOf(error));
        } finally {
            setLooking(false);
        }
    };

    // A code that came whole in the address, typed before a sign-in or kept by a reload, is looked up once.
    const lookedUp = useRef(false);
    useEffect(() => {
        if (lookedUp.current) return;
        lookedUp.current = true;
        if (/^\d{5}$/.test(code)) void find(code);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const join = async () => {
        if (!game) return;
        setJoining(true);
        setRefusal(null);
        try {
            if (signedIn) {
                const { playerId } = await joinLiveGame({ joinCode: game.join_code ?? code });
                rememberPlayerId(game.id, playerId);
            } else {
                const name = cleanNickname(nickname);
                const secret = makeGuestSecret();
                const { playerId } = await joinLiveGame({ joinCode: game.join_code ?? code, nickname: name, guestSecret: secret });
                rememberGuest(game.id, { playerId, secret, nickname: name });
            }
            navigate(`/live/${game.id}`);
        } catch (error) {
            if (error instanceof LivePlayerRefused && error.code === "students_only" && game.guests_allowed) {
                setRefusal("Only a student account can play. Sign out to play as a guest.");
            } else {
                setRefusal(sentenceOf(error));
            }
        } finally {
            setJoining(false);
        }
    };

    return (
        <div className="min-h-screen bg-white dark:bg-[#080f22] text-slate-900 dark:text-slate-100 flex flex-col selection:bg-[#3bc2f3]">
            <Navigation onLoginClick={handleLoginClick} onGetStartedClick={handleGetStartedClick} />
            <main className="flex-1 container mx-auto max-w-md px-4 py-10">
                <div className="text-center mb-8">
                    <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-50 dark:bg-[#0c2438] border border-cyan-200 dark:border-[#1e4a66] text-cyan-700 dark:text-cyan-300 text-xs font-bold uppercase tracking-wider">
                        <Radio className="h-3.5 w-3.5" />
                        Éclat Live
                    </span>
                    <h1 className="text-3xl font-bold mt-4">Join a live quiz</h1>
                    <p className="text-slate-500 dark:text-slate-400 mt-2">Type the game code the host shows.</p>
                </div>

                {!game ? (
                    <div className="bg-white dark:bg-[#0c1628] rounded-3xl border border-slate-200 dark:border-[#1e2f50] p-6 space-y-4 shadow-sm">
                        <div className="space-y-2">
                            <label htmlFor="join-code" className="text-sm font-medium">
                                Game code
                            </label>
                            <Input
                                id="join-code"
                                inputMode="numeric"
                                autoComplete="off"
                                maxLength={5}
                                placeholder="Five digits"
                                className="text-center text-2xl tracking-[0.5em]"
                                value={code}
                                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
                            />
                        </div>
                        <Button
                            size="lg"
                            className="w-full"
                            disabled={!/^\d{5}$/.test(code) || looking}
                            onClick={() => void find(code)}
                        >
                            {looking && <Loader2 className="h-4 w-4 animate-spin" />}
                            Find the game
                        </Button>
                        {refusal && (
                            <p role="alert" className="text-sm text-destructive">
                                {refusal}
                            </p>
                        )}
                    </div>
                ) : (
                    <div className="bg-white dark:bg-[#0c1628] rounded-3xl border border-slate-200 dark:border-[#1e2f50] p-6 space-y-5 shadow-sm">
                        <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">{game.title}</p>
                            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{WORDS_FOR_STATE[game.state]}</p>
                        </div>

                        {game.guests_allowed && !signedIn && (
                            <div className="space-y-2">
                                <label htmlFor="nickname" className="text-sm font-medium">
                                    Nickname
                                </label>
                                <Input
                                    id="nickname"
                                    autoComplete="off"
                                    maxLength={24}
                                    placeholder="What the scores will call you"
                                    value={nickname}
                                    onChange={(e) => setNickname(e.target.value)}
                                />
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    4 to 16 characters, letters and digits. It is shown to the room.
                                </p>
                            </div>
                        )}

                        {canPlay ? (
                            <Button
                                size="lg"
                                className="w-full"
                                disabled={joining || (started && !signedIn) || (!signedIn && !nicknameIsFine(nickname))}
                                onClick={() => void join()}
                            >
                                {joining && <Loader2 className="h-4 w-4 animate-spin" />}
                                {signedIn ? (started ? "Back into the game" : "Join the game") : "Play as a guest"}
                            </Button>
                        ) : (
                            <div className="space-y-3">
                                <p className="text-sm text-slate-500 dark:text-slate-400">
                                    This game takes players with an account only.
                                </p>
                                <Button variant="outline" className="w-full" onClick={handleLoginClick}>
                                    Sign in, then come back
                                </Button>
                            </div>
                        )}
                        {refusal && (
                            <p role="alert" className="text-sm text-destructive">
                                {refusal}
                            </p>
                        )}
                        <button
                            type="button"
                            className="w-full text-sm text-slate-500 dark:text-slate-400 hover:text-foreground underline"
                            onClick={() => {
                                setGame(null);
                                setRefusal(null);
                            }}
                        >
                            Another code
                        </button>
                    </div>
                )}

                <p className="text-center text-sm text-slate-500 dark:text-slate-400 mt-6">
                    <Link to="/" className="hover:text-foreground">
                        Back to Éclat
                    </Link>
                </p>
            </main>
            <Footer />
        </div>
    );
}
