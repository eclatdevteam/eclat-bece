// Where the host code of a game is kept once the admin has typed it: in the memory of this
// tab, and nowhere else. Nothing is written to the browser's storage, so a reload of the page,
// or another tab, asks for the code again.
import { useSyncExternalStore } from "react";

const codes = new Map<string, string>();
const listeners = new Set<() => void>();

function announce(): void {
    listeners.forEach((listener) => listener());
}

/** The host code of a game as this tab remembers it; null until it is typed. */
export function getHostCode(gameId: string): string | null {
    return codes.get(gameId) ?? null;
}

/** Keeps the host code for this tab, once the database has said that it is right. */
export function rememberHostCode(gameId: string, code: string): void {
    codes.set(gameId, code);
    announce();
}

/** Forgets the host code, for example when the game is deleted or the code is found wrong. */
export function forgetHostCode(gameId: string): void {
    if (codes.delete(gameId)) announce();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** The same, for a component: it renders again when the code is remembered or forgotten. */
export function useHostCode(gameId: string | undefined): string | null {
    return useSyncExternalStore(subscribe, () => (gameId ? getHostCode(gameId) : null), () => null);
}
