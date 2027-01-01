// Follows a live game for its host: reads the game behind the host code, listens on the game's
// channel, keeps the clock of each question and takes the host's steps. The presenter screen is
// built on it.
//
// The channel is the players' channel, private and listen-only: the database's rule lets anybody
// listen to a game that is open, and only the service role sends on it. So a message is the
// database's own word on where the game is, and a screen that misses one reads the game again.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
    LiveRefused,
    getLiveHostState,
    removeLivePlayer,
    takeLiveStep,
    type LiveHostState,
    type LivePlayer,
    type LiveQuestion,
    type LiveStep,
} from "@/services/live";
import {
    asStepMessage,
    type LiveClosedQuestion,
    type LivePublicGame,
    type LiveStanding,
    type LiveStepMessage,
} from "@/services/livePlayer";
import { answerPhase, presenterCloses, questionTimes, timesFromArrival } from "@/lib/liveClock";
import { queryKeys } from "@/lib/queryKeys";
import { useNow } from "@/hooks/useNow";

/** How often the game is read again while a question is on: how many have answered, and whether the database says the window is over. */
const READ_EVERY_QUESTION_MS = 2000;
/** The same in the lobby: who has joined. Nothing changes by itself in the other states. */
const READ_EVERY_LOBBY_MS = 3000;
/** How often the question of reading again is asked. */
const TICK_MS = 500;

export const ROOM_NOT_TOLD =
    "The players' screens were not told of this step. They catch up on their own, within twenty seconds.";
const NOT_TAKEN = "That did not go through. Try again.";
/** The refusals that say the host code no longer opens the game: the screen asks for it again. */
const DOOR_REFUSALS = new Set(["forbidden", "bad_code", "locked", "not_found"]);

export interface LivePresenterView {
    /** the game as the room sees it: its state and its pace */
    game: LivePublicGame | null;
    /** everybody in the game, the best first, as the host reads them */
    players: LivePlayer[] | null;
    /** the question that is on, or the last one once it is closed; its right option only once it is closed */
    question: LiveQuestion | null;
    /** the two moments of the question on, on this screen's clock */
    opensAt: number | null;
    closesAt: number | null;
    /** the moments came with the message that started the question: a count that runs from them is never early */
    timed: boolean;
    /** the database says the window of the question on is over: a read gave its right option while it is still on */
    windowOver: boolean;
    closed: LiveClosedQuestion | null;
    /** the best five, once a question has been closed */
    top: LiveStanding[] | null;
    /** how many are in the game */
    playersIn: number | null;
    /** how many answered the question on */
    answered: number | null;
    podium: LiveStanding[] | null;
    /** why a step did not go through, or that the players' screens were not told */
    notice: string | null;
}

/** The view before anything is known. */
export const LIVE_PRESENTER_START: LivePresenterView = {
    game: null,
    players: null,
    question: null,
    opensAt: null,
    closesAt: null,
    timed: false,
    windowOver: false,
    closed: null,
    top: null,
    playersIn: null,
    answered: null,
    podium: null,
    notice: null,
};

type Action =
    | { type: "reset" }
    | { type: "read"; state: LiveHostState }
    | { type: "step"; message: LiveStepMessage; at: number }
    | { type: "notice"; text: string | null };

const playingOf = (players: LivePlayer[]) => players.filter((player) => !player.removed);

/** The best of a list that is ordered best first, by name and score. A guest who was blanked is "a guest". */
const standings = (players: LivePlayer[], limit: number): LiveStanding[] =>
    playingOf(players)
        .slice(0, limit)
        .map((player) => ({ name: player.name ?? "A guest", score: player.score }));

const firstThree = (top: LiveStanding[] | null): LiveStanding[] | null => (top ? top.slice(0, 3) : null);

// The right option is kept out of the question while the question is on: a read gives it as soon as
// the database's window is over, and the view says so with `windowOver` instead.
const withoutAnswer = (question: LiveQuestion | null): LiveQuestion | null => {
    if (!question || question.correct_index === undefined) return question;
    const copy: LiveQuestion = { ...question };
    delete copy.correct_index;
    return copy;
};

