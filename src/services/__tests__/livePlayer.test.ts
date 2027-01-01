import { describe, it, expect, vi, beforeEach } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import {
    LivePlayerRefused,
    asStepMessage,
    joinLiveGame,
    lookupLiveGame,
    readLiveGame,
    readLiveQuestion,
    readLiveScores,
    submitLiveAnswer,
} from "../livePlayer";

// The player's calls go to the database; its function calls are stood in for here.
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn() },
}));

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);

const GAME_ID = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const CODE = "13579";
const GAME = {
    id: GAME_ID,
    title: "Friday quiz",
    state: "lobby",
    class_year: "year_6",
    subject: null,
    topics: [],
    question_count: 10,
    question_seconds: 10,
    answer_seconds: 20,
    guests_allowed: true,
    current_index: 0,
    question_started_at: null,
    lobby_locked: false,
    join_code: CODE,
};
const QUESTION = {
    text: "What is 2 + 2?",
    image_url: null,
    passage: null,
    options: [
        { index: 0, text: "3", image_url: null },
        { index: 1, text: "4", image_url: null },
        { index: 2, text: "5", image_url: null },
        { index: 3, text: "22", image_url: null },
    ],
};
const STUDENT = { playerId: null, guestSecret: null };
const GUEST = { playerId: "11111111-1111-4111-8111-111111111111", guestSecret: "a-guest-secret-of-32-chars" };

const refuses = (error: string) => ({ data: { ok: false, error }, error: null });

beforeEach(() => {
    rpc.mockReset();
});

describe("lookupLiveGame", () => {
    it("asks by the code and gives the game back", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, game: GAME }, error: null });
        await expect(lookupLiveGame(CODE)).resolves.toEqual(GAME);
        expect(rpc).toHaveBeenCalledWith("live_lookup_by_code", { p_join_code: CODE });
    });

    it("gives the sentence of the database when no game has the code, and when the caller has tried too often", async () => {
        rpc.mockResolvedValueOnce(refuses("not_found"));
        await expect(lookupLiveGame("00000")).rejects.toThrow("No game has this code.");
        rpc.mockResolvedValueOnce(refuses("too_many_tries"));
        await expect(lookupLiveGame("00000")).rejects.toThrow("Too many wrong codes. Try again in ten minutes.");
    });

    it("gives a fault of the line on as it is", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: new Error("offline") });
        await expect(lookupLiveGame(CODE)).rejects.toThrow("offline");
    });
});

describe("joinLiveGame", () => {
    it("a guest joins under a nickname and with a secret, and gets the id of their row", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, player_id: GUEST.playerId, game: GAME }, error: null });
        await expect(joinLiveGame({ joinCode: CODE, nickname: "Ada Obi", guestSecret: GUEST.guestSecret })).resolves.toEqual({
            playerId: GUEST.playerId,
            game: GAME,
        });
        expect(rpc).toHaveBeenCalledWith("live_join_game", {
            p_join_code: CODE,
            p_nickname: "Ada Obi",
            p_guest_secret: GUEST.guestSecret,
        });
    });

    it("a student joins with the code alone", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, player_id: "p", game: GAME }, error: null });
        await joinLiveGame({ joinCode: CODE });
        expect(rpc).toHaveBeenCalledWith("live_join_game", { p_join_code: CODE, p_nickname: undefined, p_guest_secret: undefined });
    });

    it.each([
        ["guests_off", "Sign in to join this game: it takes players with an account only."],
        ["nickname_invalid", "A nickname is 4 to 16 characters: letters and digits, with single spaces between words."],
        ["nickname_unavailable", "That name is not available. Try another."],
        ["nickname_taken", "That name is taken in this game. Try another."],
        ["started", "That game has already started."],
        ["locked", "The host has closed the lobby. Ask to be let in."],
        ["full", "That game is full."],
        ["students_only", "Only a student account can play."],
        ["removed", "The host took you out of this game."],
    ])("gives the sentence of a refusal: %s", async (error, sentence) => {
        rpc.mockResolvedValueOnce(refuses(error));
        const refusal = await joinLiveGame({ joinCode: CODE }).catch((e: unknown) => e);
        expect(refusal).toBeInstanceOf(LivePlayerRefused);
        expect((refusal as LivePlayerRefused).message).toBe(sentence);
        expect((refusal as LivePlayerRefused).code).toBe(error);
    });

    it("a code the database does not know is refused with its own, not with an error of the line", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: false, error: 42 }, error: null });
        await expect(joinLiveGame({ joinCode: CODE })).rejects.toThrow("That did not work. Try again.");
    });
});

