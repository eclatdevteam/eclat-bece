import { useState, useEffect, useCallback } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  startQuizSession,
  completeQuizSession,
  abandonQuizSessionServer,
  isDailyChallengeError,
  getPracticeBank,
  saveAssignmentReport,
  type SanitizedQuizQuestion,
  type PracticeBankQuestion,
} from "@/services/quizSession";
import { submitDuelTurn } from "@/services/gamification/arenaService";
import type { GamificationSessionOutcome } from "@/services/gamification/gamificationService";
import type { BadgeDefinition } from "@/services/gamification/badgeEngine";
import { getDailyChallengeCountdown } from "@/services/gamification/dailyChallengeEngine";
import { toast } from "sonner";
import type { DuelOutcomeState, QuizQuestion } from "./types";

interface UseQuizSessionParams {
  user: User | null;
  navigate: NavigateFunction;
  subject: string | null;
  topic: string | null;
  assignmentId: string | null;
  isReviewMode: boolean;
  isDailyChallenge: boolean;
  duelId: string | null;
  isDuel: boolean;
  questions: QuizQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<QuizQuestion[]>>;
  quizSessionId: string | null;
  setQuizSessionId: React.Dispatch<React.SetStateAction<string | null>>;
  quizComplete: boolean;
  setQuizComplete: React.Dispatch<React.SetStateAction<boolean>>;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setAssignmentDuration: (d: number | null) => void;
  setTimeLeft: (t: number | null) => void;
  assignmentDuration: number | null;
  questionStartRef: React.MutableRefObject<number>;
  hydrateReviewAnswers: (answers: boolean[], responses: (number | null)[]) => void;
  resetAnswers: () => void;
}

