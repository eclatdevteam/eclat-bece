// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { forgetHostCode, getHostCode, rememberHostCode, useHostCode } from "../liveHostCode";

const GAME_A = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const GAME_B = "1a2b3c4d-0000-4000-8000-000000000001";

beforeEach(() => {
    forgetHostCode(GAME_A);
    forgetHostCode(GAME_B);
});

describe("the host code of a game in this tab", () => {
    it("is nothing until it is remembered, and then it is the code, for that game only", () => {
        expect(getHostCode(GAME_A)).toBeNull();
        rememberHostCode(GAME_A, "54321");
        expect(getHostCode(GAME_A)).toBe("54321");
        expect(getHostCode(GAME_B)).toBeNull();
    });

    it("is forgotten on request, and forgetting what was not there changes nothing", () => {
        rememberHostCode(GAME_A, "54321");
        forgetHostCode(GAME_A);
        expect(getHostCode(GAME_A)).toBeNull();
        expect(() => forgetHostCode(GAME_A)).not.toThrow();
    });

    it("is the last code remembered for a game", () => {
        rememberHostCode(GAME_A, "54321");
        rememberHostCode(GAME_A, "98765");
        expect(getHostCode(GAME_A)).toBe("98765");
    });

    it("is written to no storage of the browser", () => {
        rememberHostCode(GAME_A, "54321");
        expect(window.localStorage.length).toBe(0);
        expect(window.sessionStorage.length).toBe(0);
        expect(document.cookie).not.toContain("54321");
    });
});

describe("useHostCode", () => {
    it("gives null, then the code once it is remembered, then null once it is forgotten", () => {
        const { result } = renderHook(() => useHostCode(GAME_A));
        expect(result.current).toBeNull();
        act(() => rememberHostCode(GAME_A, "54321"));
        expect(result.current).toBe("54321");
        act(() => forgetHostCode(GAME_A));
        expect(result.current).toBeNull();
    });

    it("does not change when another game's code is remembered", () => {
        const { result } = renderHook(() => useHostCode(GAME_A));
        act(() => rememberHostCode(GAME_B, "11111"));
        expect(result.current).toBeNull();
    });

    it("gives null while there is no game yet", () => {
        const { result } = renderHook(() => useHostCode(undefined));
        expect(result.current).toBeNull();
    });
});