describe("the reads of a player", () => {
    it("sends the game and, for a guest, their id and secret", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, game: GAME, you: { player_id: GUEST.playerId, score: 300 } }, error: null });
        await expect(readLiveGame(GAME_ID, GUEST)).resolves.toEqual({ game: GAME, score: 300 });
        expect(rpc).toHaveBeenCalledWith("live_game_public_state", { p_game_id: GAME_ID, p_player_id: GUEST.playerId, p_guest_secret: GUEST.guestSecret });
    });

    it("a student's read sends no id and no secret", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, game: GAME, you: { player_id: "p", score: 0 } }, error: null });
        await readLiveGame(GAME_ID, STUDENT);
        expect(rpc).toHaveBeenCalledWith("live_game_public_state", { p_game_id: GAME_ID, p_player_id: undefined, p_guest_secret: undefined });
    });

    it("gives the question that is on with the two moments, as numbers", async () => {
        rpc.mockResolvedValueOnce({
            data: { ok: true, question: QUESTION, opens_at: "2027-01-01T17:00:10.000Z", closes_at: "2027-01-01T17:00:30.000Z" },
            error: null,
        });
        const read = await readLiveQuestion(GAME_ID, STUDENT);
        expect(read.question).toEqual(QUESTION);
        expect(read.closesAt! - read.opensAt!).toBe(20000);
        expect(rpc).toHaveBeenCalledWith("live_open_question", expect.objectContaining({ p_game_id: GAME_ID }));
    });

    it("gives nulls when no question is on", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, question: null, opens_at: null, closes_at: null }, error: null });
        await expect(readLiveQuestion(GAME_ID, STUDENT)).resolves.toEqual({ question: null, opensAt: null, closesAt: null });
    });

    it("gives the scores: how many play, the best five, and the player's own score and place", async () => {
        const top = [{ name: "Ada", score: 1900 }];
        const you = { player_id: "p", score: 900, place: 4, name: "Chiamaka O." };
        rpc.mockResolvedValueOnce({ data: { ok: true, players: 12, top, you }, error: null });
        await expect(readLiveScores(GAME_ID, STUDENT)).resolves.toEqual({ players: 12, top, you });
    });

    it.each(["live_game_public_state", "live_open_question", "live_scores"])("a read of %s for somebody not in the game refuses with the sentence", async (name) => {
        rpc.mockResolvedValueOnce(refuses("not_a_player"));
        const call = { live_game_public_state: readLiveGame, live_open_question: readLiveQuestion, live_scores: readLiveScores }[name];
        await expect(call(GAME_ID, GUEST)).rejects.toThrow("You are not in this game.");
    });

    it("the scores before their time refuse with the sentence", async () => {
        rpc.mockResolvedValueOnce(refuses("not_now"));
        await expect(readLiveScores(GAME_ID, STUDENT)).rejects.toThrow("The scores are not shown yet.");
    });
});

describe("submitLiveAnswer", () => {
    it("sends the choice with the game and who asks, and gives right or wrong with the points", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, correct: true, points: 900, score: 900 }, error: null });
        await expect(submitLiveAnswer(GAME_ID, GUEST, 2)).resolves.toEqual({ correct: true, points: 900, score: 900 });
        expect(rpc).toHaveBeenCalledWith("live_submit_answer", { p_game_id: GAME_ID, p_choice_index: 2, p_player_id: GUEST.playerId, p_guest_secret: GUEST.guestSecret });
        rpc.mockResolvedValueOnce({ data: { ok: true, correct: false, points: 0, score: 900 }, error: null });
        await expect(submitLiveAnswer(GAME_ID, STUDENT, 0)).resolves.toEqual({ correct: false, points: 0, score: 900 });
    });

    it.each([
        ["too_early", "Wait: the question is still being read out."],
        ["too_late", "Too late: the time to answer is over."],
        ["answered", "You have answered this question."],
        ["closed", "That question is closed."],
        ["bad_choice", "Choose one of the four shapes."],
    ])("gives the sentence of a refusal: %s", async (error, sentence) => {
        rpc.mockResolvedValueOnce(refuses(error));
        await expect(submitLiveAnswer(GAME_ID, STUDENT, 1)).rejects.toThrow(sentence);
    });
});

describe("asStepMessage", () => {
    it("takes a message of the room that has an action and a game", () => {
        const message = { action: "start", game: { ...GAME, state: "question" }, question: QUESTION };
        expect(asStepMessage(message)).toBe(message);
    });

    it.each([null, undefined, "start", {}, { action: "start" }, { game: GAME }, { action: "start", game: { id: GAME_ID } }])(
        "refuses anything else: %j",
        (payload) => {
            expect(asStepMessage(payload)).toBeNull();
        },
    );
});
