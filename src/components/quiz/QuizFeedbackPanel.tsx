import { CheckCircle2, XCircle } from "lucide-react";

interface QuizFeedbackPanelProps {
  isCorrect: boolean;
  explanation: string;
}

export function QuizFeedbackPanel({ isCorrect, explanation }: QuizFeedbackPanelProps) {
  return (
    <div
      className={`p-4 rounded-lg mb-6 animate-fade-in ${
        isCorrect
          ? "bg-green-50 dark:bg-green-900/20 border-2 border-green-200 dark:border-green-800"
          : "bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800"
      }`}
    >
      <div className="flex items-start gap-3">
        {isCorrect ? (
          <CheckCircle2 className="w-6 h-6 text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0" />
        ) : (
          <XCircle className="w-6 h-6 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
        )}
        <div>
          <p className="font-semibold mb-1">{isCorrect ? "Correct! 🎉" : "Incorrect"}</p>
          <p className="text-sm text-foreground/80">{explanation}</p>
        </div>
      </div>
    </div>
  );
}
