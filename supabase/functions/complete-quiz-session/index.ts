import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.76.1";

// Shared domain engines — the same TypeScript sources the client UI imports,
// so the scoring rules can no longer drift between client and server.
import { calculateSessionPoints } from "../_shared/gamification/pointsEngine.ts";
import { updateTopicMastery } from "../_shared/gamification/masteryEngine.ts";
import { evaluateDailyStreak } from "../_shared/gamification/streakEngine.ts";
import { evaluateDailyChallenge } from "../_shared/gamification/dailyChallengeEngine.ts";
import { calculateStudentLevel } from "../_shared/gamification/levelEngine.ts";
import { evaluateBadgesToUnlock } from "../_shared/gamification/badgeEngine.ts";
import { evaluateCertificatesToAward } from "../_shared/gamification/certificateEngine.ts";
import { corsHeaders, preflight } from "../_shared/cors.ts";

import {
  evaluateQuestionAttemptAntiGaming,
  applyDailySpeedBonusCap,
} from "../_shared/gamification/antiGamingEngine.ts";
import type {
  SessionQuestionInput,
  TopicMasteryState,
  StreakState,
  StudentLevelInfo,
  DailyChallengeResult,
} from "../_shared/gamification/types.ts";


// Per-request CORS headers (set at the top of the handler below).
let cors: Record<string, string> = {};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });

interface AnswerRow {
  question_id: string;
  selected_index: number | null;
  is_correct: boolean;
  graded: boolean;
  time_spent_ms: number;
}

