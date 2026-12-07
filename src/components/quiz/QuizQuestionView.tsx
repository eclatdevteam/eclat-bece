import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  XCircle,
  Trophy,
  ArrowLeft,
  ArrowRight,
  Loader2,
  Flag,
  Clock,
} from "lucide-react";
import { QuizFeedbackPanel } from "./QuizFeedbackPanel";
import type { QuizQuestion } from "./types";

interface QuizQuestionViewProps {
  question: QuizQuestion | undefined;
  currentQuestion: number;
  totalQuestions: number;
  quizSubject: string;
  isDailyChallenge: boolean;
  flaggedQuestionIds: string[];
  assignmentDuration: number | null;
  timeLeft: number | null;
  selectedAnswer: number | null;
  showFeedback: boolean;
  grading: boolean;
  score: number;
  onBackToDashboard: () => void;
  onOpenFlagDialog: (q: QuizQuestion) => void;
  onAnswerSelect: (index: number) => void;
  onSubmitAnswer: () => void;
  onNext: () => void;
  flagDialog: React.ReactNode;
}

export function QuizQuestionView({
  question,
  currentQuestion,
  totalQuestions,
  quizSubject,
  isDailyChallenge,
  flaggedQuestionIds,
  assignmentDuration,
  timeLeft,
  selectedAnswer,
  showFeedback,
  grading,
  score,
  onBackToDashboard,
  onOpenFlagDialog,
  onAnswerSelect,
  onSubmitAnswer,
  onNext,
  flagDialog,
}: QuizQuestionViewProps) {
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const progress = totalQuestions > 0 ? ((currentQuestion + 1) / totalQuestions) * 100 : 0;

  return (
    <div className="min-h-screen bg-background p-4 pt-20">
      <div className="max-w-3xl mx-auto">
        <div className="mb-6">
          <Button variant="ghost" onClick={onBackToDashboard} className="mb-4">
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to Dashboard
          </Button>

          <div className="flex justify-between items-center mb-2">
            <div className="flex items-center gap-2">
              {isDailyChallenge ? (
                <Badge className="bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black border-0 shadow-sm flex items-center gap-1.5 px-3 py-1">
                  <Trophy className="w-3.5 h-3.5" /> Daily Challenge
                </Badge>
              ) : (
                <Badge variant="secondary">{quizSubject || "Mixed Topics"}</Badge>
              )}
              {totalQuestions > 0 && question && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenFlagDialog(question)}
                  disabled={flaggedQuestionIds.includes(question.id)}
                  className={`h-7 px-2.5 text-xs flex items-center gap-1.5 font-semibold transition-all border rounded-full ${
                    flaggedQuestionIds.includes(question.id)
                      ? "text-green-600 bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-900/30"
                      : "text-red-600 bg-red-50 hover:bg-red-100 border-red-200 dark:text-red-400 dark:bg-red-950/20 dark:hover:bg-red-950/40 dark:border-red-900/30"
                  }`}
                >
                  <Flag
                    className={`h-3 w-3 ${
                      flaggedQuestionIds.includes(question.id) ? "" : "fill-current"
                    }`}
                  />
                  {flaggedQuestionIds.includes(question.id) ? "Flagged" : "Flag"}
                </Button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {assignmentDuration && timeLeft !== null && (
                <div
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black border transition-all ${
                    timeLeft < 120
                      ? "bg-rose-50 text-rose-600 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800 animate-pulse"
                      : timeLeft < 300
                        ? "bg-amber-50 text-amber-600 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800"
                        : "bg-primary/10 text-primary border-primary/20"
                  }`}
                  title={`Parent assigned time limit: ${assignmentDuration} minutes`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, "0")}
                  </span>
                  <span className="text-[10px] opacity-70 font-semibold hidden sm:inline">
                    remaining
                  </span>
                </div>
              )}

              <span className="text-sm text-muted-foreground font-medium">
                Question {currentQuestion + 1} of {totalQuestions}
              </span>
            </div>
          </div>
          <Progress value={progress} className="h-2" />
        </div>

        <Card className="p-8 animate-fade-in">
          {question?.passage && (
            <div className="mb-6 p-4 bg-muted rounded-lg border">
              <h3 className="font-semibold mb-2 text-sm text-primary">Read the passage below:</h3>
              {question.passage.title && (
                <h4 className="font-medium mb-2">{question.passage.title}</h4>
              )}
              <p className="text-sm leading-relaxed whitespace-pre-wrap">
                {question.passage.passage_text}
              </p>
            </div>
          )}

          <h2 className="text-2xl font-bold mb-6">{question?.question}</h2>

          {question?.image_url && (
            <div
              className="mb-6 max-w-lg mx-auto rounded-2xl border bg-muted/10 overflow-hidden shadow-sm cursor-zoom-in hover:shadow-md transition-shadow"
              onClick={() => setLightboxImage(question.image_url || null)}
            >
              <img
                src={question.image_url}
                alt="Question diagram"
                className="w-full max-h-[300px] object-contain mx-auto"
                loading="lazy"
              />
            </div>
          )}

          <div className="space-y-3 mb-6">
            {question?.options.map((option, index) => {
              const isSelected = selectedAnswer === index;
              const isCorrect = index === question.correctAnswer;
              const showCorrect = showFeedback && isCorrect;
              const showIncorrect = showFeedback && isSelected && !isCorrect;

              return (
                <button
                  key={index}
                  onClick={() => onAnswerSelect(index)}
                  disabled={showFeedback}
                  className={`w-full p-4 text-left rounded-lg border-2 transition-all ${
                    showCorrect
                      ? "border-green-500 bg-green-50 dark:bg-green-900/20"
                      : showIncorrect
                        ? "border-red-500 bg-red-50 dark:bg-red-900/20"
                        : isSelected
                          ? "border-primary bg-primary/10"
                          : "border-border hover:border-primary/50 hover:bg-muted/50"
                  } ${showFeedback ? "cursor-not-allowed" : "cursor-pointer"}`}
                >
                  <div className="flex flex-col gap-3">
                    {option.image_url && (
                      <div className="max-h-24 sm:max-h-32 w-auto overflow-hidden rounded-md border bg-muted/10 self-start">
                        <img
                          src={option.image_url}
                          alt={`Option ${index + 1}`}
                          className="max-h-24 sm:max-h-32 object-contain"
                          loading="lazy"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between w-full">
                      <span className="font-medium">{option.text}</span>
                      {showCorrect && <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />}
                      {showIncorrect && <XCircle className="w-5 h-5 text-red-600 shrink-0" />}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {showFeedback && question && (
            <QuizFeedbackPanel
              isCorrect={selectedAnswer === question.correctAnswer}
              explanation={question.explanation}
            />
          )}

          <div className="flex gap-3">
            {!showFeedback ? (
              <Button
                onClick={onSubmitAnswer}
                disabled={selectedAnswer === null || grading}
                className="w-full"
                size="lg"
              >
                {grading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking…
                  </>
                ) : (
                  "Submit Answer"
                )}
              </Button>
            ) : (
              <Button onClick={onNext} className="w-full" size="lg">
                {currentQuestion < totalQuestions - 1 ? (
                  <>
                    Next Question <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                ) : (
                  "View Results"
                )}
              </Button>
            )}
          </div>

          <div className="mt-6 pt-6 border-t flex justify-between text-sm text-muted-foreground">
            <span>
              Current Score: {score}/{currentQuestion + (showFeedback ? 1 : 0)}
            </span>
            <span>
              {Math.round(
                (score / Math.max(currentQuestion + (showFeedback ? 1 : 0), 1)) * 100
              )}
              % Accuracy
            </span>
          </div>
        </Card>
      </div>

      {flagDialog}

      {lightboxImage && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-md z-50 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setLightboxImage(null)}
        >
          <img
            src={lightboxImage}
            alt="Enlarged diagram"
            className="max-w-full max-h-[90vh] rounded-xl object-contain shadow-2xl border"
          />
        </div>
      )}
    </div>
  );
}
