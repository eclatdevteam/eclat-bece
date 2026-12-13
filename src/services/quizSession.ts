/**
 * Server-authoritative quiz session client.
 *
 * Correctness is graded server-side (submit_quiz_answer) and the EP pipeline
 * runs in the complete-quiz-session Edge Function. Questions are delivered
 * by start_quiz_session WITHOUT correct answers (no is_correct, no
 * correct_answer, no explanation up front); per-question feedback comes
 * from the grading RPC.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type {
  GamificationSessionOutcome,
} from "@/services/gamification/gamificationService";
import type { PointBreakdownItem } from "@/services/gamification/types";

export type QuizSessionMode = "practice" | "daily_challenge" | "duel";

export interface SanitizedQuizOption {
  text: string;
  image_url: string | null;
  display_order: number | null;
}

export interface SanitizedQuizQuestion {
  id: string;
  question_text: string;
  subject: string;
  topic: string | null;
  difficulty: string | null;
  image_url: string | null;
  passage: { title: string | null; passage_text: string } | null;
  options: SanitizedQuizOption[] | null;
}

export interface StartSessionParams {
  mode: QuizSessionMode;
  questionIds: string[];
  subject?: string | null;
  topic?: string | null;
  assignmentId?: string | null;
  arenaChallengeId?: string | null;
}

export interface SubmitAnswerResult {
  is_correct: boolean;
  correct_index: number | null;
  explanation: string | null;
  /** What is stored for this question. On a repeated submit it is the first answer. */
  selected_index: number | null;
  /** True when the question had already been answered: nothing changed, and the first answer is the one that counts. */
  replayed: boolean;
}

export interface QuestionAnswerKeyEntry {
  question_id: string;
  is_correct: boolean;
  correct_index: number | null;
}

export interface CompleteSessionResult {
  quizResultId?: string;
  pointResult: GamificationSessionOutcome["pointResult"];
  masteryOutcome?: GamificationSessionOutcome["masteryOutcome"];
  streakOutcome?: GamificationSessionOutcome["streakOutcome"];
  dailyChallengeOutcome?: GamificationSessionOutcome["dailyChallengeOutcome"];
  levelOutcome: GamificationSessionOutcome["levelOutcome"];
  unlockedBadges: GamificationSessionOutcome["unlockedBadges"];
  questionAnswerKey: QuestionAnswerKeyEntry[];
}

export async function startQuizSession(
  params: StartSessionParams
): Promise<{ sessionId: string; questions: SanitizedQuizQuestion[] }> {
  const { data, error } = await supabase.rpc("start_quiz_session", {
    p_mode: params.mode,
    p_question_ids: params.questionIds,
    p_subject: params.subject ?? null,
    p_topic: params.topic ?? null,
    p_assignment_id: params.assignmentId ?? null,
    p_arena_challenge_id: params.arenaChallengeId ?? null,
  });
  if (error) {
    throw error;
  }
  const result = data as unknown as
    | { session_id?: string; questions?: SanitizedQuizQuestion[] }
    | null;
  if (!result?.session_id) {
    throw new Error("Failed to start quiz session");
  }
  return { sessionId: result.session_id, questions: result.questions ?? [] };
}

export async function submitQuizAnswer(
  sessionId: string,
  questionId: string,
  selectedIndex: number,
  timeSpentMs: number
): Promise<SubmitAnswerResult> {
  const { data, error } = await supabase.rpc("submit_quiz_answer", {
    p_session_id: sessionId,
    p_question_id: questionId,
    p_selected_index: selectedIndex,
    p_time_spent_ms: Math.max(0, Math.round(timeSpentMs)),
  });
  if (error) {
    throw error;
  }
  return data as unknown as SubmitAnswerResult;
}

/**
 * Stores the report of a finished assignment.
 *
 * The database takes every result from the graded answers: right or wrong, the
 * answer given, the correct answer, the score, the completion time. From the
 * snapshot it keeps only what is shown: question text, options, explanation.
 */
export async function saveAssignmentReport(
  assignmentId: string,
  snapshot: unknown
): Promise<void> {
  const { error } = await supabase.rpc("save_assignment_snapshot", {
    p_assignment_id: assignmentId,
    p_snapshot: snapshot as Json,
  });
  if (error) {
    throw error;
  }
}

export interface PracticeBankQuestion extends SanitizedQuizQuestion {}

/**
 * Sanitized question-bank reads for non-admin UIs (subject browsing, topic
 * counts, assignment-review fallbacks). Returns questions WITHOUT
 * is_correct / correct_answer / explanation — the answer key never travels
 * to the browser (audit phase 3).
 */
export async function getPracticeBank(params: {
  classYear: "year_6" | "year_9";
  subject?: string | null;
  topics?: string[] | null;
  questionIds?: string[] | null;
  limit?: number;
}): Promise<PracticeBankQuestion[]> {
  const { data, error } = await supabase.rpc("get_practice_bank", {
    p_class_year: params.classYear,
    p_subject: params.subject ?? null,
    p_topics: params.topics ?? null,
    p_question_ids: params.questionIds ?? null,
    p_limit: params.limit ?? 100,
  });
  if (error) {
    throw error;
  }
  const result = data as unknown as { questions?: PracticeBankQuestion[] } | null;
  return result?.questions ?? [];
}

export async function completeQuizSession(
  sessionId: string
): Promise<CompleteSessionResult> {
  const { data, error } = await supabase.functions.invoke("complete-quiz-session", {
    body: { sessionId },
  });
  if (error) {
    throw new Error(error.message || "Failed to complete quiz session");
  }
  const payload = data as { outcome?: CompleteSessionResult; error?: string } | null;
  if (payload?.error) {
    throw new Error(payload.error);
  }
  if (!payload?.outcome) {
    throw new Error("Failed to complete quiz session");
  }
  return payload.outcome;
}

export async function submitDuelTurnServer(
  challengeId: string,
  sessionId: string
): Promise<DuelTurnResult> {
  // Server-authoritative: score and duration are derived from the completed
  // session's recorded answers — only the ids travel from the client.
  const { data, error } = await supabase.rpc("submit_duel_turn", {
    p_challenge_id: challengeId,
    p_session_id: sessionId,
  });
  if (error) {
    throw error;
  }
  return data as unknown as DuelTurnResult;
}

export interface DuelTurnResult {
  status: string;
  resolved: boolean;
  outcome?: string;
  ep_awarded?: number;
  upset_bonus?: number;
  streak_bonus?: number;
  new_win_streak?: number;
  capped?: boolean;
  breakdown?: PointBreakdownItem[];
}

export async function abandonQuizSessionServer(sessionId: string): Promise<void> {
  // Best-effort: marks the caller's own in-progress session as abandoned so
  // quitting mid-quiz doesn't leave sessions open forever. Silently ignored
  // when the session is unknown, already completed, or not owned.
  try {
    await supabase.rpc("abandon_quiz_session", { p_session_id: sessionId });
  } catch (err) {
    console.warn("Could not abandon quiz session:", err);
  }
}

export function isDailyChallengeError(err: unknown): boolean {
  return String((err as Error)?.message ?? "").includes("DAILY_CHALLENGE_ALREADY_COMPLETED");
}
