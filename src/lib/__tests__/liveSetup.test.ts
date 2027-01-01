import { describe, it, expect } from "vitest";
import { shortQuestionsWarning } from "../liveSetup";

// The sentence of the setup page when the questions chosen hold fewer than the game asks.
describe("shortQuestionsWarning", () => {
    const chosen = { subject: "Mathematics", topics: ["Algebra", "Fractions"] };

    it("is silent when the questions chosen hold enough", () => {
        expect(shortQuestionsWarning({ total: 10, byTopic: [] }, 10, chosen)).toBeNull();
    });

    it("is silent when nothing is known: no count, a count of nought, or a mixed game", () => {
        expect(shortQuestionsWarning(undefined, 10, chosen)).toBeNull();
        expect(shortQuestionsWarning({ total: 0, byTopic: [] }, 10, chosen)).toBeNull();
        expect(shortQuestionsWarning({ total: 4, byTopic: [] }, 10, { subject: null, topics: [] })).toBeNull();
    });

    it("names one topic, and what the game will have", () => {
        expect(shortQuestionsWarning({ total: 1, byTopic: [] }, 10, { subject: "Mathematics", topics: ["Algebra"] })).toBe(
            '"Algebra" holds only 1 question. The game will have 1 question, not 10.',
        );
    });

    it("gives the whole of several topics, then each by name, smallest first", () => {
        const scope = {
            total: 4,
            byTopic: [
                { topic: "Algebra", count: 1 },
                { topic: "Fractions", count: 3 },
            ],
        };
        expect(shortQuestionsWarning(scope, 10, chosen)).toBe(
            "These topics hold only 4 questions between them. The game will have 4 questions, not 10. " +
                "By topic: Algebra (1 question), Fractions (3 questions).",
        );
    });

    it("for a whole subject, names the subject", () => {
        expect(shortQuestionsWarning({ total: 25, byTopic: [] }, 30, { subject: "English Language", topics: [] })).toBe(
            '"English Language" holds only 25 questions. The game will have 25 questions, not 30.',
        );
    });
});
