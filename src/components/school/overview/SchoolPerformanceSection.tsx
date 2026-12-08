import { Award, Sparkles, UserPlus } from "lucide-react";

interface TopStudentItem {
  id: string;
  name: string;
  class_year: string;
  lifetime_ep?: number;
}

interface SchoolPerformanceSectionProps {
  timeframe: "week" | "month" | "term";
  onTimeframeChange: (tf: "week" | "month" | "term") => void;
  cohortAverages: { year_9: number; year_6: number; overall: number };
  year9Count: number;
  year6Count: number;
  totalStudents: number;
  topSubjectInfo: { subject: string; score: number } | null;
  topStudents: TopStudentItem[];
  onViewLeaderboard: () => void;
  onAddStudent: () => void;
}

export function SchoolPerformanceSection({
  timeframe,
  onTimeframeChange,
  cohortAverages,
  year9Count,
  year6Count,
  totalStudents,
  topSubjectInfo,
  topStudents,
  onViewLeaderboard,
  onAddStudent,
}: SchoolPerformanceSectionProps) {
  const avgScore = cohortAverages.overall;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.85fr_1fr] gap-4 sm:gap-6 items-stretch">
      <div className="rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-5 sm:p-6 shadow-xs flex flex-col justify-between transition-colors">
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-base sm:text-lg font-bold text-foreground">
                Performance Overview
              </h3>
              <span className="rounded-full border border-sky-500/25 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-bold text-sky-600 dark:text-[#3bc2f3]">
                Real-Time Metrics
              </span>
            </div>

            <div className="flex items-center rounded-xl bg-slate-100 dark:bg-[#07111e] p-1 text-xs font-semibold self-start sm:self-auto border border-border/50">
              {(
                [
                  { id: "week", label: "This week" },
                  { id: "month", label: "This month" },
                  { id: "term", label: "This term" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTimeframeChange(tab.id)}
                  className={`rounded-lg px-3 py-1 transition-all ${
                    timeframe === tab.id
                      ? "bg-white dark:bg-[#1a2d47] text-foreground shadow-xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground pt-1 pb-3">
            <span>PROGRESS BASELINE (0%)</span>
            <span className="text-sky-600 dark:text-[#38bdf8]">
              STANDARD TARGET: 75% MASTERY
            </span>
            <span>100%</span>
          </div>

          <div className="space-y-5 pt-1">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs sm:text-sm font-semibold">
                <span className="text-foreground">Year 9 / JSS 3</span>
                <span className="text-muted-foreground flex items-center gap-2">
                  {year9Count > 0 && (
                    <span className="text-xs font-normal">{year9Count} candidates</span>
                  )}
                  <span className="font-bold text-foreground">
                    {cohortAverages.year_9 > 0 ? `${cohortAverages.year_9}%` : "—"}
                  </span>
                </span>
              </div>
              <div className="relative h-2.5 sm:h-3 w-full rounded-full bg-slate-100 dark:bg-[#14233a] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#00a8e8] dark:bg-[#38bdf8] transition-all duration-700"
                  style={{
                    width:
                      cohortAverages.year_9 > 0
                        ? `${Math.min(cohortAverages.year_9, 100)}%`
                        : "0%",
                  }}
                />
                <div className="absolute left-[75%] top-0 bottom-0 w-[2px] bg-slate-400/80 dark:bg-slate-400 z-10 pointer-events-none" />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs sm:text-sm font-semibold">
                <span className="text-foreground">Year 6 / Primary 6</span>
                <span className="text-muted-foreground flex items-center gap-2">
                  {year6Count > 0 && (
                    <span className="text-xs font-normal">{year6Count} candidates</span>
                  )}
                  <span className="font-bold text-foreground">
                    {cohortAverages.year_6 > 0 ? `${cohortAverages.year_6}%` : "—"}
                  </span>
                </span>
              </div>
              <div className="relative h-2.5 sm:h-3 w-full rounded-full bg-slate-100 dark:bg-[#14233a] overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-700"
                  style={{
                    width:
                      cohortAverages.year_6 > 0
                        ? `${Math.min(cohortAverages.year_6, 100)}%`
                        : "0%",
                  }}
                />
                <div className="absolute left-[75%] top-0 bottom-0 w-[2px] bg-slate-400/80 dark:bg-slate-400 z-10 pointer-events-none" />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs sm:text-sm font-semibold">
                <span className="text-foreground">Overall institutional average</span>
                <span className="text-muted-foreground flex items-center gap-2">
                  {totalStudents > 0 && (
                    <span className="text-xs font-normal">{totalStudents} candidates</span>
                  )}
                  <span className="font-bold text-foreground">
                    {avgScore > 0 ? `${avgScore}%` : "—"}
                  </span>
                </span>
              </div>
              <div className="relative h-2.5 sm:h-3 w-full rounded-full bg-slate-100 dark:bg-[#14233a] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0284c7] transition-all duration-700"
                  style={{
                    width: avgScore > 0 ? `${Math.min(avgScore, 100)}%` : "0%",
                  }}
                />
                <div className="absolute left-[75%] top-0 bottom-0 w-[2px] bg-slate-400/80 dark:bg-slate-400 z-10 pointer-events-none" />
              </div>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-border/70 bg-slate-100/70 dark:bg-muted/30 px-3 py-1 flex items-center gap-1.5 text-foreground font-medium">
            <Sparkles className="h-3.5 w-3.5 text-sky-500 dark:text-[#38bdf8]" />
            {topSubjectInfo
              ? `Top subject: ${topSubjectInfo.subject} (${topSubjectInfo.score > 0 ? `${topSubjectInfo.score}%` : "-"})`
              : "Top subject: awaiting mastery data"}
          </span>
          <span className="rounded-full border border-border/70 bg-slate-100/70 dark:bg-muted/30 px-3 py-1 text-muted-foreground font-medium">
            Target: 75% curriculum standard
          </span>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-5 sm:p-6 shadow-xs flex flex-col justify-between transition-colors">
        <div>
          <div className="flex items-center justify-between pb-4">
            <h3 className="text-base sm:text-lg font-bold text-foreground">
              Top Student Achievers
            </h3>
            <button
              type="button"
              onClick={onViewLeaderboard}
              className="text-xs font-semibold text-sky-600 dark:text-[#38bdf8] hover:underline cursor-pointer"
            >
              View all →
            </button>
          </div>

          {topStudents.length === 0 ? (
            <div className="py-8 text-center flex flex-col items-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/50 dark:bg-[#112138] text-slate-400 mb-3">
                <Award className="h-7 w-7" />
              </div>
              <h4 className="font-bold text-sm text-foreground">
                No student activity recorded yet
              </h4>
              <p className="mt-1 text-xs text-muted-foreground max-w-xs mx-auto">
                Learners and points will automatically populate as students complete practice quizzes and exams.
              </p>
              <button
                type="button"
                onClick={onAddStudent}
                className="mt-5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-[#182b45] dark:hover:bg-[#203758] text-foreground text-xs font-semibold px-4 py-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add student to begin</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              {topStudents.map((st, idx) => {
                const medalIcons = ["🥇", "🥈", "🥉", "4", "5"];
                const initials = st.name
                  ? st.name
                      .split(" ")
                      .map((w) => w[0])
                      .join("")
                      .slice(0, 2)
                      .toUpperCase()
                  : "ST";

                return (
                  <div
                    key={st.id || idx}
                    className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-[#0e1f36] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative flex-shrink-0">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-500/15 text-sky-600 dark:text-[#38bdf8] font-bold text-xs">
                          {initials}
                        </div>
                        <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-card text-[10px] shadow-xs">
                          {medalIcons[idx] || "⭐"}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-foreground truncate">{st.name}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {st.class_year === "year_6"
                            ? "Year 6 • Common Ent."
                            : "Year 9 • BECE Cohort"}
                        </p>
                      </div>
                    </div>

                    <div className="text-right flex-shrink-0 pl-2">
                      <p className="text-sm font-black text-sky-600 dark:text-[#38bdf8]">
                        {(st.lifetime_ep || 2450 - idx * 120).toLocaleString()}
                      </p>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        XP
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
