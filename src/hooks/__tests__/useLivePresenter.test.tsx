// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { LiveRefused, getLiveHostState, removeLivePlayer, takeLiveStep, type LiveGame, type LiveHostState } from "@/services/live";
import type { LiveStepMessage } from "@/services/livePlayer";
import { LIVE_PRESENTER_START, ROOM_NOT_TOLD, livePresenterReducer, useLivePresenter } from "../useLivePresenter";

// The database's calls and the channel are stood in for: the channel keeps what it is told to
// listen for, and the test sends the messages the room would. The clock is faked, and runs on with
// the real one, so that a test can also move it.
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
        channel: vi.fn(() => {
            mocks.current = new mocks.ChannelStandIn();
            return mocks.current;
        }),
        removeChannel: vi.fn(async () => "ok"),
    },
}));

vi.mock("@/services/live", async (original) => ({
    ...(await original<typeof import("@/services/live")>()),
    getLiveHostState: vi.fn(),
    takeLiveStep: vi.fn(),
    removeLivePlayer: vi.fn(),
}));

const GAME_ID = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const CODE = "12345";
const STARTED_AT = "2027-01-01T17:00:00.000Z";

const GAME: LiveGame = {
    id: GAME_ID,
    title: "Friday quiz",
    class_year: "year_6",
    subject: null,
    topics: [],
    question_count: 2,
    question_seconds: 10,
    answer_seconds: 20,
    guests_allowed: true,
    state: "lobby",
    current_index: 0,
    question_started_at: null,
    lobby_locked: false,
    join_code: "13579",
    created_at: "2027-01-01T10:00:00+00:00",
    ended_at: null,
};
const QUESTION = {
    text: "What is 2 + 2?",
    image_url: null,
    passage: null,
    options: [0, 1, 2, 3].map((index) => ({ index, text: `Option ${index}`, image_url: null })),
};
const ADA = { id: "p1", name: "Ada", guest: true, score: 0, removed: false };
const BOLA = { id: "p2", name: "Bola", guest: false, score: 0, removed: false };

const inState = (state: LiveGame["state"], extra: Partial<LiveGame> = {}): LiveGame => ({ ...GAME, state, ...extra });
const started = (index = 0): LiveGame => inState("question", { current_index: index, question_started_at: STARTED_AT });
const hostState = (game: LiveGame, extra: Partial<LiveHostState> = {}): LiveHostState => ({ game, players: [ADA, BOLA], question: null, answered: 0, ...extra });
const stepMessage = (action: string, game: LiveGame, extra: Partial<LiveStepMessage> = {}): LiveStepMessage => ({ action, game, ...extra });

