import { useState, type FormEvent } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { LiveRefused, resetLiveHostCode, type LiveGame } from "@/services/live";
import { forgetHostCode } from "@/lib/liveHostCode";

interface ResetLiveHostCodeDialogProps {
    game: LiveGame | null;
    onOpenChange: (open: boolean) => void;
}

/** For a super admin: sets the host code of a game anew. The database writes the audit entry. */
export function ResetLiveHostCodeDialog({ game, onOpenChange }: ResetLiveHostCodeDialogProps) {
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    const close = () => {
        if (busy) return;
        setCode("");
        setMessage(null);
        onOpenChange(false);
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!game || busy) return;
        const typed = code.trim();
        if (!/^\d{5}$/.test(typed)) {
            setMessage("The host code is five digits.");
            return;
        }
        setBusy(true);
        try {
            await resetLiveHostCode(game.id, typed);
            // The old code opens nothing now, wherever this tab remembered it.
            forgetHostCode(game.id);
            toast.success("Host code set again");
            setCode("");
            setMessage(null);
            setBusy(false);
            onOpenChange(false);
        } catch (error) {
            setMessage(error instanceof LiveRefused ? error.message : "Could not set the host code. Try again.");
            setBusy(false);
        }
    };

    return (
        <Dialog open={!!game} onOpenChange={(open) => !open && close()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Set the host code again</DialogTitle>
                    <DialogDescription>
                        For "{game?.title}". Whoever runs the game will need the new code: tell it to them
                        in a way the players cannot hear. This is written to the audit log.
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={submit} className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="new-host-code">New host code</Label>
                        <Input
                            id="new-host-code"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={5}
                            value={code}
                            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
                            placeholder="Five digits"
                            className="text-center text-lg tracking-[0.5em]"
                            disabled={busy}
                        />
                    </div>
                    {message && (
                        <p role="alert" className="text-sm text-destructive">
                            {message}
                        </p>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={close} disabled={busy}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={busy}>
                            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                            Set the code
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
