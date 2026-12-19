import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  XCircle,
  Trophy,
  ArrowLeft,
  RotateCcw,
  Sparkles,
  Eye,
  Clock,
  Swords,
  Lock,
  Flame,
} from "lucide-react";
import { PointBreakdownLedger } from "@/components/gamification/PointBreakdownLedger";
import type { GamificationSessionOutcome } from "@/services/gamification/gamificationService";
import { getDailyChallengeCountdown } from "@/services/gamification/dailyChallengeEngine";
import type { DuelOutcomeState } from "./types";
import { describeTimeTaken } from "@/utils/timeTaken";

interface DailyChallengeLockedViewProps {
  countdown: string;
  onNavigatePractice: () => void;
  onNavigateArena: () => void;
  onNavigateDashboard: () => void;
}

export function DailyChallengeLockedView({
  countdown,
  onNavigatePractice,
  onNavigateArena,
  onNavigateDashboard,
}: DailyChallengeLockedViewProps) {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-xl p-6 sm:p-8 text-center animate-scale-in shadow-2xl border-amber-500/30 bg-gradient-to-b from-card via-card to-card/95">
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-transparent shadow-lg shadow-amber-500/10">
          <Lock className="h-10 w-10 text-amber-400" />
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-400 text-xs font-bold mb-3 uppercase tracking-wider">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Today&apos;s Challenge Completed
        </div>

        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-2 text-foreground">
          Daily Challenge Locked
        </h1>
        <p className="text-muted-foreground text-sm max-w-md mx-auto mb-6 leading-relaxed">
          You&apos;ve already completed your official Daily Challenge for today and claimed your rewards. Daily challenges are limited to a single attempt per day.
        </p>

        <div className="mb-6 rounded-xl border border-border/80 bg-muted/40 p-4 max-w-sm mx-auto">
          <div className="flex items-center justify-center gap-2 text-xs font-semibold text-muted-foreground mb-1">
            <Clock className="w-4 h-4 text-amber-400" />
            <span>NEXT SPRINT UNLOCKS IN</span>
          </div>
          <div className="text-2xl font-black font-mono tracking-wider text-amber-400">
            {countdown || getDailyChallengeCountdown().formattedCountdown}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Resets at 00:00 UTC</p>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              onClick={onNavigatePractice}
              className="w-full gap-2 font-bold h-11 bg-primary text-primary-foreground shadow-md"
              size="lg"
            >
              <Sparkles className="w-4 h-4" />
              Practice by Topic
            </Button>
            <Button
              onClick={onNavigateArena}
              variant="outline"
              className="w-full gap-2 font-bold h-11 border-purple-500/40 text-purple-400 hover:bg-purple-950/30"
              size="lg"
            >
              <Swords className="w-4 h-4 text-purple-400" />
              Duel of Minds
            </Button>
          </div>
          <Button
            onClick={onNavigateDashboard}
            variant="ghost"
            className="w-full font-semibold h-11"
            size="lg"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Return to Dashboard
          </Button>
        </div>
      </Card>
    </div>
  );
}

interface QuizResultSummaryProps {
  score: number;
  totalQuestions: number;
  answers: boolean[];
  assignmentDuration: number | null;
  /** How long the child took on this assignment, in minutes; null when none was recorded. */
  timeTaken: number | null;
  duelOutcome: DuelOutcomeState | null;
  gamificationOutcome: GamificationSessionOutcome | null;
  isDailyChallenge: boolean;
  isDuel: boolean;
  /** An assignment has one attempt, so its result offers no way to start another. */
  isAssignment: boolean;
  dailyChallengeCountdown: string;
  onInspectQuestion: (index: number) => void;
  onNavigatePractice: () => void;
  onNavigateArena: () => void;
  onRetrySameQuestions: () => void;
  onPracticeNewQuestions: () => void;
  onBackToDashboard: () => void;
  children?: React.ReactNode;
}

