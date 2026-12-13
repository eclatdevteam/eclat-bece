import { useState, useRef, useCallback } from "react";
import { submitQuizAnswer } from "@/services/quizSession";
import { toast } from "sonner";
import type { QuizQuestion } from "./types";

interface UseQuizAnswersOptions {
  questions: QuizQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<QuizQuestion[]>>;
  quizSessionId: string | null;
  onComplete: (finalScore: number, finalAnswers: boolean[], finalResponses: (number | null)[]) => void;
}

export function useQuizAnswers({
  questions,
  setQuestions,
  quizSessionId,
  onComplete,
}: UseQuizAnswersOptions) {
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const [score, setScore] = useState(0);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [userResponses, setUserResponses] = useState<(number | null)[]>([]);
  const [grading, setGrading] = useState(false);
  const gradingRef = useRef(false);
  const questionStartRef = useRef<number>(Date.now());

  const handleAnswerSelect = useCallback(
    (index: number) => {
      if (!showFeedback) {
        setSelectedAnswer(index);
      }
    },
    [showFeedback]
  );

  const handleSubmitAnswer = useCallback(async () => {
    if (selectedAnswer === null || grading) return;
    if (!quizSessionId) {
      toast.error("Quiz session is not active. Please restart the quiz.");
      return;
    }

    const question = questions[currentQuestion];
    if (!question) return;

    setGrading(true);
    gradingRef.current = true;
    try {
      const timeSpentMs = Date.now() - questionStartRef.current;
      const result = await submitQuizAnswer(quizSessionId, question.id, selectedAnswer, timeSpentMs);

      setQuestions((prev) =>
        prev.map((q, idx) =>
          idx === currentQuestion
            ? {
                ...q,
                correctAnswer: result.correct_index ?? -1,
                explanation: result.explanation || "No explanation available.",
              }
            : q
        )
      );

      // The first answer to a question is the one that counts. When a submit is
      // a repeat, the server has kept that first answer and says so here.
      if (result.replayed) {
        setSelectedAnswer(result.selected_index);
        toast.info("Your first answer was kept.");
      }

      if (result.is_correct) {
        setScore((prev) => prev + 1);
      }
      setAnswers((prev) => [...prev, result.is_correct]);
      setUserResponses((prev) => [...prev, result.selected_index]);
      setShowFeedback(true);
    } catch (err) {
      console.error("Error submitting answer:", err);
      toast.error("Could not save your answer. Please try again.");
    } finally {
      setGrading(false);
      gradingRef.current = false;
    }
  }, [selectedAnswer, grading, quizSessionId, questions, currentQuestion, setQuestions]);

  const handleNext = useCallback(() => {
    if (currentQuestion < questions.length - 1) {
      setCurrentQuestion((prev) => prev + 1);
      setSelectedAnswer(null);
      setShowFeedback(false);
      questionStartRef.current = Date.now();
    } else {
      onComplete(score, answers, userResponses);
    }
  }, [currentQuestion, questions.length, onComplete, score, answers, userResponses]);

  const resetAnswers = useCallback(() => {
    setCurrentQuestion(0);
    setSelectedAnswer(null);
    setShowFeedback(false);
    setScore(0);
    setAnswers([]);
    setUserResponses([]);
    questionStartRef.current = Date.now();
  }, []);

  const hydrateReviewAnswers = useCallback(
    (reviewAnswers: boolean[], reviewResponses: (number | null)[]) => {
      setUserResponses(reviewResponses);
      setAnswers(reviewAnswers);
      setScore(reviewAnswers.filter(Boolean).length);
    },
    []
  );

  return {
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
  };
}
