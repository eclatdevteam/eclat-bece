import { supabase } from "@/integrations/supabase/client";

export const COHORT_TABLES = {
  year_6: {
    questions: "quiz_questions_year6",
    options: "quiz_options_year6",
    topicCountsView: "topic_question_counts_year6",
    subjectFlag: "available_year_6",
  },
  year_9: {
    questions: "quiz_questions_year9",
    options: "quiz_options_year9",
    topicCountsView: "topic_question_counts_year9",
    subjectFlag: "available_year_9",
  },
} as const;

export type CohortKey = keyof typeof COHORT_TABLES;

export const toCohortKey = (classYear: string | null | undefined): CohortKey =>
  classYear === "year_6" ? "year_6" : "year_9";

export const fetchCohortTopicCounts = (classYear: string | null | undefined) => {
  const cohort = toCohortKey(classYear);
  if (cohort === "year_6") {
    return supabase
      .from(COHORT_TABLES.year_6.topicCountsView)
      .select("subject, topic, questions_count")
      .order("subject", { ascending: true })
      .order("topic", { ascending: true });
  }
  return supabase
    .from(COHORT_TABLES.year_9.topicCountsView)
    .select("subject, topic, questions_count")
    .order("subject", { ascending: true })
    .order("topic", { ascending: true });
};
