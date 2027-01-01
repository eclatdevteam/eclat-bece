// Follows a live game for one player: reads where the game is, listens on the game's channel, keeps
// the clock of each question, and takes the player's answer.
//
// The channel is private and listen-only: the database's rule lets a player listen to a game that is
// open, and nobody but the service role may send on it. So each message is the database's own word
// on where the game is, and a phone that misses one asks the database again.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
    LivePlayerRefused,
    asStepMessage,
    readLiveGame,
    readLiveQuestion,
    readLiveScores,
    submitLiveAnswer,
    type LiveClosedQuestion,
    type LivePlayerIdentity,
    type LivePublicGame,
    type LiveRoomQuestion,
    type LiveStanding,
    type LiveStepMessage,
} from "@/services/livePlayer";
import { timesFromArrival } from "@/lib/liveClock";
import { useNow } from "@/hooks/useNow";

/** How often a phone that waits asks the database where the game is, in case a message never came. */
const SAFETY_EVERY_MS = 20000;

export type LivePhase = "joining" | "lobby" | "question" | "scores" | "ended" | "removed" | "refused";

export interface LiveGameView {
    phase: LivePhase;
    /** the sentence of a refusal, or why the player is out */
    message: string | null;
    game: LivePublicGame | null;
    question: LiveRoomQuestion | null;
    /** on this phone's clock */
    opensAt: number | null;
    closesAt: number | null;
    /** the choice of this phone for the question on, with what the database said of it */
    choice: { index: number; correct?: boolean; points?: number } | null;
    /** said while the question is on: saved, too late, answered already */
    note: string | null;
    /** whether the question on arrived as a message: a phone that read it after a reload saw none */
    live: boolean;
    closed: LiveClosedQuestion | null;
    top: LiveStanding[] | null;
    players: number | null;
    /** the player's own score and place; the place is unknown between an answer and the next read of the scores */
    you: { score: number; place?: number; name: string } | null;
    podium: LiveStanding[] | null;
}

/** The view before anything is known. */
export const LIVE_GAME_START: LiveGameView = {
    phase: "joining",
    message: null,
    game: null,
    question: null,
    opensAt: null,
    closesAt: null,
    choice: null,
    note: null,
    live: false,
    closed: null,
    top: null,
    players: null,
    you: null,
    podium: null,
};

type Action =
    | { type: "joining" }
    | { type: "state"; game: LivePublicGame; question: LiveRoomQuestion | null; opensAt: number | null; closesAt: number | null; you?: LiveGameView["you"]; top?: LiveStanding[]; players?: number; podium?: LiveStanding[] }
    | { type: "step"; message: LiveStepMessage; at: number }
    | { type: "answer"; index: number }
    | { type: "answered"; index: number; result?: { correct: boolean; points: number; score: number }; note: string; kept: boolean }
    | { type: "scores"; you: NonNullable<LiveGameView["you"]>; top: LiveStanding[]; players: number }
    | { type: "removed" }
    | { type: "refused"; message: string };

export const REMOVED_SENTENCE = "The host took you out of this game.";

function firstThree(top: LiveStanding[] | null): LiveStanding[] | null {
    return top ? top.slice(0, 3) : null;
}

