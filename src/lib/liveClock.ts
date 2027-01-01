// The clock of a question on a phone, as pure functions, so that they are tested on their own.
//
// A question has two moments: when answers open, after the seconds the game gives to read it, and
// when they close, after the seconds it gives to answer. Between them the phone may send a choice.
// A choice is stopped a little before the close, because the database's clock started the question
// before the message reached this phone.

/** The milliseconds a phone stops taking answers before the database closes the question. */
export const SAFETY_MS = 400;

/** The two moments of the question that is on, from when it started and the game's pace. Null when none is on. */
export function questionTimes(game: {
    question_started_at: string | null;
    question_seconds: number;
    answer_seconds: number;
}): { opensAt: number; closesAt: number } | null {
    if (!game.question_started_at) return null;
    const startedAt = Date.parse(game.question_started_at);
    if (Number.isNaN(startedAt)) return null;
    const opensAt = startedAt + game.question_seconds * 1000;
    return { opensAt, closesAt: opensAt + game.answer_seconds * 1000 };
}

/** The same two moments when the message that starts the question has just arrived: the countdown runs from its arrival, so a clock that is wrong by a few seconds delays nothing. */
export function timesFromArrival(arrivedAt: number, game: { question_seconds: number; answer_seconds: number }): {
    opensAt: number;
    closesAt: number;
} {
    const opensAt = arrivedAt + game.question_seconds * 1000;
    return { opensAt, closesAt: opensAt + game.answer_seconds * 1000 };
}

/** Where a question is for this phone: being read, open for answers, or over. */
export function answerPhase(now: number, opensAt: number, closesAt: number): "reading" | "answering" | "over" {
    if (now < opensAt) return "reading";
    if (now < closesAt - SAFETY_MS) return "answering";
    return "over";
}

/** How much of a span is left, from 1 down to 0. */
export function fractionLeft(now: number, from: number, to: number): number {
    const span = to - from;
    if (span <= 0) return 0;
    return Math.min(1, Math.max(0, (to - now) / span));
}

/** A whole number of seconds left, never below zero. */
export function secondsLeft(now: number, until: number): number {
    return Math.max(0, Math.ceil((until - now) / 1000));
}

/** How long the presenter waits after its own count ends before it closes a question, for a phone that heard the start a moment later than the screen did. */
export const PRESENTER_GRACE_MS = 600;

/**
 * Whether the presenter screen closes the question on now, on its own. Its count is trusted only
 * when the two moments came with the message that started the question: a count that runs from an
 * arrival is never early, whatever the screen's clock says. A count made from the database's clock
 * is not trusted, because the screen's clock may be ahead of it; then the database's own word
 * decides, and a read that gave the right option while the question is still on says the window is
 * over.
 */
export function presenterCloses(now: number, closesAt: number | null, timed: boolean, windowOver: boolean): boolean {
    if (windowOver) return true;
    return timed && closesAt !== null && now >= closesAt + PRESENTER_GRACE_MS;
}
