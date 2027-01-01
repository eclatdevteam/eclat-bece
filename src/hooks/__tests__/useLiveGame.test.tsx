// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { supabase } from "@/integrations/supabase/client";
import { LIVE_GAME_START, REMOVED_SENTENCE, liveGameReducer, removedPlayerOf, useLiveGame } from "../useLiveGame";
import type { LivePublicGame, LiveRoomQuestion } from "@/services/livePlayer";

// The database's calls and the channel are stood in for: the channel keeps what it is told to
// listen for, and the test sends the messages the room would.
const mocks = vi.hoisted(() => {
    type Handler = (message: { payload: unknown }) => void;
    class ChannelStandIn {
        handlers: Record<string, Handler> = {};
        callback: ((status: string) => void) | null = null;
        on(_kind: string, options: { event: string }, handler: Handler) {
            this.handlers[options.event] = handler;
            return this;
        }
        subscribe(callback: (status: string) => void) {
            this.callback = callback;
            return this;
        }
    }
    return { ChannelStandIn, current: null as ChannelStandIn | null };
});

vi.mock("@/integrations/supabase/client", () => ({
    supabase: {
        rpc: vi.fn(),
        channel: vi.fn(() => {
            mocks.current = new mocks.ChannelStandIn();
            return mocks.current;
        }),
        removeChannel: vi.fn(async () => "ok"),
    },
}));

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);

const GAME_ID = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";

const GAME: LivePublicGame = {
    id: GAME_ID,
    title: "Friday quiz",
    state: "lobby",
    class_year: "year_6",
    subject: null,
    topics: [],
    question_count: 2,
    question_seconds: 10,
    answer_seconds: 20,
    guests_allowed: true,
    current_index: 0,
    question_started_at: null,
    lobby_locked: false,
    join_code: "13579",
};
const QUESTION: LiveRoomQuestion = {
    text: "What is 2 + 2?",
    image_url: null,
    passage: null,
    options: [0, 1, 2, 3].map((index) => ({ index, text: `Option ${index}`, image_url: null })),
};
const TOP = [
    { name: "Ada Obi", score: 1900 },
    { name: "Bola A.", score: 1500 },
];
const YOU = { player_id: "p1", score: 900, place: 2, name: "Ada Obi" };
const inState = (state: LivePublicGame["state"], extra: Partial<LivePublicGame> = {}): LivePublicGame => ({ ...GAME, state, ...extra });

// How the page asks the hook to follow the game: as the guest, as the student, or for nobody.
const useAsGuest = () => useLiveGame(GAME_ID, "p1", "a-secret", true);
const useAsStudent = () => useLiveGame(GAME_ID, null, null, true);
const useForNobody = () => useLiveGame(GAME_ID, null, null, false);

// What the database answers between calls; a test changes what it needs.
let db: { state?: unknown; question?: unknown; scores?: unknown; answer?: unknown };

beforeEach(() => {
    db = {
        state: { ok: true, game: GAME, you: { player_id: "p1", score: 0 } },
        question: { ok: true, question: null, opens_at: null, closes_at: null },
        scores: { ok: true, players: 2, top: TOP, you: YOU },
        answer: { ok: true, correct: true, points: 900, score: 900 },
    };
    mocks.current = null;
    rpc.mockReset();
    vi.mocked(supabase.channel).mockClear();
    vi.mocked(supabase.removeChannel).mockClear();
    rpc.mockImplementation(async (name) => {
        switch (name) {
            case "live_game_public_state":
                return { data: db.state, error: null };
            case "live_open_question":
                return { data: db.question, error: null };
            case "live_scores":
                return { data: db.scores, error: null };
            case "live_submit_answer":
                return { data: db.answer, error: null };
            default:
                throw new Error(`no stand-in for ${String(name)}`);
        }
    });
});

const send = async (event: string, payload: unknown) => {
    await act(async () => {
        mocks.current?.handlers[event]?.({ payload });
    });
};
const joinChannel = async (status = "SUBSCRIBED") => {
    await act(async () => {
        mocks.current?.callback?.(status);
    });
};

