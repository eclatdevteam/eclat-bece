// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { forgetGuest, forgetPlayerId, makeGuestSecret, recallGuest, recallPlayerId, rememberGuest, rememberPlayerId } from "../liveGuest";

const GAME_ID = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const OTHER_ID = "1a2b3c4d-0000-4000-8000-000000000001";
const GUEST = { playerId: "p1", secret: "a-secret", nickname: "Ada Obi" };

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});

describe("makeGuestSecret", () => {
    it("makes a secret as the database takes one, different each time", () => {
        const first = makeGuestSecret();
        const second = makeGuestSecret();
        expect(first).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
        expect(second).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
        expect(first).not.toBe(second);
    });
});

describe("a guest's way back", () => {
    it("is kept for one game and for no other, and is forgotten", () => {
        expect(recallGuest(GAME_ID)).toBeNull();
        rememberGuest(GAME_ID, GUEST);
        expect(recallGuest(GAME_ID)).toEqual(GUEST);
        expect(recallGuest(OTHER_ID)).toBeNull();
        forgetGuest(GAME_ID);
        expect(recallGuest(GAME_ID)).toBeNull();
    });

    it("is not there when what was kept cannot be read", () => {
        localStorage.setItem(`eclat-live-guest:${GAME_ID}`, "{not json");
        expect(recallGuest(GAME_ID)).toBeNull();
        localStorage.setItem(`eclat-live-guest:${GAME_ID}`, JSON.stringify({ playerId: "p1" }));
        expect(recallGuest(GAME_ID)).toBeNull();
    });

    it("keeps nothing but the id, the secret and the nickname", () => {
        rememberGuest(GAME_ID, GUEST);
        expect(JSON.parse(localStorage.getItem(`eclat-live-guest:${GAME_ID}`) ?? "{}")).toEqual(GUEST);
        expect(Object.keys(localStorage)).toEqual([`eclat-live-guest:${GAME_ID}`]);
    });
});

describe("the id of a student's row", () => {
    it("is kept for the tab and for one game, and is forgotten", () => {
        expect(recallPlayerId(GAME_ID)).toBeNull();
        rememberPlayerId(GAME_ID, "p2");
        expect(recallPlayerId(GAME_ID)).toBe("p2");
        expect(recallPlayerId(OTHER_ID)).toBeNull();
        expect(localStorage.length).toBe(0);
        forgetPlayerId(GAME_ID);
        expect(recallPlayerId(GAME_ID)).toBeNull();
    });
});