describe("livePresenterReducer", () => {
    it("a read of a draft game or of a lobby shows no question, and the players with their number", () => {
        const draft = livePresenterReducer(LIVE_PRESENTER_START, { type: "read", state: hostState(inState("draft")) });
        expect(draft.game?.state).toBe("draft");
        expect(draft.question).toBeNull();
        expect(draft.playersIn).toBe(2);
        const lobby = livePresenterReducer(draft, { type: "read", state: hostState(inState("lobby")) });
        expect(lobby.players?.map((player) => player.name)).toEqual(["Ada", "Bola"]);
        expect(lobby.question).toBeNull();
        expect(lobby.podium).toBeNull();
    });

    it("a whole game: the lobby fills from the reads, a question starts from a message and is read, it closes, and the last next ends on the podium", () => {
        const at = Date.parse(STARTED_AT);
        // the host opens the lobby: the answer of the function is the message the room got
        let view = livePresenterReducer(LIVE_PRESENTER_START, { type: "step", message: stepMessage("open_lobby", inState("lobby")), at });
        expect(view.game?.state).toBe("lobby");
        view = livePresenterReducer(view, { type: "read", state: hostState(inState("lobby"), { players: [ADA] }) });
        expect(view.playersIn).toBe(1);
        view = livePresenterReducer(view, { type: "read", state: hostState(inState("lobby")) });
        expect(view.playersIn).toBe(2);
        // the start
        view = livePresenterReducer(view, { type: "step", message: stepMessage("start", started(), { question: QUESTION }), at });
        expect(view.game?.state).toBe("question");
        expect(view.opensAt).toBe(at + 10_000);
        expect(view.closesAt).toBe(at + 30_000);
        expect(view.timed).toBe(true);
        expect(view.question?.correct_index).toBeUndefined();
        expect(view.answered).toBe(0);
        // the same message from the room, a moment later: still one start
        const again = livePresenterReducer(view, { type: "step", message: stepMessage("start", started(), { question: QUESTION }), at: at + 80 });
        expect(again).toBe(view);
        // a read: how many have answered. The database gives the right option only once its window is over.
        view = livePresenterReducer(
            view,
            {
                type: "read",
                state: hostState(started(), { question: { ...QUESTION, opens_at: "2027-01-01T17:00:10.000Z", closes_at: "2027-01-01T17:00:30.000Z" }, answered: 1 }),
            },
        );
        expect(view.answered).toBe(1);
        expect(view.windowOver).toBe(false);
        expect(view.opensAt).toBe(at + 10_000);
        view = livePresenterReducer(view, { type: "read", state: hostState(started(), { question: { ...QUESTION, correct_index: 2 }, answered: 2 }) });
        expect(view.windowOver).toBe(true);
        expect(view.question?.correct_index).toBeUndefined();
        // the close
        view = livePresenterReducer(
            view,
            {
                type: "step",
                message: stepMessage("close_question", inState("scores"), {
                    closed: { position: 0, correct_index: 2, answered: 2 },
                    scores: { top: [{ name: "Ada", score: 900 }], players: 2 },
                }),
                at: at + 31_000,
            },
        );
        expect(view.game?.state).toBe("scores");
        expect(view.question?.correct_index).toBe(2);
        expect(view.closed).toEqual({ position: 0, correct_index: 2, answered: 2 });
        expect(view.top).toEqual([{ name: "Ada", score: 900 }]);
        expect(view.timed).toBe(false);
        expect(view.windowOver).toBe(false);
        expect(view.answered).toBe(2);
        // the read after the close keeps what the message said
        view = livePresenterReducer(view, { type: "read", state: hostState(inState("scores"), { question: { ...QUESTION, correct_index: 2 }, answered: 2 }) });
        expect(view.closed?.answered).toBe(2);
        expect(view.top).toEqual([{ name: "Ada", score: 900 }]);
        // the next question, from the host's own call
        view = livePresenterReducer(view, { type: "step", message: stepMessage("next", started(1), { question: QUESTION }), at: at + 60_000 });
        expect(view.game?.current_index).toBe(1);
        expect(view.closesAt).toBe(at + 60_000 + 30_000);
        expect(view.closed).toBeNull();
        expect(view.answered).toBe(0);
        // the last next ends the game
        view = livePresenterReducer(
            view,
            { type: "step", message: stepMessage("next", inState("ended"), { podium: [{ name: "Ada", score: 900 }, { name: "Bola", score: 500 }] }), at: at + 95_000 },
        );
        expect(view.game?.state).toBe("ended");
        expect(view.podium).toEqual([{ name: "Ada", score: 900 }, { name: "Bola", score: 500 }]);
        expect(view.question).toBeNull();
        expect(view.closesAt).toBeNull();
        // a read after the end, with the guests blanked, keeps the podium of the message
        view = livePresenterReducer(
            view,
            { type: "read", state: hostState(inState("ended"), { players: [{ ...ADA, name: null, score: 900 }, { ...BOLA, score: 500 }] }) },
        );
        expect(view.podium?.[0].name).toBe("Ada");
    });

    it("a reload inside a question: the read gives the question without its right option, on the database's clock, and later says that the window is over", () => {
        const view = livePresenterReducer(
            LIVE_PRESENTER_START,
            {
                type: "read",
                state: hostState(started(), { question: { ...QUESTION, opens_at: "2027-01-01T17:00:10.000Z", closes_at: "2027-01-01T17:00:30.000Z" }, answered: 3 }),
            },
        );
        expect(view.game?.state).toBe("question");
        expect(view.timed).toBe(false);
        expect(view.opensAt).toBe(Date.parse("2027-01-01T17:00:10.000Z"));
        expect(view.closesAt).toBe(Date.parse("2027-01-01T17:00:30.000Z"));
        expect(view.windowOver).toBe(false);
        expect(view.answered).toBe(3);
        const over = livePresenterReducer(view, { type: "read", state: hostState(started(), { question: { ...QUESTION, correct_index: 1 }, answered: 4 }) });
        expect(over.windowOver).toBe(true);
        expect(over.question?.correct_index).toBeUndefined();
        expect(over.answered).toBe(4);
        // a message for the same question that reaches the screen late brings its own moments
        const told = livePresenterReducer(over, { type: "step", message: stepMessage("start", started(), { question: QUESTION }), at: 1_000_000 });
        expect(told.timed).toBe(true);
        expect(told.closesAt).toBe(1_000_000 + 30_000);
        expect(told.windowOver).toBe(false);
    });

    it("a reload during the scores: the read gives the closed question and how many answered", () => {
        const view = livePresenterReducer(
            LIVE_PRESENTER_START,
            { type: "read", state: hostState(inState("scores"), { question: { ...QUESTION, correct_index: 3 }, answered: 2 }) },
        );
        expect(view.game?.state).toBe("scores");
        expect(view.question?.correct_index).toBe(3);
        expect(view.closed).toEqual({ position: 0, correct_index: 3, answered: 2 });
        expect(view.top).toEqual([{ name: "Ada", score: 0 }, { name: "Bola", score: 0 }]);
        expect(view.playersIn).toBe(2);
    });

    it("a guest who was blanked is a guest in the standings, and a player taken out is not in them", () => {
        const players = [{ ...ADA, name: null, score: 900 }, { ...BOLA, removed: true }];
        const scores = livePresenterReducer(
            LIVE_PRESENTER_START,
            { type: "read", state: hostState(inState("scores"), { players, question: { ...QUESTION, correct_index: 0 } }) },
        );
        expect(scores.playersIn).toBe(1);
        expect(scores.top).toEqual([{ name: "A guest", score: 900 }]);
        const ended = livePresenterReducer(LIVE_PRESENTER_START, { type: "read", state: hostState(inState("ended"), { players }) });
        expect(ended.podium).toEqual([{ name: "A guest", score: 900 }]);
    });

    it("a notice is set, and cleared; the start comes back on a reset", () => {
        const told = livePresenterReducer(LIVE_PRESENTER_START, { type: "notice", text: ROOM_NOT_TOLD });
        expect(told.notice).toBe(ROOM_NOT_TOLD);
        expect(livePresenterReducer(told, { type: "notice", text: null }).notice).toBeNull();
        const read = livePresenterReducer(LIVE_PRESENTER_START, { type: "read", state: hostState(inState("lobby")) });
        expect(livePresenterReducer(read, { type: "reset" })).toBe(LIVE_PRESENTER_START);
    });
});

