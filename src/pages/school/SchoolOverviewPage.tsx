import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, FileText, Lock, UserPlus } from "lucide-react";
import { SchoolDataState } from "@/components/school/SchoolDataState";
import { CreateClassDialog, CreateStudentDialog } from "@/components/school/SchoolCreateDialogs";
import { SchoolBulkStudentDialog } from "@/components/school/SchoolBulkStudentDialog";
import { SchoolAssignPracticeDialog } from "@/components/school/SchoolAssignPracticeDialog";
import { useSchoolOverview } from "@/components/school/overview/useSchoolOverview";
import { SchoolOnboardingBanner } from "@/components/school/overview/SchoolOnboardingBanner";
import { SchoolStatCards } from "@/components/school/overview/SchoolStatCards";
import { SchoolPerformanceSection } from "@/components/school/overview/SchoolPerformanceSection";
import { SchoolAttentionSection } from "@/components/school/overview/SchoolAttentionSection";

export function SchoolOverviewPage() {
  const navigate = useNavigate();
  const {
    school,
    students,
    classes,
    registeredTeachers,
    cohortAverages,
    totalStudents,
    year9Count,
    year6Count,
    statCards,
    onboarding,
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
  } = useSchoolOverview();

  const [studentDialogOpen, setStudentDialogOpen] = useState(false);
  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);

  if (isLoading) {
    return <SchoolDataState loading />;
  }
  if (error) {
    return <SchoolDataState error={error} onRetry={refresh} />;
  }

  const schoolName = school?.school_name || "Cleveland School";
  const handleAssignPractice = () => {
    if (school?.id) {
      setAssignDialogOpen(true);
    } else {
      navigate("/dashboard/school/assignments");
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 pb-12 transition-colors">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            Welcome back, {schoolName}! 👋
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Here&apos;s what&apos;s happening across your school this week.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 flex-shrink-0">
          <button
            type="button"
            onClick={() => setStudentDialogOpen(true)}
            className="h-10 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-[#007a9e] hover:bg-[#006887] text-white shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add student</span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/dashboard/school/reports")}
            className="h-10 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-white hover:bg-slate-50 text-slate-900 border border-slate-200/80 dark:bg-[#f0f7fc] dark:hover:bg-white dark:text-slate-900 dark:border-transparent shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <FileText className="h-4 w-4" />
            <span>View reports</span>
          </button>

          {totalStudents === 0 ? (
            <button
              type="button"
              disabled
              title="Add students to enable practice assignments"
              className="h-10 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-slate-200/70 text-slate-400 dark:bg-[#18273d] dark:text-slate-500 flex items-center justify-center gap-2 cursor-not-allowed select-none transition-all"
            >
              <Lock className="h-4 w-4" />
              <span>Assign practice</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAssignPractice}
              className="h-10 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-[#18273d] dark:hover:bg-[#203450] dark:text-slate-200 flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <BookOpen className="h-4 w-4" />
              <span>Assign practice</span>
            </button>
          )}
        </div>
      </div>

      {onboarding.show && (
        <SchoolOnboardingBanner
          percent={onboarding.percent}
          completedStepsCount={onboarding.completedStepsCount}
          step3Done={onboarding.step3Done}
          step4Done={onboarding.step4Done}
          onHide={onboarding.hide}
          onAddStudent={() => setStudentDialogOpen(true)}
        />
      )}

      <SchoolStatCards cards={statCards} />

      <SchoolPerformanceSection
        timeframe={timeframe}
        onTimeframeChange={setTimeframe}
        cohortAverages={cohortAverages}
        year9Count={year9Count}
        year6Count={year6Count}
        totalStudents={totalStudents}
        topSubjectInfo={topSubjectInfo}
        topStudents={topStudents}
        onViewLeaderboard={() => navigate("/dashboard/school/leaderboard")}
        onAddStudent={() => setStudentDialogOpen(true)}
      />

      <SchoolAttentionSection
        totalStudents={totalStudents}
        inactiveStudents={inactiveStudents}
        dueSoonAssignments={dueSoonAssignments}
        nudgedStudents={nudgedStudents}
        onNudge={handleNudge}
        onBroadcast={handleBroadcast}
        onViewStudents={() => navigate("/dashboard/school/students")}
        onViewAssignments={() => navigate("/dashboard/school/assignments")}
        onCreatePracticeTask={handleAssignPractice}
        onOpenBulkImport={() => setBulkDialogOpen(true)}
        onOpenExams={() => navigate("/dashboard/school/exams")}
      />

      <CreateStudentDialog
        open={studentDialogOpen}
        onOpenChange={setStudentDialogOpen}
        classes={classes}
        onCreated={() => refresh()}
        onSwitchToBulk={() => setBulkDialogOpen(true)}
      />

      <CreateClassDialog
        teachers={registeredTeachers}
        open={classDialogOpen}
        onOpenChange={setClassDialogOpen}
        onCreated={() => refresh()}
      />

      <SchoolBulkStudentDialog
        open={bulkDialogOpen}
        onOpenChange={setBulkDialogOpen}
        classes={classes}
        onSuccess={() => refresh()}
      />

      {school?.id && (
        <SchoolAssignPracticeDialog
          open={assignDialogOpen}
          onOpenChange={setAssignDialogOpen}
          schoolId={school.id}
          defaultCohort="year_9"
          students={students.map((s) => ({
            id: s.id,
            name: s.name,
            class_year: s.class_year,
          }))}
          onSuccess={() => refresh()}
        />
      )}
    </div>
  );
}

export default SchoolOverviewPage;
