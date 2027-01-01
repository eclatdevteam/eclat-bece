import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ArrowLeft, Loader2, Lock, Presentation, Unlock, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { useHostCode, forgetHostCode } from "@/lib/liveHostCode";
import { useLiveHostState } from "@/hooks/useLiveHostState";
import { LIVE_CLASS_LABELS, LIVE_STATE_LABELS, liveStateStyle } from "@/lib/liveLabels";
import { queryKeys } from "@/lib/queryKeys";
import {
    LiveRefused,
    deleteLiveGame,
    removeLivePlayer,
    takeLiveStep,
    type LiveStep,
} from "@/services/live";
import { HostCodeForm } from "@/components/admin/HostCodeForm";

export default function AdminLiveGamePage() {
    const { gameId = "" } = useParams<{ gameId: string }>();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    // The host code of this game as this tab remembers it; the page asks for it otherwise.
    const hostCode = useHostCode(gameId);
    const { state, refusal, reading, reread } = useLiveHostState(gameId, hostCode);
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [confirmingDelete, setConfirmingDelete] = useState(false);

    // When the code no longer opens the game (wrong, locked, or the game is gone), the page
    // says so and asks for the code again.
    useEffect(() => {
        if (refusal) {
            setNotice(refusal.message);
            forgetHostCode(gameId);
        }
    }, [refusal, gameId]);

    const game = state?.game;

    const act = async (label: string, call: () => Promise<unknown>) => {
        setBusy(label);
        try {
            await call();
            await Promise.all([
                reread(),
                queryClient.invalidateQueries({ queryKey: queryKeys.liveGames() }),
            ]);
        } catch (error) {
            if (error instanceof LiveRefused || error instanceof Error) {
                toast.error(error.message);
            } else {
                toast.error("That did not work. Try again.");
            }
        } finally {
            setBusy(null);
        }
    };

    const step = (name: LiveStep) => act(name, () => takeLiveStep(gameId, hostCode ?? "", name));

    const handleDelete = async () => {
        setBusy("delete");
        try {
            await deleteLiveGame(gameId);
            forgetHostCode(gameId);
            toast.success("Live quiz deleted");
            navigate("/admin/live");
        } catch (error) {
            console.error("Error deleting live quiz:", error);
            toast.error("Could not delete the live quiz");
        } finally {
            setBusy(null);
            setConfirmingDelete(false);
        }
    };

    if (!hostCode) {
        return (
            <div className="max-w-md mx-auto py-12 px-4">
                <Card>
                    <CardHeader>
                        <CardTitle>Open this live quiz</CardTitle>
                        <CardDescription>
                            Enter its host code. The game code of the players does not open it, and a
                            wrong code is counted.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {notice && (
                            <Alert variant="destructive">
                                <AlertDescription>{notice}</AlertDescription>
                            </Alert>
                        )}
                        <HostCodeForm
                            gameId={gameId}
                            onAccepted={() => setNotice(null)}
                            onCancel={() => navigate("/admin/live")}
                        />
                    </CardContent>
                </Card>
            </div>
        );
    }

    if (!game) {
        return (
            <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground" role="status">
                <Loader2 className="h-5 w-5 animate-spin" />
                Opening the game...
            </div>
        );
    }

    const playing = state?.players.filter((player) => !player.removed) ?? [];
    const podium = [...playing].sort((a, b) => b.score - a.score).slice(0, 3);
    const inProgress = game.state === "lobby" || game.state === "question" || game.state === "scores";

    const codeHint =
        game.state === "draft"
            ? "Players can join once the lobby is open."
            : game.state === "lobby"
              ? game.lobby_locked
                  ? "The lobby is locked: nobody else can join."
                  : "Players can join now."
              : game.state === "ended"
                ? "The game is over."
                : `Question ${game.current_index + 1} of ${game.question_count}.`;

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <Link
                        to="/admin/live"
                        className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Live quizzes
                    </Link>
                    <h1 className="text-3xl font-bold tracking-tight flex flex-wrap items-center gap-3">
                        {game.title}
                        <Badge variant="secondary" className={liveStateStyle(game.state)}>
                            {LIVE_STATE_LABELS[game.state]}
                        </Badge>
                        {reading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                    </h1>
                </div>
                <div className="flex flex-wrap gap-2">
                    {/* The screen for the room. The host code stays in the memory of this tab, so the screen opens in the same tab. */}
                    <Button asChild>
                        <Link to={`/admin/live/${gameId}/host`}>
                            <Presentation className="h-4 w-4" />
                            Present
                        </Link>
                    </Button>
                    {game.state === "draft" && (
                        <Button onClick={() => step("open_lobby")} disabled={busy !== null}>
                            {busy === "open_lobby" && <Loader2 className="h-4 w-4 animate-spin" />}
                            Open the lobby
                        </Button>
                    )}
                    {game.state === "lobby" && (
                        <>
                            <Button
                                variant="outline"
                                onClick={() => step(game.lobby_locked ? "unlock_lobby" : "lock_lobby")}
                                disabled={busy !== null}
                            >
                                {busy === "lock_lobby" || busy === "unlock_lobby" ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : game.lobby_locked ? (
                                    <Unlock className="h-4 w-4" />
                                ) : (
                                    <Lock className="h-4 w-4" />
                                )}
                                {game.lobby_locked ? "Unlock the lobby" : "Lock the lobby"}
                            </Button>
                            <Button onClick={() => step("start")} disabled={busy !== null}>
                                {busy === "start" && <Loader2 className="h-4 w-4 animate-spin" />}
                                Start the game
                            </Button>
                        </>
                    )}
                    {inProgress && (
                        <Button
                            variant="outline"
                            onClick={() => step("end")}
                            disabled={busy !== null}
                        >
                            {busy === "end" && <Loader2 className="h-4 w-4 animate-spin" />}
                            End the game
                        </Button>
                    )}
                    {(game.state === "draft" || game.state === "ended") && (
                        <Button
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => setConfirmingDelete(true)}
                            disabled={busy !== null}
                        >
                            Delete this game
                        </Button>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                    <CardHeader>
                        <CardTitle>Game code</CardTitle>
                        <CardDescription>{codeHint}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <p className="text-6xl font-black tracking-[0.3em] text-center py-6">
                            {game.join_code}
                        </p>
                        <p className="text-xs text-muted-foreground text-center">
                            Players go to the live quiz page on their phones and type this code.
                        </p>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>Settings</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm">
                        <Row label="Class" value={LIVE_CLASS_LABELS[game.class_year]} />
                        <Row
                            label="Subject"
                            value={game.subject ?? `Mixed: every subject of ${LIVE_CLASS_LABELS[game.class_year]}`}
                        />
                        <Row
                            label="Topics"
                            value={game.topics.length > 0 ? game.topics.join(", ") : "Every topic"}
                        />
                        <Row label="Questions" value={String(game.question_count)} />
                        <Row label="Time to read" value={`${game.question_seconds} seconds`} />
                        <Row label="Time to answer" value={`${game.answer_seconds} seconds`} />
                        <Row label="Guests" value={game.guests_allowed ? "Allowed, under a nickname" : "Not allowed"} />
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle>Players</CardTitle>
                    <CardDescription>
                        {playing.length} in the game
                        {game.state === "ended" && podium.length > 0 ? ". The podium first." : ""}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {state?.players.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Nobody has joined yet.</p>
                    ) : (
                        <ul className="divide-y">
                            {(game.state === "ended" ? podium : playing).map((player, index) => (
                                <li key={player.id} className="flex items-center justify-between py-2 text-sm">
                                    <span className="flex items-center gap-2">
                                        {game.state === "ended" && (
                                            <span className="w-6 text-muted-foreground">{index + 1}.</span>
                                        )}
                                        <span className="font-medium">{player.name ?? "A guest"}</span>
                                        {player.guest && <Badge variant="outline">Guest</Badge>}
                                    </span>
                                    <span className="flex items-center gap-2">
                                        <span>{player.score} points</span>
                                        {game.state !== "ended" && (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-destructive"
                                                onClick={() =>
                                                    act("remove", () =>
                                                        removeLivePlayer(gameId, hostCode, player.id),
                                                    )
                                                }
                                                disabled={busy !== null}
                                            >
                                                {busy === "remove" ? (
                                                    <Loader2 className="h-4 w-4 animate-spin" />
                                                ) : (
                                                    <UserMinus className="h-4 w-4" />
                                                )}
                                                Remove
                                            </Button>
                                        )}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </CardContent>
            </Card>

            <AlertDialog open={confirmingDelete} onOpenChange={(open) => !open && setConfirmingDelete(false)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this live quiz?</AlertDialogTitle>
                        <AlertDialogDescription>
                            "{game.title}" and everything in it will be removed for good.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={busy !== null}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDelete}
                            disabled={busy !== null}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

function Row({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">{label}</span>
            <span className="text-right">{value}</span>
        </div>
    );
}
