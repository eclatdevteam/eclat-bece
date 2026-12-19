import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { submitQuizAnswer } from "@/services/quizSession";
import { useAuth } from "@/hooks/useAuth";
import { QuestionSnapshotDialog } from "@/components/quiz/QuestionSnapshotDialog";
import { BadgeUnlockModal } from "@/components/gamification/BadgeUnlockModal";
import type { QuizQuestion } from "@/components/quiz/types";
import { useQuizTimer } from "@/components/quiz/useQuizTimer";
import { useQuizAnswers } from "@/components/quiz/useQuizAnswers";
import { useQuizSession } from "@/components/quiz/useQuizSession";
import { QuizFlagDialog, useQuestionFlagging } from "@/components/quiz/QuizFlagDialog";
import { QuizQuestionView } from "@/components/quiz/QuizQuestionView";
import {
  DailyChallengeLockedView,
  QuizResultSummary,
} from "@/components/quiz/QuizResultSummary";

export default function QuizPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const subject = searchParams.get("subject");
  const topic = searchParams.get("topic");
  const assignmentId = searchParams.get("assignmentId");
  const isReviewMode = searchParams.get("review") === "true";
  const isDailyChallenge = searchParams.get("mode") === "daily_challenge";
  const duelId = searchParams.get("duelId");
  const isDuel = searchParams.get("mode") === "duel" || Boolean(duelId);

  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [quizSessionId, setQuizSessionId] = useState<string | null>(null);
  const [quizComplete, setQuizComplete] = useState(false);

  const [snapshotDialogOpen, setSnapshotDialogOpen] = useState(false);
  const [snapshotInitialIndex, setSnapshotInitialIndex] = useState(0);

  const saveResultsRef = useRef<
    (score: number, answers: boolean[], responses: (number | null)[]) => Promise<void>
  >(async () => {});

  const handleFinish = useCallback(
    (finalScore: number, finalAnswers: boolean[], finalResponses: (number | null)[]) => {
      void saveResultsRef.current(finalScore, finalAnswers, finalResponses);
      setQuizComplete(true);
    },
    []
  );

  const {
    currentQuestion,
    selectedAnswer,
    showFeedback,
    score,
    setScore,
    answers,
    setAnswers,
    userResponses,
    setUserResponses,
    grading,
    gradingRef,
    questionStartRef,
    handleAnswerSelect,
    handleSubmitAnswer,
    handleNext,
    resetAnswers,
    hydrateReviewAnswers,
  } = useQuizAnswers({
    questions,
    setQuestions,
    quizSessionId,
    onComplete: handleFinish,
  });

  const latestQuizState = useRef({
    currentQuestion,
    selectedAnswer,
    score,
    answers,
    userResponses,
    questions,
  });

  useEffect(() => {
    latestQuizState.current = {
      currentQuestion,
      selectedAnswer,
      score,
      answers,
      userResponses,
      questions,
    };
  }, [currentQuestion, selectedAnswer, score, answers, userResponses, questions]);

  const handleTimeExpired = useCallback(async () => {
    if (gradingRef.current) {
      setTimeout(() => {
        if (!quizComplete) void handleTimeExpired();
      }, 600);
      return;
    }

    const state = latestQuizState.current;
    const finalAnswers = [...state.answers];
    const finalResponses = [...state.userResponses];
    let finalScore = state.score;

    if (
      state.selectedAnswer !== null &&
      state.questions[state.currentQuestion] &&
      quizSessionId
    ) {
      const q = state.questions[state.currentQuestion];
      try {
        const res = await submitQuizAnswer(
          quizSessionId,
          q.id,
          state.selectedAnswer,
          Date.now() - questionStartRef.current
        );
        if (res.is_correct) finalScore += 1;
        finalAnswers.push(res.is_correct);
      } catch (gradeErr) {
        console.warn("Timeout grading failed, counting as incorrect:", gradeErr);
        finalAnswers.push(false);
      }
      finalResponses.push(state.selectedAnswer);
    }

    while (finalAnswers.length < state.questions.length) {
      finalAnswers.push(false);
      finalResponses.push(null);
    }

    setAnswers(finalAnswers);
    setUserResponses(finalResponses);
    setScore(finalScore);
    setQuizComplete(true);

    await saveResultsRef.current(finalScore, finalAnswers, finalResponses);
  }, [
    gradingRef,
    quizComplete,
    quizSessionId,
    questionStartRef,
    setAnswers,
    setUserResponses,
    setScore,
  ]);

  const { assignmentDuration, setAssignmentDuration, timeLeft, setTimeLeft } = useQuizTimer({
    quizComplete,
    loading,
    onExpire: handleTimeExpired,
  });

  const {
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
  } = useQuizSession({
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
  });

  useEffect(() => {
    saveResultsRef.current = saveQuizResults;
  }, [saveQuizResults]);

  const {
    flagDialogOpen,
    setFlagDialogOpen,
    flagReason,
    setFlagReason,
    flagDetails,
    setFlagDetails,
    flaggedQuestionIds,
    submittingFlag,
    openFlagDialog,
    submitFlag,
  } = useQuestionFlagging(user, topic);

  const currentQ = questions[currentQuestion];

  const flagDialog = (
    <QuizFlagDialog
      open={flagDialogOpen}
      onOpenChange={setFlagDialogOpen}
      reason={flagReason}
      onReasonChange={setFlagReason}
      details={flagDetails}
      onDetailsChange={setFlagDetails}
      submitting={submittingFlag}
      onSubmit={() => void submitFlag(currentQ)}
    />
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-primary mx-auto mb-4" />
          <p className="text-muted-foreground">Loading questions...</p>
        </div>
      </div>
    );
  }

  if (dailyChallengeLocked) {
    return (
      <DailyChallengeLockedView
        countdown={dailyChallengeCountdown}
        onNavigatePractice={() => navigate("/dashboard/student/practice")}
        onNavigateArena={() => navigate("/dashboard/student/arena")}
        onNavigateDashboard={() => navigate("/dashboard/student")}
      />
    );
  }

  if (quizComplete) {
    return (
      <QuizResultSummary
        score={score}
        totalQuestions={questions.length}
        answers={answers}
        assignmentDuration={assignmentDuration}
        timeTaken={timeTaken}
        duelOutcome={duelOutcome}
        gamificationOutcome={gamificationOutcome}
        isDailyChallenge={isDailyChallenge}
        isDuel={isDuel}
        isAssignment={Boolean(assignmentId)}
        dailyChallengeCountdown={dailyChallengeCountdown}
        onInspectQuestion={(index) => {
          setSnapshotInitialIndex(index);
          setSnapshotDialogOpen(true);
        }}
        onNavigatePractice={() => {
          clearSessionCache();
          navigate("/dashboard/student/practice");
        }}
        onNavigateArena={() => {
          clearSessionCache();
          navigate("/dashboard/student/duel-of-minds");
        }}
        onRetrySameQuestions={() => void handleRetrySameQuestions()}
        onPracticeNewQuestions={handlePracticeNewQuestions}
        onBackToDashboard={handleBackToDashboard}
      >
        <QuestionSnapshotDialog
          open={snapshotDialogOpen}
          onOpenChange={setSnapshotDialogOpen}
          questions={questions}
          userResponses={userResponses}
          answers={answers}
          initialIndex={snapshotInitialIndex}
          onFlagQuestion={(q) => openFlagDialog(q)}
          flaggedQuestionIds={flaggedQuestionIds}
          subjectName={quizSubject}
        />

        <BadgeUnlockModal
          badges={unlockedBadges}
          open={badgeModalOpen}
          onClose={() => setBadgeModalOpen(false)}
        />

        {flagDialog}
      </QuizResultSummary>
    );
  }

  return (
    <QuizQuestionView
      question={currentQ}
      currentQuestion={currentQuestion}
      totalQuestions={questions.length}
      quizSubject={quizSubject || subject || "Mixed Topics"}
      isDailyChallenge={isDailyChallenge}
      flaggedQuestionIds={flaggedQuestionIds}
      assignmentDuration={assignmentDuration}
      timeLeft={timeLeft}
      selectedAnswer={selectedAnswer}
      showFeedback={showFeedback}
      grading={grading}
      score={score}
      onBackToDashboard={handleBackToDashboard}
      onOpenFlagDialog={(q) => openFlagDialog(q)}
      onAnswerSelect={handleAnswerSelect}
      onSubmitAnswer={() => void handleSubmitAnswer()}
      onNext={handleNext}
      flagDialog={flagDialog}
    />
  );
}