const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
const useIt = (code: string | null = CODE) => useLivePresenter(GAME_ID, code);

// What the database answers; a test changes what it needs.
let state: LiveHostState;

beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    state = hostState(inState("lobby"));
    mocks.current = null;
    vi.mocked(supabase.channel).mockClear();
    vi.mocked(supabase.removeChannel).mockClear();
    vi.mocked(getLiveHostState).mockReset();
    vi.mocked(getLiveHostState).mockImplementation(async () => state);
    vi.mocked(takeLiveStep).mockReset();
    vi.mocked(removeLivePlayer).mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

const reads = () => vi.mocked(getLiveHostState).mock.calls.length;
const tell = async (event: string, payload: unknown) => {
    await act(async () => {
        mocks.current?.handlers[event]?.({ payload });
    });
};

describe("useLivePresenter", () => {
    it("asks nothing without the host code", () => {
        const { result } = renderHook(() => useIt(null), { wrapper });
        expect(getLiveHostState).not.toHaveBeenCalled();
        expect(supabase.channel).not.toHaveBeenCalled();
        expect(result.current.view).toBe(LIVE_PRESENTER_START);
        expect(result.current.phase).toBeNull();
    });

    it("reads the game behind the host code at once", async () => {
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        expect(getLiveHostState).toHaveBeenCalledWith(GAME_ID, CODE);
        expect(result.current.view.playersIn).toBe(2);
        expect(result.current.refusal).toBeNull();
    });

    it("reads again every few seconds while the lobby fills, and more often while a question is on; a game that is over is read once", async () => {
        const lobby = renderHook(useIt, { wrapper });
        await waitFor(() => expect(lobby.result.current.view.game?.state).toBe("lobby"));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(7000);
        });
        const inTheLobby = reads();
        expect(inTheLobby).toBeGreaterThanOrEqual(3);
        lobby.unmount();

        state = hostState(started(), { question: { ...QUESTION, opens_at: null, closes_at: null } });
        const question = renderHook(useIt, { wrapper });
        await waitFor(() => expect(question.result.current.view.game?.state).toBe("question"));
        const first = reads();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(5000);
        });
        expect(reads() - first).toBeGreaterThanOrEqual(2);
        question.unmount();

        state = hostState(inState("ended"));
        const ended = renderHook(useIt, { wrapper });
        await waitFor(() => expect(ended.result.current.view.game?.state).toBe("ended"));
        const once = reads();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(7000);
        });
        expect(reads()).toBe(once);
    });

    it("joins the game's channel once the game is open, and moves on a message of the room", async () => {
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        expect(supabase.channel).toHaveBeenCalledWith(`live-game:${GAME_ID}`, { config: { private: true } });
        await act(async () => {
            mocks.current?.callback?.("SUBSCRIBED");
        });
        await waitFor(() => expect(result.current.listening).toBe(true));
        state = hostState(started(), { question: QUESTION });
        await tell("step", stepMessage("start", started(), { question: QUESTION }));
        expect(result.current.view.game?.state).toBe("question");
        expect(result.current.view.timed).toBe(true);
        await waitFor(() => expect(result.current.phase).toBe("reading"));
        // the list comes with the read that follows the message
        await waitFor(() => expect(result.current.view.answered).toBe(0));
    });

    it("listens to nothing while the game is a draft, joins when the lobby opens, and stops when the game is over", async () => {
        state = hostState(inState("draft"));
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("draft"));
        expect(supabase.channel).not.toHaveBeenCalled();

        vi.mocked(takeLiveStep).mockImplementation(async () => {
            state = hostState(inState("lobby"));
            return { action: "open_lobby", game: inState("lobby"), delivered: true };
        });
        await act(async () => {
            await result.current.step("open_lobby");
        });
        await waitFor(() => expect(supabase.channel).toHaveBeenCalledTimes(1));

        vi.mocked(takeLiveStep).mockImplementation(async () => {
            state = hostState(inState("ended"));
            return { action: "end", game: inState("ended"), podium: [{ name: "Ada", score: 0 }], delivered: true };
        });
        await act(async () => {
            await result.current.step("end");
        });
        await waitFor(() => expect(result.current.view.game?.state).toBe("ended"));
        expect(supabase.removeChannel).toHaveBeenCalled();
        expect(result.current.view.podium).toEqual([{ name: "Ada", score: 0 }]);
    });

    it("closes the question on its own once its count is over, and asks once", async () => {
        state = hostState(started(), { question: { ...QUESTION, opens_at: null, closes_at: null } });
        vi.mocked(takeLiveStep).mockImplementation(async () => {
            state = hostState(inState("scores"), { question: { ...QUESTION, correct_index: 2 }, answered: 2 });
            return {
                action: "close_question",
                game: inState("scores"),
                closed: { position: 0, correct_index: 2, answered: 2 },
                scores: { top: [{ name: "Ada", score: 900 }], players: 2 },
                delivered: true,
            };
        });
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("question"));
        expect(result.current.view.timed).toBe(false);
        expect(takeLiveStep).not.toHaveBeenCalled();
        // the room says the question started now, with no time to read it and none to answer
        await tell(
            "step",
            stepMessage("start", inState("question", { question_seconds: 0, answer_seconds: 0, question_started_at: new Date().toISOString() }), { question: QUESTION }),
        );
        await waitFor(() => expect(takeLiveStep).toHaveBeenCalledWith(GAME_ID, CODE, "close_question"), { timeout: 5000 });
        await waitFor(() => expect(result.current.view.game?.state).toBe("scores"));
        expect(result.current.view.question?.correct_index).toBe(2);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3000);
        });
        expect(takeLiveStep).toHaveBeenCalledTimes(1);
    });

    it("does not close a question while its count still runs", async () => {
        state = hostState(started(), { question: { ...QUESTION, opens_at: null, closes_at: null } });
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("question"));
        await tell("step", stepMessage("start", started(), { question: QUESTION }));
        expect(result.current.view.timed).toBe(true);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(4000);
        });
        expect(result.current.phase).toBe("reading");
        expect(takeLiveStep).not.toHaveBeenCalled();
    });

    it("closes the question when the database says its window is over, as after a reload", async () => {
        state = hostState(started(), { question: { ...QUESTION, correct_index: 1 } });
        vi.mocked(takeLiveStep).mockImplementation(async () => {
            state = hostState(inState("scores"), { question: { ...QUESTION, correct_index: 1 }, answered: 2 });
            return { action: "close_question", game: inState("scores"), closed: { position: 0, correct_index: 1, answered: 2 }, delivered: true };
        });
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(takeLiveStep).toHaveBeenCalledWith(GAME_ID, CODE, "close_question"));
        await waitFor(() => expect(result.current.view.game?.state).toBe("scores"));
        expect(result.current.view.closed?.correct_index).toBe(1);
    });

    it("takes a step through the function, with the game, the code and the step, and moves on its answer", async () => {
        vi.mocked(takeLiveStep).mockImplementation(async () => {
            state = hostState(started(), { question: QUESTION });
            return { action: "start", game: started(), question: QUESTION, delivered: true };
        });
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        let pending: Promise<void> = Promise.resolve();
        act(() => {
            pending = result.current.step("start");
        });
        expect(result.current.busy).toBe("start");
        await act(async () => {
            await pending;
        });
        expect(takeLiveStep).toHaveBeenCalledWith(GAME_ID, CODE, "start");
        expect(result.current.view.game?.state).toBe("question");
        expect(result.current.view.timed).toBe(true);
        expect(result.current.busy).toBeNull();
        expect(result.current.view.notice).toBeNull();
    });

    it("a step the game does not allow now reads the game again, and says nothing", async () => {
        vi.mocked(takeLiveStep).mockRejectedValue(new LiveRefused("not_allowed"));
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        const before = reads();
        await act(async () => {
            await result.current.step("next");
        });
        expect(result.current.view.notice).toBeNull();
        expect(result.current.refusal).toBeNull();
        expect(reads()).toBeGreaterThan(before);
    });

    it("a refusal of the database is said as its sentence; one at the door asks for the code again", async () => {
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        vi.mocked(takeLiveStep).mockRejectedValueOnce(new LiveRefused("no_questions"));
        await act(async () => {
            await result.current.step("start");
        });
        expect(result.current.view.notice).toBe("The question bank has no question for this subject and these topics.");
        expect(result.current.refusal).toBeNull();

        vi.mocked(takeLiveStep).mockRejectedValueOnce(new LiveRefused("bad_code"));
        await act(async () => {
            await result.current.step("start");
        });
        expect(result.current.refusal?.code).toBe("bad_code");
    });

    it("a read that no longer opens the game gives its refusal to the screen", async () => {
        vi.mocked(getLiveHostState).mockRejectedValue(new LiveRefused("locked"));
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.refusal?.message).toBe("Too many wrong codes. Try again in fifteen minutes."));
        expect(result.current.view.game).toBeNull();
    });

    it("says when the players' screens were not told, and clears it on the next step that was", async () => {
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        vi.mocked(takeLiveStep).mockImplementationOnce(async () => {
            state = hostState(inState("lobby", { lobby_locked: true }));
            return { action: "lock_lobby", game: inState("lobby", { lobby_locked: true }), delivered: false };
        });
        await act(async () => {
            await result.current.step("lock_lobby");
        });
        expect(result.current.view.game?.lobby_locked).toBe(true);
        expect(result.current.view.notice).toBe(ROOM_NOT_TOLD);
        act(() => {
            result.current.dismissNotice();
        });
        expect(result.current.view.notice).toBeNull();
        vi.mocked(takeLiveStep).mockImplementationOnce(async () => {
            state = hostState(inState("lobby"));
            return { action: "unlock_lobby", game: inState("lobby"), delivered: true };
        });
        await act(async () => {
            await result.current.step("unlock_lobby");
        });
        expect(result.current.view.notice).toBeNull();
    });

    it("a step that does not go through is said, and the screen stays where it was", async () => {
        vi.mocked(takeLiveStep).mockRejectedValueOnce(new Error("The live service could not be reached. Try again in a moment."));
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        await act(async () => {
            await result.current.step("start");
        });
        expect(result.current.view.game?.state).toBe("lobby");
        expect(result.current.view.notice).toBe("The live service could not be reached. Try again in a moment.");
        expect(result.current.busy).toBeNull();
    });

    it("a read that began before the answer of a step cannot undo the step", async () => {
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        let release: (value: LiveHostState) => void = () => undefined;
        vi.mocked(getLiveHostState).mockImplementationOnce(() => new Promise<LiveHostState>((resolve) => {
            release = resolve;
        }));
        let reading: Promise<void> = Promise.resolve();
        act(() => {
            reading = result.current.reread();
        });
        vi.mocked(takeLiveStep).mockImplementation(async () => {
            state = hostState(started(), { question: QUESTION });
            return { action: "start", game: started(), question: QUESTION, delivered: true };
        });
        await act(async () => {
            await result.current.step("start");
        });
        await act(async () => {
            release(hostState(inState("lobby")));
            await reading;
        });
        expect(result.current.view.game?.state).toBe("question");
    });

    it("takes a player out through the function, with the game, the code and the player", async () => {
        vi.mocked(removeLivePlayer).mockResolvedValue({ players: 1 });
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        await act(async () => {
            await result.current.removePlayer("p1");
        });
        expect(removeLivePlayer).toHaveBeenCalledWith(GAME_ID, CODE, "p1");
        expect(result.current.busy).toBeNull();
        expect(result.current.view.notice).toBeNull();
    });

    it("a channel that ends in an error is removed and joined again", async () => {
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        await act(async () => {
            mocks.current?.callback?.("CHANNEL_ERROR");
        });
        expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
        expect(result.current.listening).toBe(false);
        // the second try waits four seconds
        await act(async () => {
            await vi.advanceTimersByTimeAsync(4500);
        });
        expect(supabase.channel).toHaveBeenCalledTimes(2);
    });

    it("ignores a message that is not a step of the game", async () => {
        const { result } = renderHook(useIt, { wrapper });
        await waitFor(() => expect(result.current.view.game?.state).toBe("lobby"));
        await tell("step", { hello: "room" });
        expect(result.current.view.game?.state).toBe("lobby");
    });
});
