import { supabase } from "@/integrations/supabase/client";

export const COHORT_TABLES = {
  year_6: {
    questions: "quiz_questions_year6",
    options: "quiz_options_year6",
    subjectFlag: "available_year_6",
  },
  year_9: {
    questions: "quiz_questions_year9",
    options: "quiz_options_year9",
    subjectFlag: "available_year_9",
  },
} as const;

export type CohortKey = keyof typeof COHORT_TABLES;

export const toCohortKey = (classYear: string | null | undefined): CohortKey =>
  classYear === "year_6" ? "year_6" : "year_9";

/** The subjects of a cohort, each with the topics that hold questions, in alphabetical order. */
export type CohortTopics = Record<string, string[]>;

/**
 * The subjects and topics of a cohort that have questions, without any number: the size of
 * the question bank is for admins only. The list comes from the same function the assign
 * dialogs use, which reads it with the service role.
 *
 * Rejects when the function cannot be reached or answers an error.
 */
export async function fetchCohortTopics(classYear: string | null | undefined): Promise<CohortTopics> {
  const { data, error } = await supabase.functions.invoke("quiz-utilities", {
    body: { classYear: toCohortKey(classYear), action: "get-metadata" },
  });
  if (error) throw error;
  const metadata = (data as { metadata?: CohortTopics } | null)?.metadata;
  return metadata ?? {};
}

/**
 * How many questions an assignment can draw on for a subject and topics, for the assign
 * dialogs. The answer is capped by the function: never more than the limit named here, and
 * never more than 60, the largest assignment the database accepts. That is enough to stop a
 * slider where the questions end, and it is not the exact size of a topic, which is for
 * admins only. The screens show the limit, never this number.
 *
 * Rejects when the function cannot be reached or answers an error.
 */
export async function fetchQuestionCount(params: {
  classYear: string | null | undefined;
  subject: string;
  topics: string[];
  limit: number;
}): Promise<number> {
  const { data, error } = await supabase.functions.invoke("quiz-utilities", {
    body: {
      classYear: toCohortKey(params.classYear),
      action: "get-question-count",
      subject: params.subject,
      topics: params.topics,
      limit: params.limit,
    },
  });
  if (error) throw error;
  return typeof (data as { count?: unknown } | null)?.count === "number"
    ? (data as { count: number }).count
    : 0;
}