// A reducer on its own, exported so that a test can play a game through it without a browser channel.
export function livePresenterReducer(view: LivePresenterView, action: Action): LivePresenterView {
    switch (action.type) {
        case "reset":
            return LIVE_PRESENTER_START;
        case "notice":
            return { ...view, notice: action.text };
        case "read": {
            const { state } = action;
            const game = state.game;
            const playing = playingOf(state.players);
            const base = { ...view, game, players: state.players, playersIn: playing.length };
            if (game.state === "question") {
                // the same question as before keeps the moments that came with its message
                const same =
                    view.game?.state === "question" && view.game.current_index === game.current_index && view.question !== null;
                const times = same ? { opensAt: view.opensAt, closesAt: view.closesAt } : (questionTimes(game) ?? { opensAt: null, closesAt: null });
                return {
                    ...base,
                    ...times,
                    question: same ? view.question : withoutAnswer(state.question),
                    timed: same ? view.timed : false,
                    windowOver: state.question?.correct_index !== undefined,
                    answered: state.answered,
                    closed: null,
                };
            }
            if (game.state === "scores") {
                // the read gives the question with its right option once the question is closed
                const question =
                    state.question ??
                    (view.question && view.closed ? { ...view.question, correct_index: view.closed.correct_index } : view.question);
                const closed =
                    view.closed?.position === game.current_index
                        ? view.closed
                        : state.question?.correct_index !== undefined
                          ? { position: game.current_index, correct_index: state.question.correct_index, answered: state.answered }
                          : view.closed;
                return {
                    ...base,
                    question,
                    opensAt: null,
                    closesAt: null,
                    timed: false,
                    windowOver: false,
                    closed,
                    top: view.top ?? standings(state.players, 5),
                    answered: state.answered,
                };
            }
            if (game.state === "ended") {
                return {
                    ...base,
                    question: null,
                    opensAt: null,
                    closesAt: null,
                    timed: false,
                    windowOver: false,
                    top: view.top ?? standings(state.players, 5),
                    podium: view.podium ?? firstThree(view.top) ?? standings(state.players, 3),
                };
            }
            return {
                ...base,
                question: null,
                opensAt: null,
                closesAt: null,
                timed: false,
                windowOver: false,
                closed: null,
                top: null,
                answered: null,
                podium: null,
            };
        }
        case "step": {
            const message = action.message;
            const game = message.game;
            if (game.state === "question") {
                // the host's own call answers just before or after the room's message does: the first word is kept
                if (view.game?.state === "question" && view.game.current_index === game.current_index && view.timed) return view;
                const { opensAt, closesAt } = timesFromArrival(action.at, game);
                return {
                    ...view,
                    game,
                    question: withoutAnswer(message.question ?? null),
                    opensAt,
                    closesAt,
                    timed: true,
                    windowOver: false,
                    closed: null,
                    answered: 0,
                    notice: null,
                };
            }
            if (game.state === "scores") {
                const closed = message.closed ?? null;
                return {
                    ...view,
                    game,
                    question: closed && view.question ? { ...view.question, correct_index: closed.correct_index } : view.question,
                    opensAt: null,
                    closesAt: null,
                    timed: false,
                    windowOver: false,
                    closed,
                    top: message.scores?.top ?? view.top,
                    playersIn: message.scores?.players ?? view.playersIn,
                    answered: closed?.answered ?? view.answered,
                };
            }
            if (game.state === "ended") {
                return {
                    ...view,
                    game,
                    question: null,
                    opensAt: null,
                    closesAt: null,
                    timed: false,
                    windowOver: false,
                    closed: message.closed ?? view.closed,
                    top: message.scores?.top ?? view.top,
                    podium: message.podium ?? firstThree(message.scores?.top ?? view.top) ?? view.podium,
                };
            }
            // the lobby: opened, locked or unlocked
            return { ...view, game, question: null, opensAt: null, closesAt: null, timed: false, windowOver: false, closed: null };
        }
        default:
            return view;
    }
}

/**
 * Follows one game for its host. The screen reads the game behind the host code, now and then
 * while it changes by itself (the lobby, a question), and at every message of the room. It closes
 * the question on its own when its time is over, as a phone does; every other step is the host's.
 * `view` tells where the game is; `phase` is where the question on is for this screen.
 */
