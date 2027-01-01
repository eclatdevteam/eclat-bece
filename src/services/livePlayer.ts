// Éclat Live on the player's side: finding a game by its code, joining it, and the reads and the one
// write of a player in it. Everything runs with the player's own sign-in, or with the secret a guest
// keeps; the database decides who is in the game and what they may see. Nothing here says which
// option is right: the answer says it, and only while the question is on.
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { LiveGameState } from "./live";

/** A game as a player sees it: its state and its pace, never the host code. */
export interface LivePublicGame {
    id: string;
    title: string;
    state: LiveGameState;
    class_year: "year_6" | "year_9";
    /** null: a mixed set, from every subject of the cohort */
    subject: string | null;
    topics: string[];
    question_count: number;
    question_seconds: number;
    answer_seconds: number;
    guests_allowed: boolean;
    current_index: number;
    /** when the question that is on was started, by the database's clock */
    question_started_at: string | null;
    lobby_locked: boolean;
    join_code: string | null;
}

/** A question as the room sees it: its text, its passage and image if it has them, and its four options in the shuffled order. */
export interface LiveRoomQuestion {
    text: string;
    image_url: string | null;
    passage: { title: string; text: string } | null;
    options: { index: number; text: string; image_url: string | null }[];
    /** only once the question is closed */
    correct_index?: number;
}

/** Who asks. A signed-in student needs nothing: the database knows them. A guest gives the id and the secret. */
export interface LivePlayerIdentity {
    playerId: string | null;
    guestSecret: string | null;
}

export interface LiveStanding {
    name: string;
    score: number;
}

export interface LiveRoomScores {
    top: LiveStanding[];
    players: number;
}

export interface LiveClosedQuestion {
    position: number;
    correct_index: number;
    answered: number;
}

/** What the room hears when the host takes a step: the same message for every player. */
export interface LiveStepMessage {
    action: string;
    game: LivePublicGame;
    question?: LiveRoomQuestion;
    closed?: LiveClosedQuestion | null;
    scores?: LiveRoomScores | null;
    podium?: LiveStanding[] | null;
}

/** The scores as the database gives them to one player: the best five, how many play, and their own score and place. */
export interface LiveYourScores {
    players: number;
    top: LiveStanding[];
    you: { player_id: string; score: number; place: number; name: string };
}

export interface LiveAnswerResult {
    correct: boolean;
    points: number;
    score: number;
}

/** A refusal of the database, by its code, with a sentence for the player. */
export class LivePlayerRefused extends Error {
    code: string;

    constructor(code: string) {
        super(PLAYER_REFUSALS[code] ?? "That did not work. Try again.");
        this.name = "LivePlayerRefused";
        this.code = code;
    }
}

const PLAYER_REFUSALS: Record<string, string> = {
    not_found: "No game has this code.",
    too_many_tries: "Too many wrong codes. Try again in ten minutes.",
    started: "That game has already started.",
    locked: "The host has closed the lobby. Ask to be let in.",
    students_only: "Only a student account can play.",
    full: "That game is full.",
    guests_off: "Sign in to join this game: it takes players with an account only.",
    nickname_invalid: "A nickname is 4 to 16 characters: letters and digits, with single spaces between words.",
    nickname_unavailable: "That name is not available. Try another.",
    nickname_taken: "That name is taken in this game. Try another.",
    secret_invalid: "That did not work. Try again.",
    removed: "The host took you out of this game.",
    not_a_player: "You are not in this game.",
    not_now: "The scores are not shown yet.",
    closed: "That question is closed.",
    too_early: "Wait: the question is still being read out.",
    too_late: "Too late: the time to answer is over.",
    answered: "You have answered this question.",
    bad_choice: "Choose one of the four shapes.",
};

type PlayerFunction =
    | "live_lookup_by_code"
    | "live_join_game"
    | "live_game_public_state"
    | "live_open_question"
    | "live_scores"
    | "live_submit_answer";
type FunctionArgs = Database["public"]["Functions"];
type Answer = Record<string, unknown>;

const asAnswer = (value: unknown): Answer =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Answer) : {};

