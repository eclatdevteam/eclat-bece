// Éclat Live on the admin side: the list, the making of a game, and the door of a game.
//
// Everything here runs with the admin's own sign-in. The database decides who may (the flag
// canManageLive) and whether a host code is right. A step of a game goes through the Edge
// Function live-game, which asks the database the same and then acts with the service role.
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { fetchQuestionCount } from "@/lib/cohortTables";

export type LiveGameState = "draft" | "lobby" | "question" | "scores" | "ended";

/** A game as an admin may read it. The hash of the host code is not among these columns. */
export interface LiveGame {
    id: string;
    title: string;
    class_year: "year_6" | "year_9";
    /** null: a mixed set, from every subject of the cohort */
    subject: string | null;
    topics: string[];
    question_count: number;
    question_seconds: number;
    answer_seconds: number;
    guests_allowed: boolean;
    state: LiveGameState;
    current_index: number;
    question_started_at: string | null;
    lobby_locked: boolean;
    join_code: string | null;
    created_at: string;
    ended_at: string | null;
}

// Named one by one, never with a star: the browser may not read every column of the table.
export const LIVE_GAME_COLUMNS =
    "id, title, class_year, subject, topics, question_count, question_seconds, answer_seconds, " +
    "guests_allowed, state, current_index, question_started_at, lobby_locked, join_code, created_at, ended_at";

export type LiveStep =
    | "open_lobby" | "lock_lobby" | "unlock_lobby" | "start" | "close_question" | "next" | "end";

export interface LivePlayer {
    id: string;
    /** a guest's nickname, or a student's shortened name; null once a guest is blanked */
    name: string | null;
    guest: boolean;
    score: number;
    removed: boolean;
}

export interface LiveQuestion {
    text: string;
    image_url: string | null;
    passage: { title: string; text: string } | null;
    options: { index: number; text: string; image_url: string | null }[];
    /** only once the window of the question is over */
    correct_index?: number;
    opens_at?: string;
    closes_at?: string;
}

/** What the host reads of a game, behind the host code. */
export interface LiveHostState {
    game: LiveGame;
    players: LivePlayer[];
    question: LiveQuestion | null;
    answered: number;
}

/** What the Edge Function answers after a step: the same message the room received. */
export interface LiveStepResult {
    action: LiveStep;
    game: LiveGame;
    question?: LiveQuestion;
    closed?: { position: number; correct_index: number; answered: number } | null;
    scores?: { top: { name: string; score: number }[]; players: number } | null;
    podium?: { name: string; score: number }[] | null;
    delivered: boolean;
}

/** A refusal of the database or of the function, by its code, with a sentence for the admin. */
export class LiveRefused extends Error {
    code: string;
    /** the field of the form the refusal is about, when it says so */
    field?: string;

    constructor(code: string, field?: string) {
        super(field ? `Check the ${FIELD_NAMES[field] ?? "form"}.` : (REFUSALS[code] ?? "That did not work. Try again."));
        this.name = "LiveRefused";
        this.code = code;
        this.field = field;
    }
}

const REFUSALS: Record<string, string> = {
    forbidden: "Your account cannot run live quizzes.",
    bad_code: "That host code is not right.",
    locked: "Too many wrong codes. Try again in fifteen minutes.",
    not_found: "That game does not exist any more.",
    not_allowed: "That cannot be done at this point of the game.",
    no_questions: "The question bank has no question for this subject and these topics.",
    try_again: "That did not work. Try again.",
};

const FIELD_NAMES: Record<string, string> = {
    title: "title",
    class_year: "class",
    question_count: "number of questions",
    question_seconds: "seconds to read a question",
    answer_seconds: "seconds to answer",
    guests_allowed: "choice about guests",
    host_code: "host code",
    topics: "topics",
};

type Answer = Record<string, unknown>;

const asAnswer = (value: unknown): Answer =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Answer) : {};

function refuseIfRefused(answer: Answer): void {
    if (answer.ok === true) return;
    throw new LiveRefused(
        typeof answer.error === "string" ? answer.error : "unknown",
        typeof answer.field === "string" ? answer.field : undefined,
    );
}

type LiveFunction = "live_create_game" | "live_host_check" | "live_host_state" | "live_reset_host_code";
type FunctionArgs = Database["public"]["Functions"];

// One call for the four functions the pages use directly. Each is typed by its own arguments.
async function callDatabase<T>(name: LiveFunction, args: Record<string, unknown>): Promise<T> {
    let outcome: { data: unknown; error: unknown };
    switch (name) {
        case "live_create_game":
            outcome = await supabase.rpc("live_create_game", args as FunctionArgs["live_create_game"]["Args"]);
            break;
        case "live_host_check":
            outcome = await supabase.rpc("live_host_check", args as FunctionArgs["live_host_check"]["Args"]);
            break;
        case "live_host_state":
            outcome = await supabase.rpc("live_host_state", args as FunctionArgs["live_host_state"]["Args"]);
            break;
        default:
            outcome = await supabase.rpc("live_reset_host_code", args as FunctionArgs["live_reset_host_code"]["Args"]);
    }
    if (outcome.error) throw outcome.error;
    refuseIfRefused(asAnswer(outcome.data));
    return outcome.data as T;
}