// A reducer on its own, exported so that a test can play a game through it without a browser channel.
export function liveGameReducer(view: LiveGameView, action: Action): LiveGameView {
    switch (action.type) {
        case "joining":
            return { ...LIVE_GAME_START, you: view.you };
        case "refused":
            return { ...LIVE_GAME_START, phase: "refused", message: action.message };
        case "removed":
            return { ...view, phase: "removed", message: REMOVED_SENTENCE, note: null };
        case "state": {
            const { game } = action;
            const base = {
                ...view,
                game,
                message: null,
                you: action.you ?? view.you,
                top: action.top ?? view.top,
                players: action.players ?? view.players,
            };
            if (game.state === "lobby") {
                return { ...base, phase: "lobby", question: null, opensAt: null, closesAt: null, choice: null, note: null, closed: null };
            }
            if (game.state === "question") {
                // the same question as before keeps what this phone did; another question starts clean
                const same = view.game?.state === "question" && view.game.current_index === game.current_index;
                return {
                    ...base,
                    phase: "question",
                    question: action.question ?? view.question,
                    opensAt: action.opensAt ?? view.opensAt,
                    closesAt: action.closesAt ?? view.closesAt,
                    choice: same ? view.choice : null,
                    note: same ? view.note : null,
                    live: same ? view.live : false,
                    closed: null,
                };
            }
            if (game.state === "scores") {
                // the read gives the question with the right option once the question is closed
                return { ...base, phase: "scores", question: action.question ?? view.question, podium: null };
            }
            return { ...base, phase: "ended", podium: action.podium ?? view.podium ?? firstThree(view.top) };
        }
        case "step": {
            const message = action.message;
            const game = message.game;
            if (game.state === "lobby") {
                return liveGameReducer(view, { type: "state", game, question: null, opensAt: null, closesAt: null });
            }
            if (game.state === "question") {
                const { opensAt, closesAt } = timesFromArrival(action.at, game);
                return {
                    ...view,
                    phase: "question",
                    game,
                    message: null,
                    question: message.question ?? null,
                    opensAt,
                    closesAt,
                    choice: null,
                    note: null,
                    live: true,
                    closed: null,
                };
            }
            if (game.state === "scores") {
                const closed = message.closed ?? null;
                const question = view.question && closed ? { ...view.question, correct_index: closed.correct_index } : view.question;
                const choice = view.choice && closed ? { ...view.choice, correct: view.choice.index === closed.correct_index } : view.choice;
                return {
                    ...view,
                    phase: "scores",
                    game,
                    message: null,
                    question,
                    closed,
                    choice,
                    note: null,
                    top: message.scores?.top ?? view.top,
                    players: message.scores?.players ?? view.players,
                };
            }
            return {
                ...view,
                phase: "ended",
                game,
                message: null,
                note: null,
                choice: view.choice,
                closed: message.closed ?? view.closed,
                top: message.scores?.top ?? view.top,
                players: message.scores?.players ?? view.players,
                podium: message.podium ?? view.podium ?? firstThree(message.scores?.top ?? view.top),
            };
        }
        case "answer":
            return view.phase === "question" ? { ...view, choice: { index: action.index }, note: "Saving your answer..." } : view;
        case "answered":
            if (!view.choice || view.choice.index !== action.index) return view;
            return {
                ...view,
                choice: action.kept ? { index: action.index, correct: action.result?.correct, points: action.result?.points } : null,
                note: action.note,
                // the score is the answer's; the place was that of the question before, and waits for the scores
                you: action.result && view.you ? { ...view.you, score: action.result.score, place: undefined } : view.you,
            };
        case "scores":
            return { ...view, you: action.you, top: action.top, players: action.players };
        default:
            return view;
    }
}

const sentenceOf = (error: unknown): string =>
    error instanceof LivePlayerRefused ? error.message : "That did not work. Try again in a moment.";

/** The id of the player a message about a removal names, when it is a message of that kind. */
export const removedPlayerOf = (payload: unknown): string | null => {
    const id = payload !== null && typeof payload === "object" ? (payload as { player_id?: unknown }).player_id : undefined;
    return typeof id === "string" ? id : null;
};

/**
 * Follows one game for one player. The player is given as plain values, and the hook keeps its own
 * identity for them: an object made anew on each render would make the hook listen again each time.
 * While `known` is false the page does not know who plays, and nothing is asked. The view tells
 * where the game is and what this phone did; `answer` sends a choice.
 */
