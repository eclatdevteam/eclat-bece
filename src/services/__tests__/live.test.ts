import { describe, it, expect, vi, beforeEach } from "vitest";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
    LIVE_GAME_COLUMNS,
    LiveRefused,
    checkLiveHostCode,
    createLiveGame,
    deleteLiveGame,
    fetchLiveGames,
    fetchLiveScopeCount,
    removeLivePlayer,
    takeLiveStep,
} from "../live";

// The pages speak to the database and to one Edge Function; both are stood in for here.
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } },
}));

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);
const invoke = vi.mocked(supabase.functions.invoke as unknown as (...args: unknown[]) => Promise<unknown>);

// A chain of the client that answers whatever it is told, however the query is built.
function chain(outcome: unknown) {
    const query: Record<string, unknown> = {};
    for (const method of ["select", "order", "eq", "delete"]) {
        query[method] = vi.fn(() => query);
    }
    query.then = (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
        Promise.resolve(outcome).then(resolve, reject);
    return query;
}

const GAME = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const httpError = (status: number, body: string) =>
    new FunctionsHttpError(new Response(body, { status }));

beforeEach(() => {
    rpc.mockReset();
    invoke.mockReset();
    vi.mocked(supabase.from).mockReset();
});

describe("createLiveGame", () => {
    const input = {
        title: "  Friday quiz  ",
        classYear: "year_9" as const,
        subject: null,
        topics: ["Algebra"],
        questionCount: 10,
        questionSeconds: 8,
        answerSeconds: 15,
        guestsAllowed: true,
        hostCode: "54321",
    };

    it("sends the nine named arguments and gives the id and the join code back", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, game_id: GAME, join_code: "13579" }, error: null });
        await expect(createLiveGame(input)).resolves.toEqual({ gameId: GAME, joinCode: "13579" });
        expect(rpc).toHaveBeenCalledWith("live_create_game", {
            p_title: "Friday quiz",
            p_class_year: "year_9",
            p_question_count: 10,
            p_host_code: "54321",
            p_subject: null,
            p_topics: ["Algebra"],
            p_question_seconds: 8,
            p_answer_seconds: 15,
            p_guests_allowed: true,
        });
    });

    it("names nothing that says who the admin is", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true, game_id: GAME, join_code: "13579" }, error: null });
        await createLiveGame(input);
        expect(JSON.stringify(rpc.mock.calls[0])).not.toMatch(/admin|user_id|created_by/);
    });

    it("gives a refusal about a field back with the field, and a sentence for it", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: false, error: "bad_input", field: "host_code" }, error: null });
        const refusal = await createLiveGame(input).catch((e: unknown) => e);
        expect(refusal).toBeInstanceOf(LiveRefused);
        expect((refusal as LiveRefused).code).toBe("bad_input");
        expect((refusal as LiveRefused).field).toBe("host_code");
        expect((refusal as LiveRefused).message).toBe("Check the host code.");
    });

    it.each([
        ["no_questions", "The question bank has no question for this subject and these topics."],
        ["forbidden", "Your account cannot run live quizzes."],
        ["try_again", "That did not work. Try again."],
    ])("gives the sentence of the code %s", async (code, sentence) => {
        rpc.mockResolvedValueOnce({ data: { ok: false, error: code }, error: null });
        await expect(createLiveGame(input)).rejects.toThrow(sentence);
    });

    it("gives the fault of the database on, as it is", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: new Error("connection refused") });
        await expect(createLiveGame(input)).rejects.toThrow("connection refused");
    });
});

describe("checkLiveHostCode", () => {
    it("asks the database with the game and the code, nothing else", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: true }, error: null });
        await expect(checkLiveHostCode(GAME, "54321")).resolves.toBeUndefined();
        expect(rpc).toHaveBeenCalledWith("live_host_check", { p_game_id: GAME, p_host_code: "54321" });
    });

    it("gives a locked door back as a refusal", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: false, error: "locked" }, error: null });
        await expect(checkLiveHostCode(GAME, "00000")).rejects.toThrow("Too many wrong codes. Try again in fifteen minutes.");
    });
});

describe("fetchLiveGames", () => {
    it("reads the columns an admin may read, by name, never the hash of the host code", async () => {
        vi.mocked(supabase.from).mockReturnValue(chain({ data: [], error: null }) as never);
        await fetchLiveGames();
        const select = (vi.mocked(supabase.from).mock.results[0].value as { select: ReturnType<typeof vi.fn> }).select;
        const columns = select.mock.calls[0][0] as string;
        expect(columns).toBe(LIVE_GAME_COLUMNS);
        expect(columns).toContain("join_code");
        expect(columns).not.toMatch(/host_code_hash|\*/);
    });

    it("counts the players who are in the game, and not those removed", async () => {
        vi.mocked(supabase.from)
            .mockReturnValueOnce(chain({ data: [{ id: GAME }], error: null }) as never)
            .mockReturnValueOnce(
                chain({
                    data: [
                        { game_id: GAME, removed: false },
                        { game_id: GAME, removed: false },
                        { game_id: GAME, removed: true },
                    ],
                    error: null,
                }) as never,
            );
        const { games, playersByGame } = await fetchLiveGames();
        expect(games).toHaveLength(1);
        expect(playersByGame).toEqual({ [GAME]: 2 });
        expect(vi.mocked(supabase.from).mock.calls.map((c) => c[0])).toEqual(["live_games", "live_players"]);
    });

    it("gives an error of a read on", async () => {
        vi.mocked(supabase.from).mockReturnValue(chain({ data: null, error: new Error("permission denied") }) as never);
        await expect(fetchLiveGames()).rejects.toThrow("permission denied");
    });
});

