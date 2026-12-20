import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.76.1";

import { corsHeaders, preflight } from "../_shared/cors.ts";


const questionTables = {
  year_6: "quiz_questions_year6",
  year_9: "quiz_questions_year9",
} as const;

const topicViews = {
  year_6: "topic_question_counts_year6",
  year_9: "topic_question_counts_year9",
} as const;

// The count action never answers more than this. It is the largest assignment the
// database accepts (practice_assignments.num_questions <= 60), so no dialog needs a
// larger answer, and the exact size of a subject or topic stays with the admin.
const MAX_COUNT_ANSWER = 60;

type ClassYear = keyof typeof questionTables;

// Per-request CORS headers (set at the top of the handler below).
let cors: Record<string, string> = {};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });

serve(async (req) => {
  cors = corsHeaders(req);

  if (req.method === "OPTIONS") {
    return preflight(req);
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return json({ error: "Unauthorized" }, 401);
    }

    const token = authHeader.replace(/^[Bb]earer\s+/, "").trim();
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data: userData, error: userError } = await userClient.auth.getUser(token);

    if (userError || !userData.user) {
      return json({ error: "Invalid token" }, 401);
    }

    const { classYear, action, subject, topics, limit } = await req.json();

    if (!classYear || !(classYear in questionTables)) {
      return json({ error: "Invalid class year" }, 400);
    }

    if (!action || !["get-metadata", "get-question-count"].includes(action)) {
      return json({ error: "Invalid action" }, 400);
    }

    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const tableName = questionTables[classYear as ClassYear];

    if (action === "get-metadata") {
      const viewName = topicViews[classYear as ClassYear];
      const { data, error } = await adminClient
        .from(viewName)
        .select("subject, topic")
        .not("subject", "is", null)
        .order("subject", { ascending: true })
        .order("topic", { ascending: true });

      if (error) {
        console.error("quiz-utilities metadata error:", error);
        return json({ error: "Failed to load quiz metadata" }, 500);
      }

      const metadata: Record<string, Set<string>> = {};
      for (const row of data || []) {
        const rowSubject = row.subject?.trim();
        const rowTopic = row.topic?.trim();
        if (!rowSubject || !rowTopic) continue;

        if (!metadata[rowSubject]) {
          metadata[rowSubject] = new Set<string>();
        }
        metadata[rowSubject].add(rowTopic);
      }

      const serialized = Object.fromEntries(
        Object.entries(metadata).map(([key, value]) => [key, [...value].sort()])
      );

      return json({ metadata: serialized });
    }

    const normalizedSubject = typeof subject === "string" ? subject.trim() : "";
    const normalizedTopics = Array.isArray(topics)
      ? topics.filter((topic) => typeof topic === "string" && topic.trim()).map((topic) => topic.trim())
      : [];

    if (!normalizedSubject) {
      return json({ error: "Subject is required" }, 400);
    }

    // The caller may name a lower limit. A number is clamped to 1..60; anything else
    // (absent, text, not finite) leaves the maximum in place.
    const askedLimit = typeof limit === "number" && Number.isFinite(limit) ? Math.trunc(limit) : MAX_COUNT_ANSWER;
    const answerLimit = Math.min(Math.max(askedLimit, 1), MAX_COUNT_ANSWER);

    let query = adminClient
      .from(tableName)
      .select("id", { count: "exact", head: true })
      .eq("subject", normalizedSubject);

    if (normalizedTopics.length > 0) {
      query = query.in("topic", normalizedTopics);
    }

    const { count, error } = await query;

    if (error) {
      console.error("quiz-utilities count error:", error);
      return json({ error: "Failed to count questions" }, 500);
    }

    return json({ count: Math.min(count || 0, answerLimit) });
  } catch (error) {
    console.error("quiz-utilities error:", error);
    return json({ error: "Internal server error" }, 500);
  }
});
