import { describe, it, expect } from "vitest";
import { PRESENTER_GRACE_MS, SAFETY_MS, answerPhase, fractionLeft, presenterCloses, questionTimes, secondsLeft, timesFromArrival } from "../liveClock";

// The clock of a question on a phone.
describe("questionTimes", () => {
    it("gives the two moments from when the question started and the game's pace", () => {
        expect(questionTimes({ question_started_at: "2027-01-01T17:00:00.000Z", question_seconds: 10, answer_seconds: 20 })).toEqual({
            opensAt: Date.parse("2027-01-01T17:00:10.000Z"),
            closesAt: Date.parse("2027-01-01T17:00:30.000Z"),
        });
    });

    it("gives null when no question is on, or the moment cannot be read", () => {
        expect(questionTimes({ question_started_at: null, question_seconds: 10, answer_seconds: 20 })).toBeNull();
        expect(questionTimes({ question_started_at: "not a moment", question_seconds: 10, answer_seconds: 20 })).toBeNull();
    });
});

describe("timesFromArrival", () => {
    it("runs the countdown from the moment the message that starts the question reached the phone", () => {
        expect(timesFromArrival(1000, { question_seconds: 10, answer_seconds: 5 })).toEqual({ opensAt: 11000, closesAt: 16000 });
    });
});

describe("answerPhase", () => {
    const opensAt = 10000;
    const closesAt = 30000;

    it("is reading before the question opens for answers", () => {
        expect(answerPhase(9999, opensAt, closesAt)).toBe("reading");
    });

    it("takes answers from the opening until a little before the close", () => {
        expect(answerPhase(opensAt, opensAt, closesAt)).toBe("answering");
        expect(answerPhase(closesAt - SAFETY_MS - 1, opensAt, closesAt)).toBe("answering");
    });

    it("is over from that little before the close", () => {
        expect(answerPhase(closesAt - SAFETY_MS, opensAt, closesAt)).toBe("over");
        expect(answerPhase(closesAt, opensAt, closesAt)).toBe("over");
    });
});

describe("fractionLeft and secondsLeft", () => {
    it("a span empties from 1 to 0 and never leaves those bounds", () => {
        expect(fractionLeft(0, 0, 1000)).toBe(1);
        expect(fractionLeft(250, 0, 1000)).toBe(0.75);
        expect(fractionLeft(1000, 0, 1000)).toBe(0);
        expect(fractionLeft(5000, 0, 1000)).toBe(0);
        expect(fractionLeft(-5000, 0, 1000)).toBe(1);
        expect(fractionLeft(500, 500, 500)).toBe(0);
    });

    it("seconds left are whole, never below zero", () => {
        expect(secondsLeft(0, 1000)).toBe(1);
        expect(secondsLeft(400, 1000)).toBe(1);
        expect(secondsLeft(1000, 1000)).toBe(0);
        expect(secondsLeft(9000, 1000)).toBe(0);
    });
});

// The rule by which the presenter screen closes a question on its own.
describe("presenterCloses", () => {
    it("closes once the count that came with the message is over, and the grace with it", () => {
        expect(presenterCloses(9_000 + PRESENTER_GRACE_MS - 1, 9_000, true, false)).toBe(false);
        expect(presenterCloses(9_000 + PRESENTER_GRACE_MS, 9_000, true, false)).toBe(true);
        expect(PRESENTER_GRACE_MS).toBe(600);
    });

    it("does not trust a count made from the database's clock", () => {
        expect(presenterCloses(99_000, 9_000, false, false)).toBe(false);
    });

    it("closes when the database says the window is over, whatever its own count says", () => {
        expect(presenterCloses(0, 90_000, false, true)).toBe(true);
        expect(presenterCloses(0, 90_000, true, true)).toBe(true);
    });

    it("closes nothing without a close", () => {
        expect(presenterCloses(99_000, null, true, false)).toBe(false);
    });
});
