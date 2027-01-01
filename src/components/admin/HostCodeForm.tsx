import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { LiveRefused, checkLiveHostCode } from "@/services/live";
import { rememberHostCode } from "@/lib/liveHostCode";

interface HostCodeFormProps {
    gameId: string;
    /** Called with the code once the database has said that it is right. */
    onAccepted: (code: string) => void;
    onCancel?: () => void;
}

/** Asks for the host code of a game. The database decides; a wrong code is counted there. */
export function HostCodeForm({ gameId, onAccepted, onCancel }: HostCodeFormProps) {
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy) return;
        const typed = code.trim();
        if (!/^\d{5}$/.test(typed)) {
            setMessage("The host code is five digits.");
            return;
        }
        setBusy(true);
        try {
            await checkLiveHostCode(gameId, typed);
            // The code is kept for this tab only, in the memory, never in a storage.
            rememberHostCode(gameId, typed);
            setMessage(null);
            setCode("");
            onAccepted(typed);
        } catch (error) {
            // The next try starts from an empty field.
            setCode("");
            setMessage(
                error instanceof LiveRefused ? error.message : "The code could not be checked. Try again.",
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
                <Label htmlFor={`host-code-${gameId}`}>Host code</Label>
                <Input
                    id={`host-code-${gameId}`}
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
            <div className="flex gap-2">
                <Button type="submit" disabled={busy}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    Open the game
                </Button>
                {onCancel && (
                    <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
                        Cancel
                    </Button>
                )}
            </div>
        </form>
    );
}
