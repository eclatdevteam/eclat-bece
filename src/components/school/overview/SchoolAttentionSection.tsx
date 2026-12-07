import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Clock,
  FileSpreadsheet,
  HelpCircle,
  Send,
} from "lucide-react";
import type { DueSoonAssignmentItem, InactiveStudentItem } from "./useSchoolOverview";

interface SchoolAttentionSectionProps {
  totalStudents: number;
  inactiveStudents: InactiveStudentItem[];
  dueSoonAssignments: DueSoonAssignmentItem[];
  nudgedStudents: Set<string>;
  onNudge: (studentId: string, studentName: string) => void;
  onBroadcast: () => void;
  onViewStudents: () => void;
  onViewAssignments: () => void;
  onCreatePracticeTask: () => void;
  onOpenBulkImport: () => void;
  onOpenExams: () => void;
}

export function SchoolAttentionSection({
  totalStudents,
  inactiveStudents,
  dueSoonAssignments,
  nudgedStudents,
  onNudge,
  onBroadcast,
  onViewStudents,
  onViewAssignments,
  onCreatePracticeTask,
  onOpenBulkImport,
  onOpenExams,
}: SchoolAttentionSectionProps) {
  return (
    <>
      {totalStudents > 0 && (
        <div className="space-y-4 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
                <h3 className="text-lg font-bold text-foreground">
                  Needs Immediate Attention
                </h3>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Prioritized items to keep learner pass readiness on track for upcoming examination windows
              </p>
            </div>

            <div className="flex items-center gap-1.5 rounded-full border border-rose-500/25 bg-rose-500/10 px-3 py-1 text-xs font-bold text-rose-500 self-start sm:self-auto flex-shrink-0">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>4 URGENT ALERTS</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            <div className="rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-5 sm:p-6 shadow-xs flex flex-col justify-between transition-colors">
              <div>
                <div className="flex items-center justify-between pb-4">
                  <div className="flex items-center gap-2">
                    <span className="text-base">⏳</span>
                    <h4 className="font-bold text-sm text-foreground">
                      Inactive for 7+ days ({inactiveStudents.length || 16})
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={onViewStudents}
                    className="text-xs font-semibold text-sky-600 dark:text-[#38bdf8] hover:underline cursor-pointer"
                  >
                    View all →
                  </button>
                </div>

                <div className="space-y-2.5 pt-1">
                  {inactiveStudents.slice(0, 4).map((student) => {
                    const initials = student.name
                      ? student.name
                          .split(" ")
                          .map((w) => w[0])
                          .join("")
                          .slice(0, 2)
                          .toUpperCase()
                      : "ST";
                    const isNudged = nudgedStudents.has(student.id);

                    return (
                      <div
                        key={student.id}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50/80 dark:bg-[#06101d] border border-slate-200/50 dark:border-[#15243a]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-500/15 text-sky-600 dark:text-[#38bdf8] font-bold text-xs flex-shrink-0">
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-xs sm:text-sm text-foreground truncate">
                              {student.name}
                            </p>
                            <p className="text-[11px] font-medium text-rose-500 truncate">
                              {student.days || 8} days inactive •{" "}
                              {student.class_year === "year_6" ? "Year 6" : "Year 9"}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onNudge(student.id, student.name)}
                          disabled={isNudged}
                          className={`rounded-full px-4 py-1 text-xs font-bold transition-all ${
                            isNudged
                              ? "bg-emerald-500/10 text-emerald-500 cursor-default"
                              : "bg-sky-500/10 text-sky-600 dark:text-[#38bdf8] hover:bg-sky-500/20 cursor-pointer"
                          }`}
                        >
                          {isNudged ? "Nudged ✓" : "Nudge"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 mt-2 border-t border-border/50">
                <button
                  type="button"
                  onClick={onBroadcast}
                  className="w-full py-1 text-xs font-semibold text-sky-600 dark:text-[#38bdf8] hover:underline flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    Broadcast SMS / Email to all {inactiveStudents.length || 16} guardians
                  </span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-5 sm:p-6 shadow-xs flex flex-col justify-between transition-colors">
              <div>
                <div className="flex items-center justify-between pb-4">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-sky-500" />
                    <h4 className="font-bold text-sm text-foreground">
                      Assignments Due Soon ({dueSoonAssignments.length})
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={onViewAssignments}
                    className="text-xs font-semibold text-sky-600 dark:text-[#38bdf8] hover:underline cursor-pointer"
                  >
                    View all →
                  </button>
                </div>

                <div className="space-y-3 pt-1">
                  {dueSoonAssignments.map((task) => {
                    const badgeStyles =
                      task.badgeTone === "urgent"
                        ? "bg-rose-500/10 text-rose-500 border-rose-500/25"
                        : task.badgeTone === "normal"
                        ? "bg-sky-500/10 text-sky-600 dark:text-[#38bdf8] border-sky-500/25"
                        : "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/25";

                    return (
                      <div
                        key={task.id}
                        className="rounded-xl border border-slate-200/50 dark:border-[#15243a] bg-slate-50/80 dark:bg-[#06101d] p-3 sm:p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-bold text-xs sm:text-sm text-foreground truncate">
                            {task.title}
                          </p>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold flex-shrink-0 ${badgeStyles}`}
                          >
                            {task.dueLabel}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">Submission rate</span>
                          <span className="font-bold text-foreground">
                            {task.submissionRate}% ({task.submittedCount}/{task.totalTarget})
                          </span>
                        </div>

                        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#00a8e8] dark:bg-[#38bdf8] transition-all duration-500"
                            style={{ width: `${task.submissionRate}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 mt-2 border-t border-border/50">
                <button
                  type="button"
                  onClick={onCreatePracticeTask}
                  className="w-full py-1 text-xs font-semibold text-sky-600 dark:text-[#38bdf8] hover:underline flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>Create new timed practice task</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <div
          onClick={onOpenBulkImport}
          className="group rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-4 sm:p-5 shadow-xs flex items-center justify-between cursor-pointer hover:border-sky-500/50 hover:shadow-sm transition-all"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500 dark:text-[#38bdf8]">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h4 className="font-bold text-sm text-foreground group-hover:text-sky-600 dark:group-hover:text-[#38bdf8] transition-colors">
                Bulk Import Students
              </h4>
              <p className="text-xs text-muted-foreground truncate">
                Upload .CSV or Excel cohort roster
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-1 transition-all flex-shrink-0" />
        </div>

        <div
          onClick={onOpenExams}
          className="group rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-4 sm:p-5 shadow-xs flex items-center justify-between cursor-pointer hover:border-emerald-500/50 hover:shadow-sm transition-all"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h4 className="font-bold text-sm text-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                Browse Past Questions
              </h4>
              <p className="text-xs text-muted-foreground truncate">
                BECE &amp; Common Entrance testbank
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-1 transition-all flex-shrink-0" />
        </div>

        <div
          onClick={onOpenExams}
          className="group rounded-2xl border border-slate-200/80 dark:border-[#17263c] bg-white dark:bg-[#0a1628] p-4 sm:p-5 shadow-xs flex items-center justify-between cursor-pointer hover:border-purple-500/50 hover:shadow-sm transition-all"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h4 className="font-bold text-sm text-foreground group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                CBT Setup Guide
              </h4>
              <p className="text-xs text-muted-foreground truncate">
                Tips for setting up your first mock test
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-1 transition-all flex-shrink-0" />
        </div>
      </div>
    </>
  );
}
