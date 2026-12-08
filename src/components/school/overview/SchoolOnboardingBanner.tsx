import { Check, EyeOff } from "lucide-react";

interface SchoolOnboardingBannerProps {
  percent: number;
  completedStepsCount: number;
  step3Done: boolean;
  step4Done: boolean;
  onHide: () => void;
  onAddStudent: () => void;
}

export function SchoolOnboardingBanner({
  percent,
  completedStepsCount,
  step3Done,
  step4Done,
  onHide,
  onAddStudent,
}: SchoolOnboardingBannerProps) {
  return (
    <div className="relative rounded-2xl border border-blue-100 dark:border-[#1e3252] bg-[#f0f6fe] dark:bg-[#0f1f38] p-5 sm:p-6 shadow-xs transition-colors">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="relative flex h-13 w-13 flex-shrink-0 items-center justify-center">
            <svg className="h-13 w-13 -rotate-90 transform" viewBox="0 0 44 44">
              <circle
                cx="22"
                cy="22"
                r="18"
                className="stroke-slate-300/70 dark:stroke-slate-700/80 fill-none"
                strokeWidth="3.5"
              />
              <circle
                cx="22"
                cy="22"
                r="18"
                className="stroke-sky-500 dark:stroke-[#38bdf8] fill-none transition-all duration-700 ease-out"
                strokeWidth="3.5"
                strokeDasharray={113.1}
                strokeDashoffset={113.1 - (113.1 * percent) / 100}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute text-xs font-black text-sky-600 dark:text-[#38bdf8]">
              {percent}%
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold text-foreground">
                Get your school set up
              </h3>
              <span className="rounded-full bg-sky-500/15 text-sky-600 dark:text-[#38bdf8] px-2.5 py-0.5 text-[10px] font-bold tracking-wider uppercase">
                {completedStepsCount} OF 4 COMPLETED
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Finish onboarding to start running automated quizzes and tracking benchmarks.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onHide}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground self-start sm:self-center font-medium transition-colors"
        >
          <EyeOff className="h-3.5 w-3.5" />
          <span>Hide</span>
        </button>
      </div>

      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-blue-100 dark:border-[#1b2f4d] bg-white dark:bg-[#0a1526]/90 p-4 flex flex-col justify-between shadow-xs">
          <div>
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-500 dark:text-emerald-400">
              <Check className="h-4 w-4 stroke-[3]" />
            </div>
            <h4 className="mt-3 text-sm font-bold text-foreground">Create school account</h4>
          </div>
          <p className="mt-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            Completed
          </p>
        </div>

        <div className="rounded-xl border border-blue-100 dark:border-[#1b2f4d] bg-white dark:bg-[#0a1526]/90 p-4 flex flex-col justify-between shadow-xs">
          <div>
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-sky-500/20 text-sky-600 dark:text-[#38bdf8] text-xs font-bold">
              2
            </div>
            <h4 className="mt-3 text-sm font-bold text-foreground">Add your first student</h4>
          </div>
          <button
            type="button"
            onClick={onAddStudent}
            className="mt-2 text-xs font-bold text-sky-600 dark:text-[#38bdf8] hover:underline text-left inline-flex items-center gap-1"
          >
            + Add student
          </button>
        </div>

        <div className="rounded-xl border border-blue-100 dark:border-[#1b2f4d] bg-white dark:bg-[#0a1526]/90 p-4 flex flex-col justify-between shadow-xs">
          <div>
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-500/15 text-slate-500 dark:text-slate-400 text-xs font-bold">
              3
            </div>
            <h4 className="mt-3 text-sm font-bold text-foreground">Assign to exam cohort</h4>
          </div>
          <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {step3Done ? "COMPLETED" : "NEXT STEP"}
          </p>
        </div>

        <div className="rounded-xl border border-blue-100 dark:border-[#1b2f4d] bg-white dark:bg-[#0a1526]/90 p-4 flex flex-col justify-between shadow-xs">
          <div>
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-500/15 text-slate-500 dark:text-slate-400 text-xs font-bold">
              4
            </div>
            <h4 className="mt-3 text-sm font-bold text-foreground">Assign first practice</h4>
          </div>
          <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {step4Done ? "COMPLETED" : "REQUIRES STUDENTS"}
          </p>
        </div>
      </div>
    </div>
  );
}