// One call for the six functions a player uses. Each is typed by its own arguments.
async function callDatabase<T>(name: PlayerFunction, args: Record<string, unknown>): Promise<T> {
    let outcome: { data: unknown; error: unknown };
    switch (name) {
        case "live_lookup_by_code":
            outcome = await supabase.rpc("live_lookup_by_code", args as FunctionArgs["live_lookup_by_code"]["Args"]);
            break;
        case "live_join_game":
            outcome = await supabase.rpc("live_join_game", args as FunctionArgs["live_join_game"]["Args"]);
            break;
        case "live_game_public_state":
            outcome = await supabase.rpc("live_game_public_state", args as FunctionArgs["live_game_public_state"]["Args"]);
            break;
        case "live_open_question":
            outcome = await supabase.rpc("live_open_question", args as FunctionArgs["live_open_question"]["Args"]);
            break;
        case "live_scores":
            outcome = await supabase.rpc("live_scores", args as FunctionArgs["live_scores"]["Args"]);
            break;
        default:
            outcome = await supabase.rpc("live_submit_answer", args as FunctionArgs["live_submit_answer"]["Args"]);
    }
    if (outcome.error) throw outcome.error;
    const answer = asAnswer(outcome.data);
    if (answer.ok !== true) {
        throw new LivePlayerRefused(typeof answer.error === "string" ? answer.error : "unknown");
    }
    return answer as T;
}

/** The arguments a read takes for a player: the game, and for a guest their id and secret. */
const whoArgs = (gameId: string, who: LivePlayerIdentity) => ({
    p_game_id: gameId,
    p_player_id: who.playerId ?? undefined,
    p_guest_secret: who.guestSecret ?? undefined,
});

/** A game by its code, for the join page. A wrong code is counted for the caller. */
export async function lookupLiveGame(joinCode: string): Promise<LivePublicGame> {
    const answer = await callDatabase<{ ok: true; game: LivePublicGame }>("live_lookup_by_code", { p_join_code: joinCode });
    return answer.game;
}

/**
 * Joins a game. A signed-in student joins as themselves; a visitor joins as a guest when the game
 * allows it, under a nickname and with a secret. A player who is in the game already gets their own
 * row back, whatever the state of the game: a phone that reloads loses nothing.
 */
export async function joinLiveGame(input: {
    joinCode: string;
    nickname?: string;
    guestSecret?: string;
}): Promise<{ playerId: string; game: LivePublicGame }> {
    const answer = await callDatabase<{ ok: true; player_id: string; game: LivePublicGame }>("live_join_game", {
        p_join_code: input.joinCode,
        p_nickname: input.nickname,
        p_guest_secret: input.guestSecret,
    });
    return { playerId: answer.player_id, game: answer.game };
}

/** Where a game is, for a player in it: the phone that reconnects asks here. */
export async function readLiveGame(
    gameId: string,
    who: LivePlayerIdentity,
): Promise<{ game: LivePublicGame; score: number }> {
    const answer = await callDatabase<{ ok: true; game: LivePublicGame; you: { score: number } }>(
        "live_game_public_state",
        whoArgs(gameId, who),
    );
    return { game: answer.game, score: answer.you?.score ?? 0 };
}

/** The question that is on, with the moments it opens and closes for answers, by the database's clock. Null when none is on. */
export async function readLiveQuestion(
    gameId: string,
    who: LivePlayerIdentity,
): Promise<{ question: LiveRoomQuestion | null; opensAt: number | null; closesAt: number | null }> {
    const answer = await callDatabase<{
        ok: true;
        question: LiveRoomQuestion | null;
        opens_at: string | null;
        closes_at: string | null;
    }>("live_open_question", whoArgs(gameId, who));
    return {
        question: answer.question ?? null,
        opensAt: answer.opens_at ? Date.parse(answer.opens_at) : null,
        closesAt: answer.closes_at ? Date.parse(answer.closes_at) : null,
    };
}

/** The scores, on the scores step and after the game: the best five, how many play, and the player's own score and place. */
export async function readLiveScores(gameId: string, who: LivePlayerIdentity): Promise<LiveYourScores> {
    const answer = await callDatabase<Omit<LiveYourScores, "players"> & { ok: true; players: number | null }>(
        "live_scores",
        whoArgs(gameId, who),
    );
    return { players: answer.players ?? 0, top: answer.top ?? [], you: answer.you };
}

/** Sends a choice. The database compares it with the bank and says right or wrong with the points won. */
export async function submitLiveAnswer(
    gameId: string,
    who: LivePlayerIdentity,
    choiceIndex: number,
): Promise<LiveAnswerResult> {
    const answer = await callDatabase<{ ok: true } & LiveAnswerResult>("live_submit_answer", {
        p_game_id: gameId,
        p_choice_index: choiceIndex,
        p_player_id: who.playerId ?? undefined,
        p_guest_secret: who.guestSecret ?? undefined,
    });
    return { correct: answer.correct === true, points: answer.points ?? 0, score: answer.score ?? 0 };
}

/** Whether a message of the room is one the phone can act on: an object with a game that has an id and a state. */
export function asStepMessage(payload: unknown): LiveStepMessage | null {
    const message = asAnswer(payload);
    const game = message.game as Partial<LivePublicGame> | undefined;
    if (typeof message.action !== "string" || !game || typeof game.id !== "string" || typeof game.state !== "string") return null;
    return message as unknown as LiveStepMessage;
}
