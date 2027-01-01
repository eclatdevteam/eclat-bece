// A player's way back into a game. A guest keeps the player's id and the secret the database knows,
// in the browser's storage, for that game and for no other; a student needs nothing from the
// storage, and only the id of their row is kept, in the storage of the tab, to hear a removal.
// Nothing else is kept there: no name, no device.
export interface GuestIdentity {
    playerId: string;
    secret: string;
    nickname: string;
}

const keyFor = (gameId: string) => `eclat-live-guest:${gameId}`;
const playerKeyFor = (gameId: string) => `eclat-live-player:${gameId}`;

/** A secret as the database takes one: 16 to 128 characters, letters, digits, a dash or an underscore. */
export function makeGuestSecret(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
}

/** Keeps a guest's way in for one game. If the storage refuses, the guest stays in for this page only. */
export function rememberGuest(gameId: string, guest: GuestIdentity): void {
    try {
        localStorage.setItem(keyFor(gameId), JSON.stringify(guest));
    } catch {
        // the storage is full or refused: nothing more to do
    }
}

/** The guest this browser was in a game, or null. */
export function recallGuest(gameId: string): GuestIdentity | null {
    try {
        const raw = localStorage.getItem(keyFor(gameId));
        if (!raw) return null;
        const kept = JSON.parse(raw) as Partial<GuestIdentity> | null;
        if (
            typeof kept?.playerId === "string" &&
            typeof kept.secret === "string" &&
            typeof kept.nickname === "string"
        ) {
            return kept as GuestIdentity;
        }
        return null;
    } catch {
        return null;
    }
}

/** Forgets a guest: at the end of the game, or when the host takes them out. */
export function forgetGuest(gameId: string): void {
    try {
        localStorage.removeItem(keyFor(gameId));
    } catch {
        // nothing kept, nothing to forget
    }
}

/** Keeps the id of a student's row for one game, for the tab: the channel names it if the host takes them out. */
export function rememberPlayerId(gameId: string, playerId: string): void {
    try {
        sessionStorage.setItem(playerKeyFor(gameId), playerId);
    } catch {
        // the storage is refused: a removal is read from the database instead
    }
}

export function recallPlayerId(gameId: string): string | null {
    try {
        return sessionStorage.getItem(playerKeyFor(gameId));
    } catch {
        return null;
    }
}

export function forgetPlayerId(gameId: string): void {
    try {
        sessionStorage.removeItem(playerKeyFor(gameId));
    } catch {
        // nothing kept, nothing to forget
    }
}