describe("deleteLiveGame", () => {
    it("deletes by the id of the game", async () => {
        const query = chain({ data: null, error: null });
        vi.mocked(supabase.from).mockReturnValue(query as never);
        await deleteLiveGame(GAME);
        expect(query.delete).toHaveBeenCalledWith();
        expect(query.eq).toHaveBeenCalledWith("id", GAME);
    });
});

describe("the Edge Function live-game", () => {
    it("takes a step: the game, the host code and the step, and nothing about who asks", async () => {
        const result = { ok: true, delivered: true, action: "start", game: { id: GAME, state: "question" } };
        invoke.mockResolvedValueOnce({ data: result, error: null });
        await expect(takeLiveStep(GAME, "54321", "start")).resolves.toEqual(result);
        expect(invoke).toHaveBeenCalledWith("live-game", {
            body: { action: "host", game_id: GAME, host_code: "54321", step: "start" },
        });
        expect(JSON.stringify(invoke.mock.calls[0])).not.toMatch(/admin|user_id/);
    });

    it("removes a player", async () => {
        invoke.mockResolvedValueOnce({ data: { ok: true, players: 6, delivered: true }, error: null });
        await expect(removeLivePlayer(GAME, "54321", "player-1")).resolves.toEqual({ ok: true, players: 6, delivered: true });
        expect(invoke).toHaveBeenCalledWith("live-game", {
            body: { action: "remove_player", game_id: GAME, host_code: "54321", player_id: "player-1" },
        });
    });

    it("gives a refusal of the function back by its code and sentence", async () => {
        invoke.mockResolvedValueOnce({
            data: null,
            error: httpError(409, JSON.stringify({ ok: false, error: "not_allowed", state: "ended" })),
        });
        const refusal = await takeLiveStep(GAME, "54321", "next").catch((e: unknown) => e);
        expect(refusal).toBeInstanceOf(LiveRefused);
        expect((refusal as LiveRefused).code).toBe("not_allowed");
        expect((refusal as LiveRefused).message).toBe("That cannot be done at this point of the game.");
    });

    it("gives a locked door back after five wrong codes", async () => {
        invoke.mockResolvedValueOnce({
            data: null,
            error: httpError(429, JSON.stringify({ ok: false, error: "locked" })),
        });
        await expect(takeLiveStep(GAME, "00000", "start")).rejects.toThrow("Too many wrong codes. Try again in fifteen minutes.");
    });

    it("gives the function's sentence when it refuses without a code", async () => {
        invoke.mockResolvedValueOnce({
            data: null,
            error: httpError(400, JSON.stringify({ error: "Invalid request data", details: {} })),
        });
        await expect(takeLiveStep(GAME, "54321", "start")).rejects.toThrow("Invalid request data");
    });

    it.each([
        ["a function that is not there", httpError(404, "Function not found")],
        ["a gateway in front of it", httpError(502, "bad gateway")],
        ["no line at all", "offline"],
    ])("says that the live service could not be reached: %s", async (_what, error) => {
        invoke.mockResolvedValueOnce({ data: null, error });
        await expect(takeLiveStep(GAME, "54321", "start")).rejects.toThrow(
            "The live service could not be reached. Try again in a moment.",
        );
    });
});

// Whether the questions chosen hold as many as the game asks. The count action of quiz-utilities
// is stood in for: it answers a number capped by the limit it is given.
describe("fetchLiveScopeCount", () => {
    const input = { classYear: "year_6" as const, subject: "Mathematics", topics: ["Algebra", "Fractions"], wanted: 10 };

    it("asks once, for the topics chosen together, with the number the game asks as the limit, and no more when there are enough", async () => {
        invoke.mockResolvedValueOnce({ data: { count: 10 }, error: null });
        await expect(fetchLiveScopeCount(input)).resolves.toEqual({ total: 10, byTopic: [] });
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(invoke).toHaveBeenCalledWith("quiz-utilities", {
            body: {
                classYear: "year_6",
                action: "get-question-count",
                subject: "Mathematics",
                topics: ["Algebra", "Fractions"],
                limit: 10,
            },
        });
    });

    it("when they are short, asks for each topic on its own, and gives the small ones first", async () => {
        invoke.mockImplementation(async (_name: unknown, options: { body: { topics: string[] } }) => ({
            data: { count: options.body.topics.length === 2 ? 4 : options.body.topics[0] === "Algebra" ? 1 : 3 },
            error: null,
        }));
        await expect(fetchLiveScopeCount(input)).resolves.toEqual({
            total: 4,
            byTopic: [
                { topic: "Algebra", count: 1 },
                { topic: "Fractions", count: 3 },
            ],
        });
        expect(invoke).toHaveBeenCalledTimes(3);
    });

    it("with no topic chosen, asks for the whole subject", async () => {
        invoke.mockResolvedValueOnce({ data: { count: 25 }, error: null });
        await expect(fetchLiveScopeCount({ ...input, topics: [], wanted: 30 })).resolves.toEqual({ total: 25, byTopic: [] });
        expect(invoke).toHaveBeenCalledWith("quiz-utilities", { body: expect.objectContaining({ topics: [], limit: 30 }) });
    });

    it("rejects when the function cannot be reached", async () => {
        invoke.mockResolvedValueOnce({ data: null, error: new Error("offline") });
        await expect(fetchLiveScopeCount(input)).rejects.toThrow();
        expect(invoke).toHaveBeenCalledTimes(1);
    });
});