export interface NewLiveGame {
    title: string;
    classYear: "year_6" | "year_9";
    subject: string | null;
    topics: string[];
    questionCount: number;
    questionSeconds: number;
    answerSeconds: number;
    guestsAllowed: boolean;
    hostCode: string;
}

/** Makes a game. The database gives it its join code. */
export async function createLiveGame(input: NewLiveGame): Promise<{ gameId: string; joinCode: string }> {
    const answer = await callDatabase<{ game_id: string; join_code: string }>("live_create_game", {
        p_title: input.title.trim(),
        p_class_year: input.classYear,
        p_question_count: input.questionCount,
        p_host_code: input.hostCode,
        p_subject: input.subject,
        p_topics: input.topics,
        p_question_seconds: input.questionSeconds,
        p_answer_seconds: input.answerSeconds,
        p_guests_allowed: input.guestsAllowed,
    });
    return { gameId: answer.game_id, joinCode: answer.join_code };
}

/** Asks the database whether this admin and this host code open the game. A wrong code is counted there. */
export async function checkLiveHostCode(gameId: string, hostCode: string): Promise<void> {
    await callDatabase("live_host_check", { p_game_id: gameId, p_host_code: hostCode });
}

export async function getLiveHostState(gameId: string, hostCode: string): Promise<LiveHostState> {
    return callDatabase("live_host_state", { p_game_id: gameId, p_host_code: hostCode });
}

/** For a super admin: sets the host code of a game anew. The database writes the audit entry. */
export async function resetLiveHostCode(gameId: string, newCode: string): Promise<void> {
    await callDatabase("live_reset_host_code", { p_game_id: gameId, p_new_code: newCode });
}

/** Every game, newest first, with how many players are in each. */
export async function fetchLiveGames(): Promise<{ games: LiveGame[]; playersByGame: Record<string, number> }> {
    const [games, players] = await Promise.all([
        supabase.from("live_games").select(LIVE_GAME_COLUMNS).order("created_at", { ascending: false }),
        // One row per player: the names are not read here, only who is still in.
        supabase.from("live_players").select("game_id, removed"),
    ]);
    if (games.error) throw games.error;
    if (players.error) throw players.error;
    const playersByGame: Record<string, number> = {};
    for (const player of players.data ?? []) {
        if (!player.removed) playersByGame[player.game_id] = (playersByGame[player.game_id] ?? 0) + 1;
    }
    return { games: (games.data ?? []) as unknown as LiveGame[], playersByGame };
}

/** Removes a game and all that belongs to it. The database cascades. */
export async function deleteLiveGame(gameId: string): Promise<void> {
    const { error } = await supabase.from("live_games").delete().eq("id", gameId);
    if (error) throw error;
}

/** Takes a step of the game. The room is told by the function. */
export async function takeLiveStep(gameId: string, hostCode: string, step: LiveStep): Promise<LiveStepResult> {
    return callLiveFunction<LiveStepResult>({ action: "host", game_id: gameId, host_code: hostCode, step });
}

/** Removes a player. A guest is blanked at once; the room hears which player. */
export async function removeLivePlayer(gameId: string, hostCode: string, playerId: string): Promise<{ players: number }> {
    return callLiveFunction<{ players: number }>({ action: "remove_player", game_id: gameId, host_code: hostCode, player_id: playerId });
}

/** How many questions the scope of a new game holds, and what each topic chosen holds. */
export interface LiveScopeCount {
    /** What the scope holds, at most the number the game asks. */
    total: number;
    /** Each topic chosen with what it holds (at most the number asked). Filled only when the whole is short. */
    byTopic: { topic: string; count: number }[];
}

/**
 * Whether the questions chosen for a game are as many as the game asks, for the setup page.
 * The number comes from the count action of quiz-utilities, capped at the number asked: it
 * equals that number when there are enough, and is the exact number when there are not. Only
 * then is each topic asked for on its own, so that the page can name the small ones. No topic
 * chosen means the whole subject. Rejects when the function cannot be reached.
 */
export async function fetchLiveScopeCount(input: {
    classYear: "year_6" | "year_9";
    subject: string;
    topics: string[];
    wanted: number;
}): Promise<LiveScopeCount> {
    const holds = (topics: string[]) =>
        fetchQuestionCount({ classYear: input.classYear, subject: input.subject, topics, limit: input.wanted });
    const total = await holds(input.topics);
    if (total >= input.wanted) return { total, byTopic: [] };
    const byTopic = await Promise.all(input.topics.map(async (topic) => ({ topic, count: await holds([topic]) })));
    return { total, byTopic: byTopic.sort((a, b) => a.count - b.count) };
}

// The request names the game, the host code and the step. Who asks is read from the sign-in,
// in the function: nothing here says who the admin is.
async function callLiveFunction<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await supabase.functions.invoke("live-game", { body });
    if (error) {
        if (error instanceof FunctionsHttpError) {
            let answer: Answer | null = null;
            try {
                answer = asAnswer(await error.context.json());
            } catch {
                // not a JSON answer: a fault on the way, below
            }
            if (answer?.ok === false && typeof answer.error === "string") throw new LiveRefused(answer.error);
            if (typeof answer?.error === "string") throw new Error(answer.error);
        }
        throw new Error("The live service could not be reached. Try again in a moment.");
    }
    return asAnswer(data) as T;
}
