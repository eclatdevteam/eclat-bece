// The clock of a screen that follows something: the time now, updated five times a second while
// `active`, and standing still otherwise.
import { useEffect, useState } from "react";

export function useNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 200);
        return () => clearInterval(timer);
    }, [active]);
    return now;
}
