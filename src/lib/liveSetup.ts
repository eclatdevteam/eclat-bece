// The words of the setup page about the size of the question bank. That page is for admins only,
// and the numbers of the bank are for admins: they show there in a warning and nowhere else.
import type { LiveScopeCount } from "@/services/live";

const questions = (n: number) => `${n} question${n === 1 ? "" : "s"}`;

/**
 * The warning of the setup page when the questions chosen hold fewer than the game asks.
 * Null when they hold enough; when nothing is known (the count could not be had, or is nought:
 * the database then refuses the game itself); and for a mixed game, which draws on the whole
 * cohort and is never short of what a game asks.
 */
export function shortQuestionsWarning(
    scope: LiveScopeCount | undefined,
    wanted: number,
    chosen: { subject: string | null; topics: string[] },
): string | null {
    if (!scope || scope.total <= 0 || scope.total >= wanted || chosen.subject === null) return null;
    const willHave = `The game will have ${questions(scope.total)}, not ${wanted}.`;
    if (chosen.topics.length === 0) return `"${chosen.subject}" holds only ${questions(scope.total)}. ${willHave}`;
    if (chosen.topics.length === 1) return `"${chosen.topics[0]}" holds only ${questions(scope.total)}. ${willHave}`;
    const byTopic = scope.byTopic.map((t) => `${t.topic} (${questions(t.count)})`).join(", ");
    return `These topics hold only ${questions(scope.total)} between them. ${willHave} By topic: ${byTopic}.`;
}