describe("liveGameReducer", () => {
    const start = liveGameReducer(LIVE_GAME_START, { type: "joining" });
    expect(start).toEqual(LIVE_GAME_START);

    it("plays a game through the messages of the room", () => {
        let view = liveGameReducer(start, { type: "step", at: 1000, message: { action: "open_lobby", game: inState("lobby") } });
        expect(view.phase).toBe("lobby");

        view = liveGameReducer(view, {
            type: "step",
            at: 5000,
            message: { action: "start", game: inState("question", { question_started_at: "2027-01-01T17:00:00.000Z" }), question: QUESTION },
        });
        expect(view.phase).toBe("question");
        expect(view.opensAt).toBe(15000);
        expect(view.closesAt).toBe(35000);
        expect(view.choice).toBeNull();
        expect(view.live).toBe(true);

        view = liveGameReducer(view, { type: "answer", index: 2 });
        expect(view.choice).toEqual({ index: 2 });
        expect(view.note).toBe("Saving your answer...");
        view = liveGameReducer(view, { type: "answered", index: 2, result: { correct: true, points: 900, score: 900 }, note: "Answer saved.", kept: true });
        expect(view.choice).toEqual({ index: 2, correct: true, points: 900 });

        view = liveGameReducer(view, {
            type: "step",
            at: 36000,
            message: { action: "close_question", game: inState("scores"), closed: { position: 0, correct_index: 2, answered: 1 }, scores: { top: TOP, players: 2 } },
        });
        expect(view.phase).toBe("scores");
        expect(view.choice).toEqual({ index: 2, correct: true, points: 900 });
        expect(view.top).toEqual(TOP);

        // the second question: no answer from this phone, seen live, so it is "time's up"
        view = liveGameReducer(view, { type: "step", at: 60000, message: { action: "next", game: inState("question", { current_index: 1 }), question: QUESTION } });
        expect(view.choice).toBeNull();
        view = liveGameReducer(view, {
            type: "step",
            at: 91000,
            message: { action: "close_question", game: inState("scores", { current_index: 1 }), closed: { position: 1, correct_index: 0, answered: 1 }, scores: { top: TOP, players: 2 } },
        });
        expect(view.phase).toBe("scores");
        expect(view.choice).toBeNull();

        view = liveGameReducer(view, { type: "scores", you: { score: 900, place: 2, name: "Ada Obi" }, top: TOP, players: 2 });
        expect(view.you?.place).toBe(2);

        view = liveGameReducer(view, { type: "step", at: 100000, message: { action: "next", game: inState("ended"), scores: { top: TOP, players: 2 }, podium: TOP } });
        expect(view.phase).toBe("ended");
        expect(view.podium).toEqual(TOP);
        expect(view.you?.score).toBe(900);
    });

    it("a phone that read the game after a reload saw no message, and keeps what it can of the same question", () => {
        const live = liveGameReducer(start, { type: "step", at: 1000, message: { action: "start", game: inState("question"), question: QUESTION } });
        const answered = liveGameReducer(live, { type: "answer", index: 1 });
        // the same question, read again: the choice stands
        const same = liveGameReducer(answered, { type: "state", game: inState("question"), question: QUESTION, opensAt: 5000, closesAt: 25000 });
        expect(same.choice).toEqual({ index: 1 });
        expect(same.opensAt).toBe(5000);
        // after a reload: nothing is known of a choice, and the question was not seen live
        const reloaded = liveGameReducer(start, { type: "state", game: inState("scores"), question: { ...QUESTION, correct_index: 1 }, opensAt: null, closesAt: null, you: { score: 900, place: 2, name: "Ada Obi" }, top: TOP, players: 2 });
        expect(reloaded.phase).toBe("scores");
        expect(reloaded.choice).toBeNull();
        expect(reloaded.live).toBe(false);
        expect(reloaded.you?.place).toBe(2);
    });

    it("an answer that did not go through frees the shape", () => {
        const live = liveGameReducer(start, { type: "step", at: 1000, message: { action: "start", game: inState("question"), question: QUESTION } });
        const tooLate = liveGameReducer(liveGameReducer(live, { type: "answer", index: 3 }), { type: "answered", index: 3, note: "Too late: the time to answer is over.", kept: false });
        expect(tooLate.choice).toBeNull();
        expect(tooLate.note).toBe("Too late: the time to answer is over.");
    });

    it("the host takes the player out, or the game is not theirs", () => {
        const out = liveGameReducer(start, { type: "removed" });
        expect(out.phase).toBe("removed");
        expect(out.message).toBe(REMOVED_SENTENCE);
        const refused = liveGameReducer(start, { type: "refused", message: "You are not in this game." });
        expect(refused.phase).toBe("refused");
        expect(refused.game).toBeNull();
    });

    it("the podium falls back to the best three of the scores", () => {
        const withScores = { ...start, top: TOP };
        const ended = liveGameReducer(withScores, { type: "state", game: inState("ended"), question: null, opensAt: null, closesAt: null });
        expect(ended.podium).toEqual(TOP);
    });
});

