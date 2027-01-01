// The state of a game as its host reads it: behind the host code, and again every few seconds
// while the game runs, so that the page follows the game on its own.
import { useCallback, useEffect, useRef, useState } from "react";
import { LiveRefused, getLiveHostState, type LiveHostState } from "@/services/live";

/** How often the game is read again. */
const READ_EVERY_MS = 5000;

export function useLiveHostState(gameId: string, hostCode: string | null) {
    const [state, setState] = useState<LiveHostState | null>(null);
    const [refusal, setRefusal] = useState<LiveRefused | null>(null);
    const [reading, setReading] = useState(false);
    const latest = useRef<LiveHostState | null>(null);

    const read = useCallback(async () => {
        if (!hostCode) return;
        setReading(true);
        try {
            const next = await getLiveHostState(gameId, hostCode);
            latest.current = next;
            setState(next);
            setRefusal(null);
        } catch (error) {
            if (error instanceof LiveRefused) {
                // The code is wrong, the game is locked or gone: the page says so and stops.
                setRefusal(error);
                return;
            }
            // A fault on the way: the page keeps what it last read, and tries again.
            console.error("Could not read the live game:", error);
        } finally {
            setReading(false);
        }
    }, [gameId, hostCode]);

    useEffect(() => {
        latest.current = null;
        setState(null);
        setRefusal(null);
        if (!hostCode) return;
        read();
        const timer = window.setInterval(() => {
            // A game that is over does not change, and a tab that is hidden need not follow.
            if (latest.current?.game.state === "ended" || document.hidden) return;
            read();
        }, READ_EVERY_MS);
        return () => window.clearInterval(timer);
    }, [hostCode, read]);

    return { state, refusal, reading, reread: read };
}