export function QuizResultSummary({
  score,
  totalQuestions,
  answers,
  assignmentDuration,
  timeTaken,
  duelOutcome,
  gamificationOutcome,
  isDailyChallenge,
  isDuel,
  isAssignment,
  dailyChallengeCountdown,
  onInspectQuestion,
  onNavigatePractice,
  onNavigateArena,
  onRetrySameQuestions,
  onPracticeNewQuestions,
  onBackToDashboard,
  children,
}: QuizResultSummaryProps) {
  const percentage = totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;
  const isPassed = percentage >= 50;
  const taken = describeTimeTaken(timeTaken, assignmentDuration);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-2xl p-6 sm:p-8 text-center animate-scale-in shadow-xl border-border/80">
        <div className="mb-6">
          <Trophy
            className={`w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-3 ${
              isPassed ? "text-primary" : "text-muted-foreground"
            }`}
          />
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-1">
            Quiz Complete! 🎉
          </h1>
          <p className="text-sm text-muted-foreground">
            Here is how you performed on this practice set
          </p>
        </div>

        <div className="bg-gradient-to-br from-primary/10 via-primary/5 to-accent/10 rounded-2xl p-6 mb-6 border border-primary/20 shadow-inner">
          <div className="text-5xl sm:text-6xl font-black text-primary mb-1">
            {score}/{totalQuestions}
          </div>
          <div className="text-xl sm:text-2xl font-bold mb-3">{percentage}% Correct</div>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <Badge
              variant={isPassed ? "default" : "secondary"}
              className="text-sm sm:text-base font-semibold px-4 py-1 rounded-full shadow-sm"
            >
              {isPassed ? "Passed! ✨" : "Keep Practicing"}
            </Badge>
            {assignmentDuration && (
              <Badge
                variant="outline"
                className="text-xs sm:text-sm font-semibold px-3 py-1 rounded-full flex items-center gap-1.5 border-primary/30 bg-background/50"
              >
                <Clock className="w-3.5 h-3.5 text-primary" />
                <span>{assignmentDuration} Min Limit</span>
              </Badge>
            )}
            {taken && (
              <Badge
                variant="outline"
                data-testid="time-taken"
                className={`text-xs sm:text-sm font-semibold px-3 py-1 rounded-full flex items-center gap-1.5 border bg-background/50 ${
                  taken.over ? "border-amber-500/40 text-amber-600" : "border-primary/30"
                }`}
              >
                <Clock className={`w-3.5 h-3.5 ${taken.over ? "text-amber-500" : "text-primary"}`} />
                <span> Took {taken.text}</span>
              </Badge>
            )}
          </div>
        </div>

        {duelOutcome && (
          <div className="mb-6 p-5 rounded-xl border border-purple-500/40 bg-gradient-to-r from-purple-500/15 via-purple-500/5 to-transparent text-left">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-xl bg-purple-500/15 text-purple-500 flex items-center justify-center border border-purple-500/40">
                <Swords className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black">
                  {duelOutcome.isMatchComplete && duelOutcome.matchResult
                    ? duelOutcome.matchResult.outcome === "win"
                      ? "Arena Victory! 🏆"
                      : duelOutcome.matchResult.outcome === "draw"
                        ? "Arena Battle Tie! 🤝"
                        : "Arena Battle Concluded 🛡️"
                    : "Duel Round Recorded! ⚡"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {duelOutcome.isMatchComplete && duelOutcome.matchResult
                    ? duelOutcome.matchResult.cappedByCollusion
                      ? "Daily duel limit with this opponent reached — the match counts, but today's rematches award no EP."
                      : duelOutcome.matchResult.isUpset
                        ? `Upset Victory! You took down a higher-ranked opponent and claimed +${duelOutcome.matchResult.totalEP} EP!`
                        : `Battle completed! You earned +${duelOutcome.matchResult.totalEP} EP in the Head-to-Head Arena.`
                    : "Your score and completion time are locked in. Awaiting your opponent's round in the Arena Hub."}
                </p>
                {duelOutcome.matchResult && duelOutcome.matchResult.streakBonusEP > 0 && (
                  <p className="text-xs font-bold text-amber-500 mt-0.5">
                    🔥 {duelOutcome.matchResult.newWinStreak} duels in a row — keep it burning!
                  </p>
                )}
              </div>
            </div>
            {duelOutcome.isMatchComplete &&
              duelOutcome.matchResult &&
              duelOutcome.matchResult.breakdown.length > 0 && (
                <div className="mt-2 space-y-1">
                  {duelOutcome.matchResult.breakdown.map((item, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between text-xs bg-background/50 rounded-lg px-3 py-1.5 border border-border/40"
                    >
                      <span className="font-medium">{item.label}</span>
                      <span className="font-black text-amber-500">+{item.amount} EP</span>
                    </div>
                  ))}
                </div>
              )}
            <div className="pt-3">
              <Button
                size="sm"
                onClick={onNavigateArena}
                className="bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs h-8"
              >
                Return to Arena Hub →
              </Button>
            </div>
          </div>
        )}

        {gamificationOutcome && (
          <div className="mb-6">
            <PointBreakdownLedger outcome={gamificationOutcome} />
          </div>
        )}

        <div className="mb-6">
          <div className="flex items-center justify-between mb-2.5 px-1">
            <span className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-primary" />
              Snapshot Review
            </span>
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" /> Click any box to inspect question
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2 sm:gap-2.5">
            {answers.map((correct, index) => (
              <button
                key={index}
                type="button"
                onClick={() => onInspectQuestion(index)}
                className={`group relative aspect-square rounded-xl flex flex-col items-center justify-center gap-1 border-2 transition-all cursor-pointer shadow-sm hover:scale-105 active:scale-95 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${
                  correct
                    ? "bg-emerald-50 hover:bg-emerald-100/90 border-emerald-300 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/60 dark:border-emerald-800"
                    : "bg-rose-50 hover:bg-rose-100/90 border-rose-300 dark:bg-rose-950/30 dark:hover:bg-rose-950/60 dark:border-rose-800"
                }`}
                aria-label={`View Question ${index + 1} snapshot (${correct ? "Correct" : "Incorrect"})`}
                title={`Click to review Question ${index + 1}`}
              >
                <span
                  className={`text-[11px] sm:text-xs font-black ${
                    correct
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-rose-700 dark:text-rose-300"
                  }`}
                >
                  Q{index + 1}
                </span>
                {correct ? (
                  <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                ) : (
                  <XCircle className="w-5 h-5 sm:w-6 sm:h-6 text-rose-600 dark:text-rose-400 group-hover:scale-110 transition-transform" />
                )}
                <span className="text-[10px] text-muted-foreground/80 font-medium group-hover:text-foreground">
                  Review
                </span>
              </button>
            ))}
          </div>
        </div>

        {isDailyChallenge ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-slate-900 to-amber-500/5 p-4 text-left">
              <div className="flex items-center gap-2 mb-1.5">
                <Flame className="h-5 w-5 text-amber-400" />
                <span className="text-sm font-bold text-amber-300">
                  Daily Challenge Completed • Single Attempt Locked
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Congratulations on finishing today&apos;s sprint! Daily challenges can only be attempted once per calendar day to maintain fair competitive standards and league rankings.
              </p>
              <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-amber-200/90">
                <Clock className="h-3.5 w-3.5 text-amber-400" />
                <span>
                  Next challenge unlocks in:{" "}
                  <span className="font-mono text-amber-300 font-bold">
                    {dailyChallengeCountdown || getDailyChallengeCountdown().formattedCountdown}
                  </span>{" "}
                  (00:00 UTC)
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Button
                onClick={onNavigatePractice}
                variant="default"
                className="w-full gap-2 font-bold h-11 bg-primary text-primary-foreground shadow-md"
                size="lg"
              >
                <Sparkles className="w-4 h-4" />
                Practice by Topic
              </Button>
              <Button
                onClick={onNavigateArena}
                variant="outline"
                className="w-full gap-2 font-bold h-11 border-purple-500/40 text-purple-300 hover:bg-purple-950/30"
                size="lg"
              >
                <Swords className="w-4 h-4 text-purple-400" />
                Duel in the Arena
              </Button>
            </div>

            <Button
              onClick={onBackToDashboard}
              variant="ghost"
              className="w-full font-semibold h-11"
              size="lg"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Dashboard
            </Button>
          </div>
        ) : isDuel ? (
          <div className="space-y-3">
            <Button
              onClick={onNavigateArena}
              variant="default"
              className="w-full gap-2 font-bold text-base h-12 shadow-md bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white"
              size="lg"
            >
              <Swords className="w-5 h-5" />
              Return to Duel of Minds
            </Button>
            <Button
              onClick={onBackToDashboard}
              variant="ghost"
              className="w-full font-semibold h-11"
              size="lg"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Dashboard
            </Button>
          </div>
        ) : isAssignment ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-left">
              <p className="text-xs text-muted-foreground leading-relaxed">
                An assignment has one attempt. To try this topic again, ask your parent to assign a new one, or practice it on your own.
              </p>
            </div>
            <Button
              onClick={onNavigatePractice}
              variant="default"
              className="w-full gap-2 font-bold text-base h-12 shadow-md bg-primary text-primary-foreground"
              size="lg"
            >
              <Sparkles className="w-5 h-5" />
              Practice by Topic
            </Button>
            <Button
              onClick={onBackToDashboard}
              variant="ghost"
              className="w-full font-semibold h-11"
              size="lg"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Dashboard
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              onClick={onRetrySameQuestions}
              variant="default"
              className="w-full gap-2 font-bold text-base h-12 shadow-md"
              size="lg"
            >
              <RotateCcw className="w-5 h-5" />
              Try Again (Same Questions)
            </Button>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Button
                onClick={onPracticeNewQuestions}
                variant="outline"
                className="w-full gap-2 font-semibold h-11"
                size="lg"
              >
                <Sparkles className="w-4 h-4 text-primary" />
                Practice New Questions
              </Button>
              <Button
                onClick={onBackToDashboard}
                variant="ghost"
                className="w-full font-semibold h-11"
                size="lg"
              >
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Dashboard
              </Button>
            </div>
          </div>
        )}
      </Card>

      {children}
    </div>
  );
}