export function useLivePresenter(gameId: string, hostCode: string | null) {
    const queryClient = useQueryClient();
    const [view, dispatch] = useReducer(livePresenterReducer, LIVE_PRESENTER_START);
    const [refusal, setRefusal] = useState<LiveRefused | null>(null);
    const [listening, setListening] = useState(false);
    const [busy, setBusy] = useState<LiveStep | "remove" | null>(null);
    const viewRef = useRef(view);
    viewRef.current = view;
    const inFlight = useRef(false);
    // counts the words on a step: a read that began before the last one is older than it
    const stepWord = useRef(0);
    // the question the screen is closing on its own, so that it asks once for it
    const closing = useRef<number | null>(null);

    // Asks the database where the game is.
    const read = useCallback(async () => {
        if (!hostCode || inFlight.current) return;
        inFlight.current = true;
        const word = stepWord.current;
        try {
            const state = await getLiveHostState(gameId, hostCode);
            if (word !== stepWord.current) return;
            dispatch({ type: "read", state });
            setRefusal(null);
        } catch (error) {
            if (error instanceof LiveRefused) {
                // the code is wrong, the game is locked or gone: the screen says so and stops
                setRefusal(error);
                return;
            }
            // a fault on the way: the screen keeps what it last read, and tries again
            console.error("Could not read the live game:", error);
        } finally {
            inFlight.current = false;
        }
    }, [gameId, hostCode]);

    // Without the host code nothing is known or asked.
    useEffect(() => {
        if (hostCode) return;
        dispatch({ type: "reset" });
        setRefusal(null);
    }, [hostCode]);

    // Reads again while the game changes by itself: every two seconds while a question is on, every
    // three in the lobby. A hidden tab need not follow; it reads at once when it is seen again.
    useEffect(() => {
        if (!hostCode) return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let last = 0;
        const tick = async () => {
            const state = viewRef.current.game?.state;
            const every = state === "question" ? READ_EVERY_QUESTION_MS : state === "lobby" ? READ_EVERY_LOBBY_MS : null;
            if (every !== null && !document.hidden && Date.now() - last >= every) {
                last = Date.now();
                await read();
            }
            timer = setTimeout(() => void tick(), TICK_MS);
        };
        const onSeen = () => {
            if (!document.hidden) void read();
        };
        document.addEventListener("visibilitychange", onSeen);
        void read();
        timer = setTimeout(() => void tick(), TICK_MS);
        return () => {
            if (timer) clearTimeout(timer);
            document.removeEventListener("visibilitychange", onSeen);
        };
    }, [hostCode, read]);

    // The channel of the game, while the game is open: a draft or a finished game has none. A channel
    // that ends in an error is removed before the next try, because the client hands the same channel
    // back for the same name.
    const open = view.game?.state === "lobby" || view.game?.state === "question" || view.game?.state === "scores";
    useEffect(() => {
        if (!hostCode || !open) return;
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
                    stepWord.current += 1;
                    dispatch({ type: "step", message: step, at: Date.now() });
                    // who is in the game, and how many answered, come with a read
                    void read();
                })
                .on("broadcast", { event: "player_removed" }, () => {
                    void read();
                })
                .subscribe((status) => {
                    if (cancelled) return;
                    if (status === "SUBSCRIBED") {
                        failures = 0;
                        setListening(true);
                        void read();
                    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
                        setListening(false);
                        void (channel ? supabase.removeChannel(channel) : Promise.resolve());
                        channel = null;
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
        window.addEventListener("online", onOnline);
        connect();

        return () => {
            cancelled = true;
            window.removeEventListener("online", onOnline);
            if (retry) clearTimeout(retry);
            if (channel) void supabase.removeChannel(channel);
            setListening(false);
        };
    }, [gameId, hostCode, open, read]);

    // Takes a step. The answer is the message the room received, so the screen moves at once.
    const step = useCallback(
        async (name: LiveStep) => {
            if (!hostCode) return;
            if (name === "close_question" && viewRef.current.game?.state === "question") {
                closing.current = viewRef.current.game.current_index;
            }
            setBusy(name);
            try {
                const result = await takeLiveStep(gameId, hostCode, name);
                const message = asStepMessage(result);
                if (message) {
                    stepWord.current += 1;
                    dispatch({ type: "step", message, at: Date.now() });
                }
                dispatch({ type: "notice", text: result.delivered ? null : ROOM_NOT_TOLD });
                void read();
                void queryClient.invalidateQueries({ queryKey: queryKeys.liveGames() });
            } catch (error) {
                if (error instanceof LiveRefused) {
                    // not a step the game allows now: somebody took it, or the game moved on; the read says where it is
                    if (error.code === "not_allowed") {
                        void read();
                        return;
                    }
                    if (DOOR_REFUSALS.has(error.code)) {
                        setRefusal(error);
                        return;
                    }
                    dispatch({ type: "notice", text: error.message });
                    return;
                }
                console.error("Could not take the step of the live game:", error);
                dispatch({ type: "notice", text: error instanceof Error ? error.message : NOT_TAKEN });
            } finally {
                setBusy(null);
            }
        },
        [gameId, hostCode, read, queryClient],
    );

    // Takes a player out. The room hears it; a read brings the list.
    const removePlayer = useCallback(
        async (playerId: string) => {
            if (!hostCode) return;
            setBusy("remove");
            try {
                await removeLivePlayer(gameId, hostCode, playerId);
                void queryClient.invalidateQueries({ queryKey: queryKeys.liveGames() });
            } catch (error) {
                if (error instanceof LiveRefused && DOOR_REFUSALS.has(error.code)) setRefusal(error);
                else dispatch({ type: "notice", text: error instanceof Error ? error.message : NOT_TAKEN });
            } finally {
                setBusy(null);
            }
            void read();
        },
        [gameId, hostCode, read, queryClient],
    );

    const dismissNotice = useCallback(() => dispatch({ type: "notice", text: null }), []);

    // The clock runs while a question is on.
    const now = useNow(view.game?.state === "question");
    const questionOn = view.game?.state === "question" ? view.game.current_index : null;

    // The screen closes the question on its own when its time is over, once for the question.
    useEffect(() => {
        if (questionOn === null || closing.current === questionOn) return;
        if (!presenterCloses(now, view.closesAt, view.timed, view.windowOver)) return;
        closing.current = questionOn;
        void step("close_question");
    }, [now, questionOn, view.closesAt, view.timed, view.windowOver, step]);

    const phase =
        view.game?.state === "question" && view.opensAt !== null && view.closesAt !== null
            ? answerPhase(now, view.opensAt, view.closesAt)
            : null;

    return { view, now, phase, listening, refusal, busy, step, removePlayer, reread: read, dismissNotice };
}