export function useQuizSession({
  user,
  navigate,
  subject,
  topic,
  assignmentId,
  isReviewMode,
  isDailyChallenge,
  duelId,
  isDuel,
  questions,
  setQuestions,
  quizSessionId,
  setQuizSessionId,
  quizComplete,
  setQuizComplete,
  setLoading,
  setAssignmentDuration,
  setTimeLeft,
  assignmentDuration,
  questionStartRef,
  hydrateReviewAnswers,
  resetAnswers,
}: UseQuizSessionParams) {
  const [quizSubject, setQuizSubject] = useState(subject || "Mixed Topics");

  const [gamificationOutcome, setGamificationOutcome] =
    useState<GamificationSessionOutcome | null>(null);
  const [duelOutcome, setDuelOutcome] = useState<DuelOutcomeState | null>(null);
  const [badgeModalOpen, setBadgeModalOpen] = useState(false);
  const [unlockedBadges, setUnlockedBadges] = useState<BadgeDefinition[]>([]);

  const [dailyChallengeLocked, setDailyChallengeLocked] = useState(false);
  const [dailyChallengeCountdown, setDailyChallengeCountdown] = useState<string>("");

  // How long the child took on this assignment, counted by the database when the
  // work was handed in. Null for no assignment, or when none was recorded.
  const [timeTaken, setTimeTaken] = useState<number | null>(null);

  useEffect(() => {
    if (!isDailyChallenge) return;
    const updateCountdown = () => {
      const cd = getDailyChallengeCountdown();
      setDailyChallengeCountdown(cd.formattedCountdown);
    };
    updateCountdown();
    const interval = setInterval(updateCountdown, 30000);
    return () => clearInterval(interval);
  }, [isDailyChallenge]);

  const getSessionCacheKey = useCallback(() => {
    if (!user) return null;
    if (isDailyChallenge) {
      const todayUTC = new Date().toISOString().split("T")[0];
      return `eclat_daily_challenge_${user.id}_${todayUTC}`;
    }
    if (isDuel && duelId) {
      return `eclat_quiz_cache_${user.id}_duel_${duelId}`;
    }
    return `eclat_quiz_cache_${user.id}_${assignmentId || subject || "mixed"}_${topic || "all"}`;
  }, [user, assignmentId, subject, topic, isDailyChallenge, isDuel, duelId]);

  const clearSessionCache = useCallback(() => {
    const key = getSessionCacheKey();
    if (key) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // ignore storage failures
      }
    }
  }, [getSessionCacheKey]);

  const fetchQuestions = useCallback(
    async (forceFresh = false) => {
      if (!user) return;
      setLoading(true);

      try {
        if (isDailyChallenge) {
          const { data: studentRecord } = await supabase
            .from("students")
            .select("id, class_year")
            .eq("user_id", user.id)
            .maybeSingle();

          if (studentRecord?.id) {
            const todayUTC = new Date().toISOString().split("T")[0];
            const todayStart = `${todayUTC}T00:00:00.000Z`;
            let alreadyCompletedToday = false;

            const { data: gameProfile } = await supabase
              .from("student_gamification_profile")
              .select("last_daily_challenge_date")
              .eq("student_id", studentRecord.id)
              .maybeSingle();

            if (gameProfile?.last_daily_challenge_date === todayUTC) {
              alreadyCompletedToday = true;
            }

            if (!alreadyCompletedToday) {
              const { data: todayLedger } = await supabase
                .from("student_points_ledger")
                .select("id")
                .eq("student_id", studentRecord.id)
                .eq("source_type", "daily_challenge")
                .gte("created_at", todayStart)
                .limit(1);

              if (todayLedger && todayLedger.length > 0) {
                alreadyCompletedToday = true;
              }
            }

            if (!alreadyCompletedToday) {
              const { data: todayDailyResults } = await supabase
                .from("quiz_results")
                .select("id")
                .eq("student_id", studentRecord.id)
                .eq("subject", "Daily Challenge")
                .gte("completed_at", todayStart)
                .limit(1);

              if (todayDailyResults && todayDailyResults.length > 0) {
                alreadyCompletedToday = true;
              }
            }

            if (alreadyCompletedToday) {
              await supabase
                .from("student_gamification_profile")
                .update({ last_daily_challenge_date: todayUTC })
                .eq("student_id", studentRecord.id);

              clearSessionCache();
              const countdown = getDailyChallengeCountdown();
              setDailyChallengeLocked(true);
              setDailyChallengeCountdown(countdown.formattedCountdown);
              setLoading(false);
              return;
            }
          }
        }

        let fetchSubject = isDailyChallenge ? null : subject;
        let fetchTopics: string[] = isDailyChallenge || !topic ? [] : [topic];
        let fetchLimit = 10;
        let classYear = "";

        if (assignmentId) {
          const { data: assignment, error: assignError } = await supabase
            .from("practice_assignments")
            .select(
              "subject, topics, num_questions, duration, questions_snapshot, status, minutes_taken, student:students(class_year)"
            )
            .eq("id", assignmentId)
            .single();

          if (assignError || !assignment) {
            toast.error("Failed to load assignment details");
            navigate("/dashboard/student");
            return;
          }

          // Set for a report opened again; a first attempt fills it in when it is handed in.
          setTimeTaken(assignment.minutes_taken ?? null);

          if (assignment.duration) {
            setAssignmentDuration(assignment.duration);
            if (!isReviewMode) {
              setTimeLeft(assignment.duration * 60);
            }
          }

          // An assignment has one attempt; the database refuses a second. So a
          // completed assignment opens as its report, however it was opened.
          if (assignment.status === "completed") {
            if (!isReviewMode) {
              navigate(`/quiz?assignmentId=${assignmentId}&review=true`, { replace: true });
              return;
            }
            if (!assignment.questions_snapshot) {
              // Completed before reports were kept.
              setLoading(false);
              toast.info("This assignment has no report to review.");
              navigate("/dashboard/student/assignments");
              return;
            }
          }

          if (isReviewMode && assignment.questions_snapshot) {
            const snap = assignment.questions_snapshot as unknown as {
              questions?: Array<Record<string, unknown>>;
              answers?: (boolean | null)[];
              userResponses?: (number | null)[];
            };
            if (snap.questions && snap.questions.length > 0) {
              const sortedQuestions = [...snap.questions].sort((a, b) => {
                const orderA = Number(a.question_number ?? a.original_order ?? 0);
                const orderB = Number(b.question_number ?? b.original_order ?? 0);
                return orderA - orderB;
              });

              const sortedAnswers = sortedQuestions.map((q, i) =>
                q.isCorrect !== undefined ? Boolean(q.isCorrect) : Boolean(snap.answers?.[i] ?? false)
              );
              const sortedResponses = sortedQuestions.map((q, i) =>
                q.userResponse !== undefined
                  ? (q.userResponse as number | null)
                  : (snap.userResponses?.[i] ?? null)
              );

              setQuestions(sortedQuestions as unknown as QuizQuestion[]);
              hydrateReviewAnswers(sortedAnswers, sortedResponses);
              setQuizSubject(assignment.subject || "Practice Assignment");
              setQuizComplete(true);
              setLoading(false);
              return;
            }
          }

          fetchSubject = assignment.subject;
          fetchTopics = assignment.topics;
          fetchLimit = assignment.num_questions;
          classYear = (assignment.student as { class_year?: string } | null)?.class_year || "";
        }

        let duelQuestionIds: string[] = [];
        if (duelId) {
          const { data: studentRecord } = await supabase
            .from("students")
            .select("id, class_year")
            .eq("user_id", user.id)
            .maybeSingle();

          if (!studentRecord) {
            toast.error("Student record not found");
            navigate("/dashboard/student");
            return;
          }
          classYear = studentRecord.class_year;

          const { data: duelData, error: duelErr } = await supabase
            .from("arena_challenges")
            .select(
              "id, subject, topic, max_time_seconds, question_ids, status, challenger_id, opponent_id, challenger_score, opponent_score"
            )
            .eq("id", duelId)
            .maybeSingle();

          if (duelErr || !duelData) {
            toast.error("Duel challenge not found");
            navigate("/dashboard/student/duel-of-minds");
            return;
          }

          const isChallenger = studentRecord.id === duelData.challenger_id;
          const isOpponent = studentRecord.id === duelData.opponent_id;

          if (!isChallenger && !isOpponent) {
            toast.error("You are not a participant in this duel");
            navigate("/dashboard/student/duel-of-minds");
            return;
          }

          const myScore = isChallenger ? duelData.challenger_score : duelData.opponent_score;

          if (duelData.status === "completed" || myScore !== null) {
            toast.info("You have already completed your turn for this duel.");
            navigate("/dashboard/student/duel-of-minds");
            return;
          }

          if (duelData.status === "expired" || duelData.status === "declined") {
            toast.error("This duel challenge is no longer active");
            navigate("/dashboard/student/duel-of-minds");
            return;
          }

          fetchSubject = duelData.subject;
          setQuizSubject(`Duel: ${duelData.subject}`);
          if (duelData.max_time_seconds) {
            const mins = Math.max(1, Math.round(duelData.max_time_seconds / 60));
            setAssignmentDuration(mins);
            setTimeLeft(duelData.max_time_seconds);
          }
          if (Array.isArray(duelData.question_ids) && duelData.question_ids.length > 0) {
            duelQuestionIds = duelData.question_ids;
            fetchLimit = duelData.question_ids.length;
          }
        }

        const cacheKey = getSessionCacheKey();
        if (!forceFresh && cacheKey) {
          try {
            const cached = sessionStorage.getItem(cacheKey);
            if (cached) {
              const parsed = JSON.parse(cached);
              if (
                parsed &&
                Array.isArray(parsed.questions) &&
                parsed.questions.length > 0 &&
                parsed.sessionId
              ) {
                setQuestions(parsed.questions);
                setQuizSessionId(parsed.sessionId);
                setQuizSubject(parsed.questions[0]?.subject || subject || "Mixed Topics");
                setLoading(false);
                questionStartRef.current = Date.now();
                return;
              }
            }
          } catch (cacheErr) {
            console.warn("Could not read quiz cache from sessionStorage:", cacheErr);
          }
        }

        if (!classYear) {
          const { data: studentData } = await supabase
            .from("students")
            .select("class_year")
            .eq("user_id", user.id)
            .maybeSingle();

          if (!studentData?.class_year) {
            toast.error("Unable to determine your class year");
            navigate("/dashboard/student");
            return;
          }
          classYear = studentData.class_year;
        }

        // Sanitized bank read via RPC (audit phase 3): ids only need to come
        // back for selection; the answer key never reaches the browser.
        // For Daily Challenge, request exactly fetchLimit (10) so the RPC's
        // round-robin subject stratification covers every cohort subject
        // without over-fetching 500 questions and discarding 490.
        let bankQuestions: PracticeBankQuestion[];
        try {
          bankQuestions = await getPracticeBank({
            classYear: classYear === "year_6" ? "year_6" : "year_9",
            subject: duelQuestionIds.length > 0 ? null : fetchSubject || null,
            topics:
              duelQuestionIds.length > 0 ? null : fetchTopics.length > 0 ? fetchTopics : null,
            questionIds: duelQuestionIds.length > 0 ? duelQuestionIds : null,
            limit: isDailyChallenge ? fetchLimit : 500,
          });
        } catch (bankErr) {
          console.error("Error fetching question ids:", bankErr);
          toast.error("Failed to load questions");
          navigate("/dashboard/student");
          return;
        }

        setQuizSubject(fetchSubject || "Mixed Topics");

        if (bankQuestions.length === 0) {
          toast.error("No questions available for this selection");
          navigate("/dashboard/student");
          return;
        }

        let selectedIds: string[];
        if (duelQuestionIds.length > 0) {
          selectedIds = duelQuestionIds;
        } else {
          const shuffled = [...bankQuestions].sort(() => Math.random() - 0.5);
          selectedIds = shuffled
            .slice(0, Math.min(fetchLimit, shuffled.length))
            .map((q) => q.id);
        }

        let sessionId: string;
        let rpcQuestions: SanitizedQuizQuestion[];
        try {
          const started = await startQuizSession({
            mode: isDailyChallenge ? "daily_challenge" : isDuel ? "duel" : "practice",
            questionIds: selectedIds,
            subject: isDailyChallenge ? "Daily Challenge" : fetchSubject || subject || null,
            topic: isDailyChallenge ? "Daily Sprint" : topic || null,
            assignmentId: assignmentId || null,
            arenaChallengeId: duelId || null,
          });
          sessionId = started.sessionId;
          rpcQuestions = started.questions;
        } catch (sessionErr) {
          if (isDailyChallengeError(sessionErr)) {
            setDailyChallengeLocked(true);
            const cd = getDailyChallengeCountdown();
            setDailyChallengeCountdown(cd.formattedCountdown);
            setLoading(false);
            return;
          }
          throw sessionErr;
        }
        setQuizSessionId(sessionId);

        const questionsWithOptions: QuizQuestion[] = (rpcQuestions || []).map((q) => ({
          id: q.id,
          question: q.question_text,
          options: (q.options || []).map((opt) => ({
            text: opt.text,
            image_url: opt.image_url || null,
          })),
          correctAnswer: -1,
          explanation: "",
          subject: q.subject,
          topic: q.topic || undefined,
          difficulty: (q.difficulty as QuizQuestion["difficulty"]) || "medium",
          passage: q.passage || null,
          image_url: q.image_url || null,
        }));

        setQuestions(questionsWithOptions);
        questionStartRef.current = Date.now();

        if (cacheKey) {
          try {
            sessionStorage.setItem(
              cacheKey,
              JSON.stringify({ sessionId, questions: questionsWithOptions })
            );
          } catch (cacheErr) {
            console.warn("Could not cache quiz session:", cacheErr);
          }
        }
      } catch (error) {
        console.error("Error:", error);
        toast.error("An error occurred while loading questions");
        navigate("/dashboard/student");
      } finally {
        setLoading(false);
      }
    },
    [
      user,
      subject,
      topic,
      assignmentId,
      navigate,
      isReviewMode,
      isDailyChallenge,
      isDuel,
      duelId,
      getSessionCacheKey,
      clearSessionCache,
      setAssignmentDuration,
      setTimeLeft,
      setQuestions,
      setQuizSessionId,
      setQuizComplete,
      setLoading,
      questionStartRef,
      hydrateReviewAnswers,
    ]
  );

  useEffect(() => {
    void fetchQuestions(false);
  }, [fetchQuestions]);

  const saveQuizResults = useCallback(
    async (
      finalScore: number,
      finalAnswers: boolean[],
      finalResponses: (number | null)[]
    ) => {
      if (!user) return;
      if (!quizSessionId) {
        console.error("No active quiz session");
        return;
      }

      const percentage =
        questions.length > 0 ? Math.round((finalScore / questions.length) * 100) : 0;

      try {
        const answerKey: Record<
          string,
          { is_correct: boolean; correct_index: number | null }
        > = {};
        let sessionCompleted = false;
        try {
          const outcome = await completeQuizSession(quizSessionId);
          for (const entry of outcome.questionAnswerKey ?? []) {
            answerKey[entry.question_id] = {
              is_correct: entry.is_correct,
              correct_index: entry.correct_index,
            };
          }
          setQuestions((prev) =>
            prev.map((q) =>
              answerKey[q.id]
                ? { ...q, correctAnswer: answerKey[q.id].correct_index ?? -1 }
                : q
            )
          );

          setGamificationOutcome(outcome);
          if (outcome.unlockedBadges && outcome.unlockedBadges.length > 0) {
            setUnlockedBadges(outcome.unlockedBadges);
            setBadgeModalOpen(true);
          }

          if (isDailyChallenge) {
            clearSessionCache();
            const cd = getDailyChallengeCountdown();
            setDailyChallengeCountdown(cd.formattedCountdown);
          }
          sessionCompleted = true;
        } catch (gameErr) {
          console.error("Error completing quiz session:", gameErr);
          toast.error(
            "Your session was saved but scoring failed. Please contact support if points are missing."
          );
        }

        if (duelId && quizSessionId) {
          try {
            const res = await submitDuelTurn({
              challengeId: duelId,
              sessionId: quizSessionId,
            });
            setDuelOutcome(res);
          } catch (dErr) {
            console.warn("Error submitting duel turn:", dErr);
          }
        }

        // The report of the assignment. The database replaces every result in it,
        // right or wrong, the answer given, the score, the completion time, with
        // what it graded, and keeps only the text to show from here.
        if (assignmentId && sessionCompleted) {
          const questionsSnapshot = {
            questions: questions.map((q, idx) => ({
              id: q.id,
              question_number: idx + 1,
              original_order: idx + 1,
              question: q.question,
              options: q.options,
              correctAnswer: answerKey[q.id]?.correct_index ?? q.correctAnswer,
              userResponse: finalResponses[idx] !== undefined ? finalResponses[idx] : null,
              isCorrect: finalAnswers[idx] !== undefined ? finalAnswers[idx] : false,
              explanation: q.explanation,
              subject: q.subject,
              image_url: q.image_url || null,
              passage: q.passage || null,
            })),
            userResponses: finalResponses,
            answers: finalAnswers,
            score: percentage,
            totalQuestions: questions.length,
            durationMinutes: assignmentDuration,
            completedAt: new Date().toISOString(),
          };

          try {
            await saveAssignmentReport(assignmentId, questionsSnapshot);
          } catch (reportError) {
            console.error("Could not store the assignment report:", reportError);
            toast.error(
              "Your score was saved, but the report of this assignment could not be stored."
            );
          }

          // The database counted how long the child took when it graded the work.
          const { data: timed } = await supabase
            .from("practice_assignments")
            .select("minutes_taken")
            .eq("id", assignmentId)
            .maybeSingle();
          setTimeTaken(timed?.minutes_taken ?? null);
        }

        clearSessionCache();
        if (sessionCompleted) {
          toast.success("Quiz results saved! 🎉");
        }
      } catch (error) {
        console.error("Error:", error);
      }
    },
    [
      user,
      quizSessionId,
      questions,
      isDailyChallenge,
      clearSessionCache,
      duelId,
      assignmentId,
      assignmentDuration,
      setQuestions,
    ]
  );

  const handleRetrySameQuestions = useCallback(async () => {
    if (isDailyChallenge || isDuel) {
      toast.error(
        isDuel
          ? "Arena duels cannot be retaken."
          : "Daily Challenge can only be completed once per day."
      );
      return;
    }
    if (assignmentId) {
      toast.error("An assignment has one attempt. Ask your parent to assign a new one.");
      return;
    }
    try {
      const restarted = await startQuizSession({
        mode: "practice",
        questionIds: questions.map((q) => q.id),
        subject: quizSubject || subject || null,
        topic: topic || null,
        assignmentId: assignmentId || null,
      });
      setQuizSessionId(restarted.sessionId);
    } catch (err) {
      console.error("Could not restart quiz session:", err);
      toast.error("Could not restart the quiz. Please try again.");
      return;
    }
    resetAnswers();
    setQuizComplete(false);
    if (assignmentDuration) {
      setTimeLeft(assignmentDuration * 60);
    }
  }, [
    isDailyChallenge,
    isDuel,
    questions,
    quizSubject,
    subject,
    topic,
    assignmentId,
    resetAnswers,
    setQuizSessionId,
    setQuizComplete,
    assignmentDuration,
    setTimeLeft,
  ]);

  const handlePracticeNewQuestions = useCallback(() => {
    if (isDailyChallenge || isDuel) {
      toast.error(
        isDuel
          ? "Arena duels cannot be retaken."
          : "Daily Challenge can only be completed once per day."
      );
      return;
    }
    if (assignmentId) {
      toast.error("An assignment has one attempt. Ask your parent to assign a new one.");
      return;
    }
    if (quizSessionId && !quizComplete) {
      void abandonQuizSessionServer(quizSessionId);
    }
    clearSessionCache();
    resetAnswers();
    setQuizComplete(false);
    void fetchQuestions(true);
  }, [
    isDailyChallenge,
    isDuel,
    assignmentId,
    quizSessionId,
    quizComplete,
    clearSessionCache,
    resetAnswers,
    setQuizComplete,
    fetchQuestions,
  ]);

  const handleBackToDashboard = useCallback(() => {
    if (quizSessionId && !quizComplete && !isReviewMode) {
      void abandonQuizSessionServer(quizSessionId);
    }
    clearSessionCache();
    navigate("/dashboard/student");
  }, [quizSessionId, quizComplete, isReviewMode, clearSessionCache, navigate]);

  return {
    quizSubject,
    gamificationOutcome,
    duelOutcome,
    badgeModalOpen,
    setBadgeModalOpen,
    unlockedBadges,
    dailyChallengeLocked,
    dailyChallengeCountdown,
    timeTaken,
    clearSessionCache,
    saveQuizResults,
    handleRetrySameQuestions,
    handlePracticeNewQuestions,
    handleBackToDashboard,
  };
}
