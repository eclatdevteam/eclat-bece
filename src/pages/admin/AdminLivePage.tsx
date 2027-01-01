import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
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
import { Loader2, Plus, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { useAdminPermissions } from "@/hooks/useAdminPermissions";
import { deleteLiveGame, fetchLiveGames, type LiveGame } from "@/services/live";
import { forgetHostCode } from "@/lib/liveHostCode";
import { LIVE_CLASS_LABELS, LIVE_STATE_LABELS, formatLiveWhen, liveStateStyle } from "@/lib/liveLabels";
import { HostCodeForm } from "@/components/admin/HostCodeForm";
import { ResetLiveHostCodeDialog } from "@/components/admin/ResetLiveHostCodeDialog";

export default function AdminLivePage() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { isSuperAdmin } = useAdminPermissions();
    const [search, setSearch] = useState("");
    const [opening, setOpening] = useState<LiveGame | null>(null);
    const [resetting, setResetting] = useState<LiveGame | null>(null);
    const [deleting, setDeleting] = useState<LiveGame | null>(null);
    const [deletingBusy, setDeletingBusy] = useState(false);

    const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
        queryKey: queryKeys.liveGames(),
        queryFn: fetchLiveGames,
    });

    const games = (data?.games ?? []).filter((game) =>
        game.title.toLowerCase().includes(search.trim().toLowerCase()),
    );

    const handleDelete = async () => {
        if (!deleting) return;
        setDeletingBusy(true);
        try {
            await deleteLiveGame(deleting.id);
            forgetHostCode(deleting.id);
            toast.success("Live quiz deleted");
            setDeleting(null);
            await queryClient.invalidateQueries({ queryKey: queryKeys.liveGames() });
        } catch (err) {
            console.error("Error deleting live quiz:", err);
            toast.error("Could not delete the live quiz");
        } finally {
            setDeletingBusy(false);
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Live quizzes</h1>
                    <p className="text-muted-foreground">
                        Run a quiz with the whole class, each player on a phone.
                    </p>
                </div>
                <Button asChild>
                    <Link to="/admin/live/new">
                        <Plus className="h-4 w-4" />
                        New live quiz
                    </Link>
                </Button>
            </div>

            <div className="flex items-center gap-2">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search live quizzes..."
                        className="pl-8"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>
                <Button
                    variant="outline"
                    size="icon"
                    onClick={() => refetch()}
                    disabled={isFetching}
                    aria-label="Refresh"
                >
                    {isFetching ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                        <RefreshCw className="h-4 w-4" />
                    )}
                </Button>
            </div>

            <div className="rounded-md border bg-card">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Live quiz</TableHead>
                            <TableHead>State</TableHead>
                            <TableHead>Class</TableHead>
                            <TableHead>Players</TableHead>
                            <TableHead>Created</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading ? (
                            <TableRow>
                                <TableCell colSpan={6} className="h-24 text-center">
                                    <div className="flex justify-center items-center gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                        Loading live quizzes...
                                    </div>
                                </TableCell>
                            </TableRow>
                        ) : isError ? (
                            <TableRow>
                                <TableCell colSpan={6} className="h-24 text-center text-destructive" role="alert">
                                    Could not load live quizzes.
                                    <div className="mt-2">
                                        <Button variant="outline" size="sm" onClick={() => refetch()}>
                                            Try again
                                        </Button>
                                    </div>
                                    <span className="sr-only">{String(error)}</span>
                                </TableCell>
                            </TableRow>
                        ) : games.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                                    {search ? "No live quiz matches." : "No live quizzes yet."}
                                </TableCell>
                            </TableRow>
                        ) : (
                            games.map((game) => (
                                <TableRow key={game.id}>
                                    <TableCell>
                                        <span className="font-medium">{game.title}</span>
                                        {game.subject && (
                                            <span className="block text-xs text-muted-foreground">
                                                {game.subject}
                                                {game.topics.length > 0 ? ` · ${game.topics.length} topic${game.topics.length > 1 ? "s" : ""}` : ""}
                                            </span>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="secondary" className={liveStateStyle(game.state)}>
                                            {LIVE_STATE_LABELS[game.state]}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="outline">{LIVE_CLASS_LABELS[game.class_year]}</Badge>
                                    </TableCell>
                                    <TableCell>
                                        {data?.playersByGame[game.id] ?? 0}
                                    </TableCell>
                                    <TableCell className="text-sm text-muted-foreground">
                                        {formatLiveWhen(game.created_at)}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex justify-end gap-2">
                                            <Button variant="outline" size="sm" onClick={() => setOpening(game)}>
                                                Open
                                            </Button>
                                            {isSuperAdmin && (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => setResetting(game)}
                                                >
                                                    Reset host code
                                                </Button>
                                            )}
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-destructive"
                                                onClick={() => setDeleting(game)}
                                            >
                                                Delete
                                            </Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>

            <Dialog open={!!opening} onOpenChange={(open) => !open && setOpening(null)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Open the live quiz</DialogTitle>
                        <DialogDescription>
                            {opening
                                ? `Enter the host code of "${opening.title}" to open it. The game code of the players does not open it.`
                                : ""}
                        </DialogDescription>
                    </DialogHeader>
                    {opening && (
                        <HostCodeForm
                            gameId={opening.id}
                            onAccepted={() => {
                                const id = opening.id;
                                setOpening(null);
                                navigate(`/admin/live/${id}`);
                            }}
                            onCancel={() => setOpening(null)}
                        />
                    )}
                </DialogContent>
            </Dialog>

            <ResetLiveHostCodeDialog game={resetting} onOpenChange={(open) => !open && setResetting(null)} />

            <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this live quiz?</AlertDialogTitle>
                        <AlertDialogDescription>
                            "{deleting?.title}" and everything in it, the players and their answers, will be
                            removed for good. A game in progress ends for everybody.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deletingBusy}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDelete}
                            disabled={deletingBusy}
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