describe("removedPlayerOf", () => {
    it("names the player of a message about a removal, and nothing else", () => {
        expect(removedPlayerOf({ player_id: "p1", players: 3 })).toBe("p1");
        expect(removedPlayerOf({ players: 3 })).toBeNull();
        expect(removedPlayerOf(null)).toBeNull();
    });
});

describe("useLiveGame", () => {
    it("listens on the game's private channel, asks where the game is, and follows the room to the podium", async () => {
        const { result, unmount } = renderHook(useAsGuest);
        expect(supabase.channel).toHaveBeenCalledWith(`live-game:${GAME_ID}`, { config: { private: true } });
        expect(result.current.view.phase).toBe("joining");
        expect(rpc).not.toHaveBeenCalled();

        await joinChannel();
        await waitFor(() => expect(result.current.view.phase).toBe("lobby"));
        expect(result.current.listening).toBe(true);
        expect(rpc).toHaveBeenCalledWith("live_game_public_state", { p_game_id: GAME_ID, p_player_id: "p1", p_guest_secret: "a-secret" });

        // the question starts: the countdown runs from the arrival of the message
        const before = Date.now();
        await send("step", { action: "start", game: inState("question", { question_started_at: new Date(before).toISOString() }), question: QUESTION });
        expect(result.current.view.phase).toBe("question");
        expect(result.current.view.opensAt).toBeGreaterThanOrEqual(before + 10000);
        expect(result.current.view.closesAt).toBe(result.current.view.opensAt! + 20000);

        // an answer, once
        await act(async () => {
            await result.current.answer(2);
        });
        await act(async () => {
            await result.current.answer(1);
        });
        expect(rpc).toHaveBeenCalledWith("live_submit_answer", { p_game_id: GAME_ID, p_choice_index: 2, p_player_id: "p1", p_guest_secret: "a-secret" });
        expect(rpc.mock.calls.filter(([name]) => name === "live_submit_answer")).toHaveLength(1);
        expect(result.current.view.choice).toEqual({ index: 2, correct: true, points: 900 });
        expect(result.current.view.note).toBe("Answer saved.");

        // the question closes: the room's best five, and the player's own place from the database
        await send("step", {
            action: "close_question",
            game: inState("scores"),
            closed: { position: 0, correct_index: 2, answered: 1 },
            scores: { top: TOP, players: 2 },
        });
        await waitFor(() => expect(result.current.view.you?.place).toBe(2));
        expect(result.current.view.phase).toBe("scores");
        expect(result.current.view.choice).toEqual({ index: 2, correct: true, points: 900 });

        // the game ends with a podium
        await send("step", { action: "next", game: inState("ended"), scores: { top: TOP, players: 2 }, podium: TOP });
        expect(result.current.view.phase).toBe("ended");
        expect(result.current.view.podium).toEqual(TOP);
        expect(result.current.view.you?.score).toBe(900);

        unmount();
        expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
    });

    it("a phone that reloads in a question asks the database, and uses its clock", async () => {
        const started = new Date(Date.now() - 5000).toISOString();
        db.state = { ok: true, game: inState("question", { question_started_at: started }), you: { player_id: "p1", score: 0 } };
        const opens = new Date(Date.now() + 5000).toISOString();
        const closes = new Date(Date.now() + 25000).toISOString();
        db.question = { ok: true, question: QUESTION, opens_at: opens, closes_at: closes };
        const { result } = renderHook(useAsGuest);
        await joinChannel();
        await waitFor(() => expect(result.current.view.phase).toBe("question"));
        expect(result.current.view.live).toBe(false);
        expect(result.current.view.opensAt).toBe(Date.parse(opens));
        expect(result.current.view.closesAt).toBe(Date.parse(closes));
        expect(result.current.view.question).toEqual(QUESTION);
        expect(rpc).toHaveBeenCalledWith("live_open_question", { p_game_id: GAME_ID, p_player_id: "p1", p_guest_secret: "a-secret" });
    });

    it("a phone that reloads on the scores asks for them", async () => {
        db.state = { ok: true, game: inState("scores", { question_started_at: new Date().toISOString() }), you: { player_id: "p1", score: 900 } };
        db.question = { ok: true, question: { ...QUESTION, correct_index: 1 }, opens_at: null, closes_at: null };
        const { result } = renderHook(useAsGuest);
        await joinChannel();
        await waitFor(() => expect(result.current.view.you?.place).toBe(2));
        expect(result.current.view.phase).toBe("scores");
        expect(result.current.view.question?.correct_index).toBe(1);
        expect(result.current.view.top).toEqual(TOP);
    });

    it("says when an answer is too late, and frees the shape", async () => {
        db.answer = { ok: false, error: "too_late" };
        const { result } = renderHook(useAsGuest);
        await joinChannel();
        await send("step", { action: "start", game: inState("question"), question: QUESTION });
        await act(async () => {
            await result.current.answer(0);
        });
        expect(result.current.view.choice).toBeNull();
        expect(result.current.view.note).toBe("Too late: the time to answer is over.");
    });

    it("keeps the shape when the database says the question is answered already", async () => {
        db.answer = { ok: false, error: "answered" };
        const { result } = renderHook(useAsGuest);
        await joinChannel();
        await send("step", { action: "start", game: inState("question"), question: QUESTION });
        await act(async () => {
            await result.current.answer(1);
        });
        expect(result.current.view.choice).toEqual({ index: 1, correct: undefined, points: undefined });
        expect(result.current.view.note).toBe("You have answered this question.");
    });

    it("the host takes the player out by name", async () => {
        const { result } = renderHook(useAsGuest);
        await joinChannel();
        await waitFor(() => expect(result.current.view.phase).toBe("lobby"));
        await send("player_removed", { player_id: "p1", players: 1 });
        expect(result.current.view.phase).toBe("removed");
        expect(result.current.view.message).toBe(REMOVED_SENTENCE);
    });

    it("a student whose id the page does not know is told by the database, when a removal is announced, whether they are still in", async () => {
        const { result } = renderHook(useAsStudent);
        await joinChannel();
        await waitFor(() => expect(result.current.view.phase).toBe("lobby"));
        // the host takes a player out; the page cannot tell which, so it asks: this student is out
        db.state = { ok: false, error: "not_a_player" };
        await send("player_removed", { player_id: "somebody-else", players: 1 });
        await waitFor(() => expect(result.current.view.phase).toBe("removed"));
        expect(result.current.view.message).toBe(REMOVED_SENTENCE);
    });

    it("somebody who is not in the game is told so, and the page gets the sentence", async () => {
        db.state = { ok: false, error: "not_a_player" };
        const { result } = renderHook(useAsGuest);
        await joinChannel();
        await waitFor(() => expect(result.current.view.phase).toBe("refused"));
        expect(result.current.view.message).toBe("You are not in this game.");
    });

    it("a channel that is refused (the game is not open) still has the state read from the database, and the channel is removed", async () => {
        db.state = { ok: true, game: inState("ended"), you: { player_id: "p1", score: 900 } };
        const { result } = renderHook(useAsGuest);
        await joinChannel("CHANNEL_ERROR");
        await waitFor(() => expect(result.current.view.phase).toBe("ended"));
        expect(result.current.listening).toBe(false);
        expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
    });

    it("after an answer, the place of the question before is not kept: it waits for the player's own scores", () => {
        const before = { ...LIVE_GAME_START, phase: "question" as const, game: inState("question"), you: { score: 0, place: 1, name: "Ada Obi" }, choice: { index: 1 } };
        const answered = liveGameReducer(before, { type: "answered", index: 1, result: { correct: true, points: 737, score: 737 }, note: "Answer saved.", kept: true });
        expect(answered.you).toEqual({ score: 737, name: "Ada Obi" });
        const afterClose = liveGameReducer(answered, {
            type: "scores",
            you: { score: 737, place: 2, name: "Ada Obi" },
            top: TOP,
            players: 2,
        });
        expect(afterClose.you?.place).toBe(2);
    });

    it("ignores a message that is not a step of the game", async () => {
        const { result } = renderHook(useAsGuest);
        await joinChannel();
        await waitFor(() => expect(result.current.view.phase).toBe("lobby"));
        await send("step", { hello: "room" });
        expect(result.current.view.phase).toBe("lobby");
    });

    it("a phone that waits asks the database now and then, in case a message never came", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            const { result } = renderHook(useAsGuest);
            await joinChannel();
            await waitFor(() => expect(result.current.view.phase).toBe("lobby"));
            const reads = () => rpc.mock.calls.filter(([name]) => name === "live_game_public_state").length;
            const before = reads();
            expect(before).toBeGreaterThan(0);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(21_000);
            });
            expect(reads()).toBeGreaterThan(before);
            expect(result.current.view.phase).toBe("lobby");
        } finally {
            vi.useRealTimers();
        }
    });

    it("asks nothing while the page does not know who plays", () => {
        const { result } = renderHook(useForNobody);
        expect(supabase.channel).not.toHaveBeenCalled();
        expect(rpc).not.toHaveBeenCalled();
        expect(result.current.view.phase).toBe("joining");
    });
});