serve(async (req) => {
  cors = corsHeaders(req);

  if (req.method === "OPTIONS") {
    return preflight(req);
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("authorization") || "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return json({ error: "Unauthorized" }, 401);
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data: userData, error: userErr } = await userClient.auth.getUser(
      authHeader.replace(/^Bearer\s+/i, "").trim()
    );
    if (userErr || !userData.user) {
      return json({ error: "Unauthorized" }, 401);
    }
    const userId = userData.user.id;

    const { sessionId } = await req.json().catch(() => ({}) as { sessionId?: string });
    if (!sessionId) {
      return json({ error: "sessionId is required" }, 400);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // --- Load and authorize the session -----------------------------------
    const { data: session, error: sessionErr } = await admin
      .from("quiz_sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();
    if (sessionErr || !session) {
      return json({ error: "Session not found" }, 404);
    }

    const { data: student, error: studentErr } = await admin
      .from("students")
      .select("id, user_id, class_year, school_id")
      .eq("id", session.student_id)
      .maybeSingle();
    if (studentErr || !student) {
      return json({ error: "Student profile not found" }, 404);
    }
    if (student.user_id !== userId) {
      return json({ error: "Forbidden" }, 403);
    }
    if (session.status !== "in_progress") {
      return json({ error: "Session already completed" }, 409);
    }

    // --- Load graded answers + question metadata --------------------------
    const { data: answers, error: answersErr } = await admin
      .from("quiz_session_answers")
      .select("question_id, selected_index, is_correct, graded, time_spent_ms")
      .eq("session_id", sessionId);
    if (answersErr) throw answersErr;

    const answerRows = (answers ?? []) as AnswerRow[];
    if (answerRows.length === 0) {
      return json({ error: "Session has no recorded answers" }, 400);
    }

    const questionIds = answerRows.map((a) => a.question_id);
    const isYear6 = await admin
      .from("quiz_questions_year6")
      .select("id, difficulty, topic")
      .in("id", questionIds);
    const isYear9 = await admin
      .from("quiz_questions_year9")
      .select("id, difficulty, topic")
      .in("id", questionIds);
    if (isYear6.error || isYear9.error) throw isYear6.error ?? isYear9.error;

    const metaById = new Map<string, { difficulty: string; topic: string | null }>();
    for (const q of isYear6.data ?? []) metaById.set(q.id, q);
    for (const q of isYear9.data ?? []) metaById.set(q.id, q);

    const todayUTC = new Date().toISOString().split("T")[0];

    // --- Build session inputs with real per-question timing ---------------
    const sessionQuestions: SessionQuestionInput[] = answerRows.map((a) => {
      const meta = metaById.get(a.question_id);
      return {
        questionId: a.question_id,
        difficulty: (meta?.difficulty as SessionQuestionInput["difficulty"]) || "medium",
        isCorrect: a.is_correct,
        timeSpentSeconds: Math.max(0, a.time_spent_ms / 1000),
        expectedTimeSeconds: 60,
        isFocusArea: false,
        questionClassYear: student.class_year ?? undefined,
      };
    });

    // --- Points with per-question anti-gaming ---
    // Timings are SERVER-derived (submit_quiz_answer computes time_spent_ms
    // from wall-clock deltas between recorded answers — audit phase 5,
    // finding 2.6). Client-reported ms is no longer stored or trusted.
    const evaluatedQuestions = sessionQuestions.map((q) => {
      const agEval = evaluateQuestionAttemptAntiGaming({
        timeSpentSeconds: q.timeSpentSeconds,
        questionClassYear: q.questionClassYear,
      });
      return {
        ...q,
        antiGamingMultiplier: agEval.epMultiplier,
        antiGamingFlag: agEval.flaggedReason,
      };
    });

    const pointResult = calculateSessionPoints(
      evaluatedQuestions,
      false // dedicated focus sessions are not exercised by the current UI
    );

    let netSessionEP = pointResult.totalEP;
    const subject = session.subject || "Mixed Topics";
    const topic = session.topic || "General";

    // --- Enforce daily speed bonus cap against the ledger -----------------
    if (pointResult.speedBonus > 0) {
      const todayStart = `${todayUTC}T00:00:00.000Z`;
      const { data: todaySpeedRows } = await admin
        .from("student_points_ledger")
        .select("amount")
        .eq("student_id", student.id)
        .eq("source_type", "speed_bonus")
        .gte("created_at", todayStart);
      const speedEarnedToday = (todaySpeedRows ?? []).reduce(
        (acc: number, row: { amount: number }) => acc + Number(row.amount || 0),
        0
      );
      const allowedSpeed = applyDailySpeedBonusCap(speedEarnedToday, pointResult.speedBonus);
      if (allowedSpeed < pointResult.speedBonus) {
        const deduction = pointResult.speedBonus - allowedSpeed;
        pointResult.speedBonus = allowedSpeed;
        pointResult.totalEP -= deduction;
        const speedItem = pointResult.breakdown.find((b) => b.category === "speed_bonus");
        if (speedItem) speedItem.amount = allowedSpeed;
      }
      netSessionEP = pointResult.totalEP;
    }

    // The rows of the ledger: the breakdown's first, then the rewards added below.
    // Without the type, the first rows would give the list a shape the later ones do not fit.
    const ledgerEntries: Array<{
      student_id: string;
      amount: number;
      source_type: string;
      reference_id: string | null;
      metadata: Record<string, unknown>;
    }> = pointResult.breakdown.map((item) => ({
      student_id: student.id,
      amount: item.amount,
      source_type: item.category,
      reference_id: null,
      metadata: {
        label: item.label,
        description: item.description,
        subject,
        topic,
      },
    }));

    // --- Daily challenge reward (server-side eligibility) -----------------
    let dailyChallengeOutcome: DailyChallengeResult | undefined;
    if (session.mode === "daily_challenge") {
      dailyChallengeOutcome = evaluateDailyChallenge({
        completedQuestions: answerRows.length,
        scorePercentage: pointResult.accuracyPercentage,
        alreadyCompletedToday: false, // start_quiz_session already gated this
      });
      if (dailyChallengeOutcome.eligible && dailyChallengeOutcome.totalEP > 0) {
        netSessionEP += dailyChallengeOutcome.totalEP;
        ledgerEntries.push({
          student_id: student.id,
          amount: dailyChallengeOutcome.totalEP,
          source_type: "daily_challenge",
          reference_id: null,
          metadata: {
            label: "Daily Challenge Reward",
            description: dailyChallengeOutcome.reason,
          },
        });
      }
    }

    // --- Streak ------------------------------------------------------------
    const { data: profile } = await admin
      .from("student_gamification_profile")
      .select("*")
      .eq("student_id", student.id)
      .maybeSingle();

    const streakEval = evaluateDailyStreak({
      currentState: {
        currentStreak: Number(profile?.streak_count || 0),
        longestStreak: Number(profile?.longest_streak || 0),
        lastQualifyingDate: profile?.last_qualifying_date || null,
        streakShields: Number(profile?.streak_shields || 0),
      } as StreakState,
      dateUTC: todayUTC,
      questionsAnsweredToday: answerRows.length,
      dailyChallengeCompletedToday: dailyChallengeOutcome?.eligible,
    });
    if (streakEval.streakBonusEP > 0) {
      netSessionEP += streakEval.streakBonusEP;
      ledgerEntries.push({
        student_id: student.id,
        amount: streakEval.streakBonusEP,
        source_type: "streak_bonus",
        reference_id: null,
        metadata: {
          label: `Streak Milestone (${streakEval.milestoneClassification || `Day ${streakEval.newState.currentStreak}`})`,
          streakDay: streakEval.newState.currentStreak,
        },
      });
    }

    // --- Topic mastery (single-topic practice only) ------------------------
    let masteryOutcome: Record<string, unknown> | undefined;
    if (session.topic && session.mode !== "daily_challenge") {
      const { data: existingMastery } = await admin
        .from("student_topic_mastery")
        .select("*")
        .eq("student_id", student.id)
        .eq("subject", subject)
        .eq("topic", topic)
        .maybeSingle();

      const topicState: TopicMasteryState = {
        subject,
        topic,
        rollingAnswers: (existingMastery?.rolling_answers as boolean[]) || [],
        rollingAccuracy: Number(existingMastery?.rolling_accuracy || 0),
        status: (existingMastery?.status as TopicMasteryState["status"]) || "developing",
        totalAttempted: Number(existingMastery?.total_attempted || 0),
      };

      const masteryEval = updateTopicMastery(topicState, sessionQuestions.map((q) => q.isCorrect));

      await admin.from("student_topic_mastery").upsert(
        {
          student_id: student.id,
          subject,
          topic,
          rolling_answers: masteryEval.updatedRollingAnswers,
          rolling_accuracy: masteryEval.newAccuracy,
          status: masteryEval.newStatus,
          total_attempted: topicState.totalAttempted + sessionQuestions.length,
          last_assessed_at: new Date().toISOString(),
        },
        { onConflict: "student_id,subject,topic" }
      );

      if (masteryEval.totalBonusEP > 0) {
        netSessionEP += masteryEval.totalBonusEP;
        ledgerEntries.push({
          student_id: student.id,
          amount: masteryEval.totalBonusEP,
          source_type: "milestone_bonus",
          reference_id: null,
          metadata: {
            label: "Mastery Transition Bonus",
            description: `Progressed from ${masteryEval.previousStatus} (${masteryEval.previousAccuracy}%) to ${masteryEval.newStatus} (${masteryEval.newAccuracy}%)`,
          },
        });
      }

      masteryOutcome = {
        previousStatus: masteryEval.previousStatus,
        newStatus: masteryEval.newStatus,
        previousAccuracy: masteryEval.previousAccuracy,
        newAccuracy: masteryEval.newAccuracy,
        totalBonusEP: masteryEval.totalBonusEP,
      };
    }

    // --- Badges -------------------------------------------------------------
    const { data: existingBadges } = await admin
      .from("student_badges")
      .select("badge_id")
      .eq("student_id", student.id);
    const earnedBadgeIds = (existingBadges ?? []).map((b: { badge_id: string }) => b.badge_id);
    const unlockedBadges = evaluateBadgesToUnlock(
      {
        totalSessionsCompleted: 1,
        currentStreak: streakEval.newState.currentStreak,
        sessionQuestionsCount: answerRows.length,
        sessionAccuracyPercent: pointResult.accuracyPercentage,
        distinctTopicsAttemptedCount: 1,
      },
      earnedBadgeIds
    );
    for (const badge of unlockedBadges) {
      netSessionEP += badge.rewardEP;
      await admin.from("student_badges").insert({
        student_id: student.id,
        badge_id: badge.id,
        tier: 1,
        metadata: { title: badge.title, rarity: badge.rarity, rewardEP: badge.rewardEP },
      });
      ledgerEntries.push({
        student_id: student.id,
        amount: badge.rewardEP,
        source_type: "badge_unlock",
        reference_id: null,
        metadata: { label: `Badge Unlocked: ${badge.title}`, badgeId: badge.id },
      });
    }

    // Level from the post-session lifetime total (engine-computed).
    const newLifetimeEP = Number(profile?.lifetime_ep || 0) + netSessionEP;
    const levelOutcome: StudentLevelInfo = calculateStudentLevel(newLifetimeEP);

    // --- Persist: ONE atomic RPC (audit phase 5, finding 2.7) --------------
    // finalize_quiz_session claims the session (status -> 'completing',
    // the double-complete guard), then writes quiz_results + ledger +
    // profile + cohort points + assignment completion + final status in a
    // single transaction. Any failure rolls back ALL of it — no more
    // half-awarded sessions.
    const finalizePayload = {
      netSessionEP,
      ledgerEntries: ledgerEntries.map((entry) => ({
        amount: entry.amount,
        source_type: entry.source_type,
        metadata: entry.metadata ?? null,
      })),
      profileUpdates: {
        current_level: levelOutcome.level,
        streak_count: streakEval.newState.currentStreak,
        longest_streak: streakEval.newState.longestStreak,
        last_qualifying_date: streakEval.newState.lastQualifyingDate,
        streak_shields: streakEval.newState.streakShields,
        ...(session.mode === "daily_challenge" || dailyChallengeOutcome?.eligible
          ? { last_daily_challenge_date: todayUTC }
          : {}),
      },
    };

    const { data: finalizeResult, error: finalizeErr } = await admin.rpc(
      "finalize_quiz_session",
      { p_session_id: sessionId, p_awards: finalizePayload }
    );
    if (finalizeErr) {
      // The RPC raises SESSION_ALREADY_COMPLETED for double submits —
      // surface it as a 409 instead of a 500.
      const alreadyCompleted = /SESSION_ALREADY_COMPLETED/.test(finalizeErr.message);
      return json(
        { error: alreadyCompleted ? "Session already completed" : finalizeErr.message },
        alreadyCompleted ? 409 : 500
      );
    }

    // quiz_results identity for the outcome payload + ledger references.
    const quizResultId = (finalizeResult as { quizResultId?: string } | null)?.quizResultId ?? null;
    const correctCount = sessionQuestions.filter((q) => q.isCorrect).length;
    const percentage =
      sessionQuestions.length > 0 ? Math.round((correctCount / sessionQuestions.length) * 100) : 0;

    // --- Notifications: best-effort, AFTER the transaction (non-critical) ---
    if (session.assignment_id && session.subject) {
      try {
        const { data: studentProfile } = await admin
          .from("profiles")
          .select("full_name")
          .eq("id", userId)
          .maybeSingle();
        const { data: assignment } = await admin
          .from("practice_assignments")
          .select("parent_id")
          .eq("id", session.assignment_id)
          .maybeSingle();
        if (assignment?.parent_id) {
          const { data: parentUser } = await admin
            .from("parents")
            .select("user_id")
            .eq("id", assignment.parent_id)
            .maybeSingle();
          if (parentUser?.user_id) {
            await admin.from("notifications").insert({
              user_id: parentUser.user_id,
              type: "assignment_completed",
              title: "Practice Completed",
              message: `${studentProfile?.full_name || "Your child"} completed a ${session.subject} practice task.`,
            });
          }
        }
      } catch (notifyErr) {
        console.warn("Assignment-completed notification failed (non-blocking):", notifyErr);
      }
    }

    // --- Certificates: best-effort, AFTER the transaction (non-critical) --
    // The rule is the shared engine's. The league tier does not move during a
    // session (only the weekly reset changes it), so the profile read above
    // holds the tier the student ends with. issue_certificate is for the
    // service role only and keeps the first certificate per student and title:
    // of the ones it answers for, those issued by this call are listed.
    const certificatesAwarded: Array<{ id: string; title: string }> = [];
    const certificatesToAward = evaluateCertificatesToAward({
      leagueTier: Number(profile?.current_league_tier || 1),
    });
    if (certificatesToAward.length > 0) {
      try {
        const { data: heldCertificates, error: heldErr } = await admin
          .from("student_certificates")
          .select("id")
          .eq("student_id", student.id)
          .in(
            "title",
            certificatesToAward.map((certificate) => certificate.title)
          );
        if (heldErr) throw heldErr;
        const heldIds = new Set(
          (heldCertificates ?? []).map((c: { id: string }) => c.id)
        );

        // What the certificate shows, as it stands on the day: a certificate is
        // a snapshot, so the name and the school are written on it.
        const { data: studentProfile, error: profileErr } = await admin
          .from("profiles")
          .select("full_name")
          .eq("id", userId)
          .maybeSingle();
        if (profileErr) throw profileErr;
        const { data: school, error: schoolErr } = student.school_id
          ? await admin
              .from("schools")
              .select("school_name")
              .eq("id", student.school_id)
              .maybeSingle()
          : { data: null, error: null };
        if (schoolErr) throw schoolErr;

        for (const certificate of certificatesToAward) {
          const { data: certificateId, error: certificateErr } = await admin.rpc(
            "issue_certificate",
            {
              p_student_id: student.id,
              p_certificate_type: certificate.certificateType,
              p_title: certificate.title,
              p_description: certificate.description,
              p_metadata: {
                student_name: studentProfile?.full_name || null,
                school_name: school?.school_name || "National Scholar",
                academic_year: `${new Date().getFullYear()} Academic Year`,
                honors_rank: certificate.honorsRank,
              },
            }
          );
          if (certificateErr) throw certificateErr;
          if (certificateId && !heldIds.has(certificateId)) {
            certificatesAwarded.push({ id: certificateId, title: certificate.title });
          }
        }
      } catch (certificateErr) {
        console.warn("Certificate issue failed (non-blocking):", certificateErr);
      }
    }

    // Per-question answer key so the client can build review snapshots without
    // ever having received the answers up front.
    const questionAnswerKey: Array<{ question_id: string; is_correct: boolean; correct_index: number | null }> = [];
    for (const answer of answerRows) {
      const year = metaById.has(answer.question_id)
        ? ((isYear6.data ?? []).some((q) => q.id === answer.question_id) ? "year_6" : "year_9")
        : null;
      let correctIndex: number | null = null;
      if (year) {
        const table = year === "year_6" ? "quiz_options_year6" : "quiz_options_year9";
        const { data: opts } = await admin
          .from(table)
          .select("id, is_correct, display_order")
          .eq("question_id", answer.question_id)
          .order("display_order", { ascending: true });
        if (opts) {
          const idx = opts.findIndex((o: { is_correct: boolean }) => o.is_correct);
          correctIndex = idx >= 0 ? idx : null;
        }
      }
      questionAnswerKey.push({
        question_id: answer.question_id,
        is_correct: answer.is_correct,
        correct_index: correctIndex,
      });
    }

    return json({
      outcome: {
        quizResultId,
        pointResult,
        masteryOutcome,
        streakOutcome: {
          currentStreak: streakEval.newState.currentStreak,
          streakIncremented: streakEval.streakIncremented,
          streakPreservedByShield: streakEval.streakPreservedByShield,
          milestoneBonusEP: streakEval.streakBonusEP,
        },
        dailyChallengeOutcome,
        levelOutcome,
        unlockedBadges,
        certificatesAwarded,
        questionAnswerKey,
      },
    });
  } catch (err) {
    console.error("complete-quiz-session error:", err);
    return json({ error: err instanceof Error ? err.message : "Internal error" }, 500);
  }
});