export function useLiveGame(gameId: string, playerId: string | null, guestSecret: string | null, known: boolean) {
    const [view, dispatch] = useReducer(liveGameReducer, LIVE_GAME_START);
    const who = useMemo<LivePlayerIdentity | null>(
        () => (known && gameId ? { playerId, guestSecret } : null),
        [gameId, playerId, guestSecret, known],
    );
    const [listening, setListening] = useState(false);
    const viewRef = useRef(view);
    viewRef.current = view;
    // set when a removal is announced and this phone's id is not known: the next read decides
    const removalPending = useRef(false);

    // Asks the database where the game is: at the start, when the channel comes back, and when a removal is announced.
    const sync = useCallback(async () => {
        if (!who) return;
        try {
            const { game } = await readLiveGame(gameId, who);
            if (game.state === "question") {
                const { question, opensAt, closesAt } = await readLiveQuestion(gameId, who);
                dispatch({ type: "state", game, question, opensAt, closesAt });
            } else if (game.state === "scores" || game.state === "ended") {
                const read = game.state === "scores" ? await readLiveQuestion(gameId, who) : { question: null, opensAt: null, closesAt: null };
                let scores: Awaited<ReturnType<typeof readLiveScores>> | null = null;
                try {
                    scores = await readLiveScores(gameId, who);
                } catch {
                    // a guest after the end of the game, or a read that is not for now: the last scores stand
                }
                dispatch({
                    type: "state",
                    game,
                    question: read.question,
                    opensAt: null,
                    closesAt: null,
                    you: scores?.you,
                    top: scores?.top,
                    players: scores?.players,
                    podium: game.state === "ended" ? firstThree(scores?.top ?? null) ?? undefined : undefined,
                });
            } else {
                dispatch({ type: "state", game, question: null, opensAt: null, closesAt: null });
            }
            removalPending.current = false;
        } catch (error) {
            const out = error instanceof LivePlayerRefused && error.code === "not_a_player" && removalPending.current;
            removalPending.current = false;
            if (out) dispatch({ type: "removed" });
            else if (error instanceof LivePlayerRefused && error.code === "removed") dispatch({ type: "removed" });
            else dispatch({ type: "refused", message: sentenceOf(error) });
        }
    }, [gameId, who]);

    // The scores of this player after a question closes: the room hears the best five, the place is each player's own.
    const readMyScores = useCallback(async () => {
        if (!who) return;
        try {
            const scores = await readLiveScores(gameId, who);
            dispatch({ type: "scores", you: scores.you, top: scores.top, players: scores.players });
        } catch {
            // not for now, or a guest after the end: what the room heard stands
        }
    }, [gameId, who]);

    // The channel of the game. A channel that ends in an error is removed before the next try,
    // because the client hands the same channel back for the same name.
    useEffect(() => {
        if (!who) return;
        let cancelled = false;
        let channel: RealtimeChannel | null = null;
        let retry: ReturnType<typeof setTimeout> | null = null;
        let failures = 0;

        const connect = () => {
            if (cancelled) return;
            channel = supabase.channel(`live-game:${gameId}`, { config: { private: true } });
            channel
                .on("broadcast", { event: "step" }, (message) => {
                    const step = asStepMessage(message.payload);
                    if (!step) return;
                    dispatch({ type: "step", message: step, at: Date.now() });
                    if (step.game.state === "scores" || step.game.state === "ended") void readMyScores();
                })
                .on("broadcast", { event: "player_removed" }, (message) => {
                    const removed = removedPlayerOf(message.payload);
                    if (removed && removed === who.playerId) {
                        dispatch({ type: "removed" });
                        return;
                    }
                    removalPending.current = true;
                    void sync();
                })
                .subscribe((status) => {
                    if (cancelled) return;
                    if (status === "SUBSCRIBED") {
                        failures = 0;
                        setListening(true);
                        void sync();
                    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
                        setListening(false);
                        if (status === "CHANNEL_ERROR") void sync();
                        void (channel ? supabase.removeChannel(channel) : Promise.resolve());
                        channel = null;
                        // the game over, nothing is listened for any more
                        if (viewRef.current.phase === "ended") return;
                        failures += 1;
                        retry = setTimeout(connect, Math.min(30000, 2000 * 2 ** Math.min(failures, 4)));
                    }
                });
        };

        const onOnline = () => {
            if (channel) void supabase.removeChannel(channel);
            channel = null;
            connect();
        };
        // The safety net: a message the realtime service did not deliver leaves a phone waiting. While
        // it waits, in the lobby, on a result, or on a question whose time is up, it asks now and then.
        const safety = window.setInterval(() => {
            const { phase, closesAt } = viewRef.current;
            if (phase === "lobby" || phase === "scores" || (phase === "question" && closesAt !== null && Date.now() >= closesAt)) {
                void sync();
            }
        }, SAFETY_EVERY_MS);

        window.addEventListener("online", onOnline);
        dispatch({ type: "joining" });
        connect();

        return () => {
            cancelled = true;
            window.clearInterval(safety);
            window.removeEventListener("online", onOnline);
            if (retry) clearTimeout(retry);
            if (channel) void supabase.removeChannel(channel);
            setListening(false);
        };
    }, [gameId, who, sync, readMyScores]);

    const now = useNow(view.phase === "question");

    // Sends a choice, once for the question on.
    const answer = useCallback(
        async (index: number) => {
            if (!who) return;
            const current = viewRef.current;
            if (current.phase !== "question" || current.choice) return;
            dispatch({ type: "answer", index });
            try {
                const result = await submitLiveAnswer(gameId, who, index);
                dispatch({ type: "answered", index, result, note: "Answer saved.", kept: true });
            } catch (error) {
                if (error instanceof LivePlayerRefused) {
                    if (error.code === "removed" || error.code === "not_a_player") {
                        dispatch({ type: "removed" });
                        return;
                    }
                    const kept = error.code === "answered";
                    dispatch({ type: "answered", index, note: error.message, kept });
                    if (error.code === "closed") void sync();
                    return;
                }
                dispatch({ type: "answered", index, note: "That did not go through. Tap your shape again.", kept: false });
            }
        },
        [gameId, who, sync],
    );

    return { view, now, listening, answer, sync };
}
