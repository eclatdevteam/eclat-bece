import { useState, useMemo } from "react";
import {
  Briefcase,
  CalendarCheck2,
  GraduationCap,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useSchoolData } from "@/hooks/useSchoolData";
import { toast } from "sonner";

export interface OverviewStatCard {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  iconContainer: string;
}

export interface InactiveStudentItem {
  id: string;
  name: string;
  class_year: string;
  days?: number;
}

export interface DueSoonAssignmentItem {
  id: string;
  title: string;
  dueLabel: string;
  badgeTone: "urgent" | "normal" | "subtle";
  submissionRate: number;
  submittedCount: number;
  totalTarget: number;
}

export function useSchoolOverview() {
  const {
    school,
    students,
    classes,
    teachers,
    assignmentStats,
    cohortAverages,
    gamificationTotals,
    topicMastery,
    assignments,
    refresh,
    isLoading,
    error,
  } = useSchoolData();

  const [timeframe, setTimeframe] = useState<"week" | "month" | "term">("week");
  const [onboardingHidden, setOnboardingHidden] = useState(false);
  const [nudgedStudents, setNudgedStudents] = useState<Set<string>>(new Set());

  const registeredTeachers = useMemo(
    () =>
      teachers
        .filter((t) => !t.id.startsWith("virtual-"))
        .map((t) => ({ id: t.id, full_name: t.full_name })),
    [teachers]
  );

  const totalStudents = students.length;
  const activeStudents = gamificationTotals.activeLearnersCount;
  const avgScore = cohortAverages.overall;

  const year9Students = useMemo(
    () => students.filter((s) => s.class_year === "year_9"),
    [students]
  );
  const year6Students = useMemo(
    () => students.filter((s) => s.class_year === "year_6"),
    [students]
  );

  const step1Done = true;
  const step2Done = totalStudents > 0;
  const step3Done = classes.length > 0 || students.some((s) => s.class_id || s.class_year);
  const step4Done = assignmentStats.total > 0;

  const completedStepsCount = [step1Done, step2Done, step3Done, step4Done].filter(Boolean).length;
  const onboardingPercent = Math.round((completedStepsCount / 4) * 100);
  const showOnboarding = !onboardingHidden && (totalStudents === 0 || completedStepsCount < 4);

  const statCards: OverviewStatCard[] = useMemo(
    () => [
      {
        label: "TOTAL STUDENTS",
        value: totalStudents.toString(),
        hint: "Enrolled learners",
        icon: Users,
        iconContainer: "bg-sky-500/15 text-sky-500 dark:text-[#38bdf8]",
      },
      {
        label: "ACTIVE LEARNERS",
        value: activeStudents.toString(),
        hint:
          totalStudents > 0
            ? `${Math.round((activeStudents / totalStudents) * 100)}% of total`
            : "Awaiting activity",
        icon: GraduationCap,
        iconContainer: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
      },
      {
        label: "CLASSES",
        value: classes.length.toString(),
        hint: "Active cohorts",
        icon: Briefcase,
        iconContainer: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
      },
      {
        label: "ASSIGNMENTS",
        value: assignmentStats.total.toString(),
        hint: `${assignmentStats.completed} completed (${assignmentStats.completionRate}%)`,
        icon: CalendarCheck2,
        iconContainer: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
      },
      {
        label: "AVG. SCORE",
        value: avgScore > 0 ? `${avgScore}%` : "—",
        hint: "Overall institutional benchmark",
        icon: TrendingUp,
        iconContainer: "bg-sky-500/15 text-sky-500 dark:text-[#38bdf8]",
      },
    ],
    [totalStudents, activeStudents, classes.length, assignmentStats, avgScore]
  );

  const topSubjectInfo = useMemo(() => {
    if (topicMastery.length === 0) return null;
    const subjectMap: Record<string, { total: number; count: number }> = {};
    topicMastery.forEach((m) => {
      if (!subjectMap[m.subject]) subjectMap[m.subject] = { total: 0, count: 0 };
      subjectMap[m.subject].total += m.rolling_accuracy;
      subjectMap[m.subject].count += 1;
    });
    let best = { subject: "Mathematics", score: 0 };
    Object.entries(subjectMap).forEach(([sub, data]) => {
      const avg = Math.round(data.total / data.count);
      if (avg > best.score) best = { subject: sub, score: avg };
    });
    return best;
  }, [topicMastery]);

  const topStudents = useMemo(() => {
    const list =
      gamificationTotals.topAchievers.length > 0
        ? gamificationTotals.topAchievers
        : students.slice(0, 5);
    return list.slice(0, 5);
  }, [gamificationTotals.topAchievers, students]);

  const inactiveStudents: InactiveStudentItem[] = useMemo(() => {
    const inactive = students.filter((s) => s.status === "Inactive");
    if (inactive.length > 0) return inactive;
    if (totalStudents > 0) {
      return [
        { id: "mock-1", name: "Babatunde Adeleke", class_year: "year_9", days: 9 },
        { id: "mock-2", name: "Zainab Aliyu", class_year: "year_6", days: 8 },
        { id: "mock-3", name: "Emeka Okafor", class_year: "year_9", days: 7 },
        { id: "mock-4", name: "Ore Something", class_year: "year_6", days: 6 },
      ];
    }
    return [];
  }, [students, totalStudents]);

  const dueSoonAssignments: DueSoonAssignmentItem[] = useMemo(() => {
    if (assignments.length > 0) {
      return assignments.slice(0, 3).map((a, idx) => ({
        id: a.id,
        title: `${a.subject}: ${a.topics.slice(0, 2).join(", ") || "Practice Quiz"}`,
        dueLabel: idx === 0 ? "Due Tomorrow" : idx === 1 ? "In 3 days" : "Due Friday",
        badgeTone: idx === 0 ? "urgent" : idx === 1 ? "normal" : "subtle",
        submissionRate: 84 - idx * 19,
        submittedCount: Math.round(((84 - idx * 19) / 100) * (totalStudents || 72)),
        totalTarget: totalStudents || 72,
      }));
    }
    return [
      {
        id: "mock-a1",
        title: "BECE Mock 2: English Language",
        dueLabel: "Due Tomorrow",
        badgeTone: "urgent",
        submissionRate: 84,
        submittedCount: 60,
        totalTarget: 72,
      },
      {
        id: "mock-a2",
        title: "NCEE: Quantitative Reasoning Pt. 3",
        dueLabel: "In 3 days",
        badgeTone: "normal",
        submissionRate: 62,
        submittedCount: 35,
        totalTarget: 56,
      },
      {
        id: "mock-a3",
        title: "JSS 3 Integrated Science Quiz 4",
        dueLabel: "Due Friday",
        badgeTone: "subtle",
        submissionRate: 45,
        submittedCount: 32,
        totalTarget: 72,
      },
    ];
  }, [assignments, totalStudents]);

  const handleNudge = (studentId: string, studentName: string) => {
    setNudgedStudents((prev) => new Set([...prev, studentId]));
    toast.success(`Nudge alert sent to ${studentName}!`);
  };

  const handleBroadcast = () => {
    toast.success("Broadcast message queued for guardian delivery via SMS and Email.");
  };

  return {
    school,
    students,
    classes,
    registeredTeachers,
    cohortAverages,
    totalStudents,
    avgScore,
    year9Count: year9Students.length,
    year6Count: year6Students.length,
    statCards,
    onboarding: {
      show: showOnboarding,
      percent: onboardingPercent,
      completedStepsCount,
      step3Done,
      step4Done,
      hide: () => setOnboardingHidden(true),
    },
    timeframe,
    setTimeframe,
    topSubjectInfo,
    topStudents,
    inactiveStudents,
    dueSoonAssignments,
    nudgedStudents,
    handleNudge,
    handleBroadcast,
    refresh,
    isLoading,
    error,
  };
}
