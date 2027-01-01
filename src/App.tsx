import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient as appQueryClient } from "@/lib/queryClient";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AdminProtectedRoute } from "@/components/AdminProtectedRoute";
import { AdminPermissionGuard } from "@/components/AdminPermissionGuard";
import { PageLoader } from "@/components/PageLoader";
import { AuthProvider } from "./components/AuthProvider";
import { PrivacyPolicy } from "./components/PrivacyPolicy";
import { TermsOfService } from "./components/TermsOfService";
import { StudentLayout } from "./components/StudentLayout";
import { AdminLayout } from "./components/AdminLayout";
import { ParentLayout } from "./components/parent/ParentLayout";
import { SchoolLayout } from "./components/school/SchoolLayout";
// Landing page stays eager: it is the most common entry point and should
// render without an extra chunk round-trip.
import Index from "./pages/Index";

// Route-level code splitting: each portal/page ships in its own chunk.
const NotFound = lazy(() => import("./pages/NotFound"));

const LoginRoleSelectionPage = lazy(() => import("./pages/auth/LoginRoleSelectionPage"));
const SignUpRoleSelectionPage = lazy(() => import("./pages/auth/SignUpRoleSelectionPage"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const ParentLoginInPage = lazy(() => import("./pages/auth/ParentLoginInPage"));
const ParentSignUpPage = lazy(() => import("./pages/auth/ParentSignUpPage"));
const SchoolLogInPage = lazy(() => import("./pages/auth/SchoolLogInPage"));
const SchoolSignUpPage = lazy(() => import("./pages/auth/SchoolSignUpPage"));
const StudentLogInPage = lazy(() => import("./pages/auth/StudentLogInPage"));
const AuthCallback = lazy(() => import("./pages/AuthCallback"));
const PasswordResetPage = lazy(() => import("./pages/PasswordResetPage"));
const EmailVerificationPage = lazy(() => import("./pages/EmailVerificationPage"));

const ParentOnboarding = lazy(() => import("./pages/ParentOnboarding"));
const SchoolOnboarding = lazy(() => import("./pages/SchoolOnboarding"));

const StudentDashboardOverview = lazy(() => import("./pages/StudentDashboardOverview"));
const StudentPractice = lazy(() => import("./pages/StudentPractice"));
const StudentAssignments = lazy(() => import("./pages/StudentAssignments"));
const StudentProgressPage = lazy(() => import("./pages/StudentProgressPage"));
const StudentLeaderboardPage = lazy(() => import("./pages/StudentLeaderboardPage"));
const StudentSettingsPage = lazy(() => import("./pages/StudentSettingsPage"));
const DuelOfMindsPage = lazy(() => import("./pages/DuelOfMindsPage"));
const QuizPage = lazy(() => import("./pages/QuizPage"));
const SubjectAnalytics = lazy(() => import("./pages/SubjectAnalytics"));

const ParentDashboard = lazy(() => import("./pages/ParentDashboard"));
const MyChildren = lazy(() => import("./pages/parent/MyChildren"));
const ParentAssignmentsPage = lazy(() => import("./pages/parent/ParentAssignmentsPage"));
const ParentReportsPage = lazy(() => import("./pages/parent/ParentReportsPage"));
const SubscriptionsPage = lazy(() => import("./pages/parent/SubscriptionsPage"));
const ParentSettingsPage = lazy(() => import("./pages/parent/ParentSettingsPage"));
const ParentResourcesPage = lazy(() => import("./pages/parent/ParentResourcesPage"));
const ActivityFeedPage = lazy(() => import("./pages/parent/ActivityFeedPage"));

const SchoolOverviewPage = lazy(() => import("./pages/school/SchoolOverviewPage"));
const SchoolStudentsPage = lazy(() => import("./pages/school/SchoolStudentsPage"));
const SchoolTeachersPage = lazy(() => import("./pages/school/SchoolTeachersPage"));
const SchoolClassesPage = lazy(() => import("./pages/school/SchoolClassesPage"));
const SchoolAssignmentsPage = lazy(() => import("./pages/school/SchoolAssignmentsPage"));
const SchoolReportsPage = lazy(() => import("./pages/school/SchoolReportsPage"));
const SchoolExamsPage = lazy(() => import("./pages/school/SchoolExamsPage"));
const SchoolLeaderboardPage = lazy(() => import("./pages/school/SchoolLeaderboardPage"));
const SchoolSettingsPage = lazy(() => import("./pages/school/SchoolSettingsPage"));

const AdminLoginPage = lazy(() => import("./pages/AdminLoginPage"));
const AdminPasswordSetupPage = lazy(() => import("./pages/AdminPasswordSetupPage"));
const AdminPasswordResetPage = lazy(() => import("./pages/AdminPasswordResetPage"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminUsersPage = lazy(() => import("./pages/AdminUsersPage"));
const PlatformUsersPage = lazy(() => import("./pages/PlatformUsersPage"));
const QuestionBankPage = lazy(() => import("./pages/QuestionBankPage"));
const AdminAnalyticsPage = lazy(() => import("./pages/AdminAnalyticsPage"));
const AdminCompetitionsPage = lazy(() => import("./pages/AdminCompetitionsPage"));
const AdminReportsPage = lazy(() => import("./pages/AdminReportsPage"));
const AdminSettingsPage = lazy(() => import("./pages/AdminSettingsPage"));
const PassagesPage = lazy(() => import("./pages/PassagesPage"));
const AdminSubjectsPage = lazy(() => import("./pages/AdminSubjectsPage"));
const FlagReportsPage = lazy(() => import("./pages/admin/FlagReportsPage"));
const AdminLivePage = lazy(() => import("./pages/admin/AdminLivePage"));
const AdminLiveNewPage = lazy(() => import("./pages/admin/AdminLiveNewPage"));
const AdminLiveGamePage = lazy(() => import("./pages/admin/AdminLiveGamePage"));
const AdminLiveHostPage = lazy(() => import("./pages/admin/AdminLiveHostPage"));
const TeacherLoginPage = lazy(() => import("./pages/auth/TeacherLoginPage"));
const TeacherLayout = lazy(() => import("./components/teacher/TeacherLayout"));
const TeacherDashboardPage = lazy(() => import("./pages/teacher/TeacherDashboardPage"));
const TeacherStudentsPage = lazy(() => import("./pages/teacher/TeacherStudentsPage"));
const TeacherAssignmentsPage = lazy(() => import("./pages/teacher/TeacherAssignmentsPage"));

const AboutPage = lazy(() => import("./pages/AboutPage"));
const FeaturesPage = lazy(() => import("./pages/FeaturesPage"));
const PublicLeaderboardPage = lazy(() => import("./pages/PublicLeaderboardPage"));
const CertificateVerificationPage = lazy(() => import("./pages/CertificateVerificationPage"));
// Éclat Live, for players: public, with no guard. A player signs in as a student or plays as a guest.
const LiveJoinPage = lazy(() => import("./pages/live/LiveJoinPage"));
const LivePlayPage = lazy(() => import("./pages/live/LivePlayPage"));
const AgreementsPage = lazy(() => import("./pages/legal/AgreementsPage"));
const PupilPrivacyPage = lazy(() => import("./pages/legal/PupilPrivacyPage"));
const StudentPrivacyPage = lazy(() => import("./pages/student/StudentPrivacyPage"));

// Shared singleton (src/lib/queryClient.ts) so signOut can purge it.
const queryClient = appQueryClient;

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <AuthProvider>
          <BrowserRouter>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/" element={<Index />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/pricing" element={<Navigate to="/" replace />} />
                <Route path="/features" element={<FeaturesPage />} />
                <Route path="/leaderboard" element={<PublicLeaderboardPage />} />
                <Route path="/live" element={<LiveJoinPage />} />
                <Route path="/live/:gameId" element={<LivePlayPage />} />
                <Route path="/verify-certificate" element={<CertificateVerificationPage />} />
                <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
                <Route path="/terms-of-service" element={<TermsOfService />} />
                <Route path="/terms" element={<Navigate to="/terms-of-service" replace />} />
                <Route path="/agreements" element={<AgreementsPage />} />
                <Route path="/pupil-privacy" element={<PupilPrivacyPage />} />
                <Route path="/your-privacy" element={<Navigate to="/pupil-privacy" replace />} />
                <Route path="/role-selection" element={<Navigate to="/auth/login/role-selection" replace />} />
                <Route path="/auth/login/role-selection" element={<LoginRoleSelectionPage />} />
                <Route path="/auth/signup/role-selection" element={<SignUpRoleSelectionPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/parent-login" element={<ParentLoginInPage />} />
                <Route path="/parent-signup" element={<ParentSignUpPage />} />
                <Route path="/student-login" element={<StudentLogInPage />} />
                <Route path="/student-signup" element={<Navigate to="/student-login" replace />} />
                <Route path="/school-login" element={<SchoolLogInPage />} />
                <Route path="/school-signup" element={<SchoolSignUpPage />} />
                <Route path="/teacher-login" element={<TeacherLoginPage />} />
                <Route path="/auth/callback" element={<AuthCallback />} />
                <Route path="/password-reset" element={<PasswordResetPage />} />
                <Route path="/verify-email" element={<EmailVerificationPage />} />
                <Route path="/onboarding/parent" element={
                  <ProtectedRoute requiredRole="parent">
                    <ParentOnboarding />
                  </ProtectedRoute>
                } />
                <Route path="/onboarding/school" element={
                  <ProtectedRoute requiredRole="school">
                    <SchoolOnboarding />
                  </ProtectedRoute>
                } />
                <Route path="/dashboard/student" element={
                  <ProtectedRoute requiredRole="student">
                    <StudentLayout />
                  </ProtectedRoute>
                }>
                  <Route index element={<StudentDashboardOverview />} />
                  <Route path="practice" element={<StudentPractice />} />
                  <Route path="assignments" element={<StudentAssignments />} />
                  <Route path="progress" element={<StudentProgressPage />} />
                  <Route path="subject-analytics" element={<SubjectAnalytics />} />
                  <Route path="leaderboard" element={<StudentLeaderboardPage />} />
                  <Route path="settings" element={<StudentSettingsPage />} />
                  <Route path="privacy" element={<StudentPrivacyPage />} />
                  <Route path="duel-of-minds" element={<DuelOfMindsPage />} />
                </Route>
                <Route path="/dashboard/student/daily-challenge" element={
                  <ProtectedRoute requiredRole="student">
                    <Navigate to="/quiz?mode=daily_challenge" replace />
                  </ProtectedRoute>
                } />
                <Route path="/settings" element={<Navigate to="/dashboard/student/settings" replace />} />
                <Route path="/dashboard/parent" element={
                  <ProtectedRoute requiredRole="parent">
                    <ParentLayout />
                  </ProtectedRoute>
                }>
                  <Route index element={<ParentDashboard />} />
                  <Route path="activities" element={<ActivityFeedPage />} />
                  <Route path="children" element={<MyChildren />} />
                  <Route path="assignments" element={<ParentAssignmentsPage />} />
                  <Route path="reports" element={<ParentReportsPage />} />
                  <Route path="subscriptions" element={<SubscriptionsPage />} />
                  <Route path="settings" element={<ParentSettingsPage />} />
                  <Route path="resources" element={<ParentResourcesPage />} />
                </Route>
                <Route path="/dashboard/school" element={
                  <ProtectedRoute requiredRole="school">
                    <SchoolLayout />
                  </ProtectedRoute>
                }>
                  <Route index element={<SchoolOverviewPage />} />
                  <Route path="students" element={<SchoolStudentsPage />} />
                  <Route path="teachers" element={<SchoolTeachersPage />} />
                  <Route path="classes" element={<SchoolClassesPage />} />
                  <Route path="assignments" element={<SchoolAssignmentsPage />} />
                  <Route path="reports" element={<SchoolReportsPage />} />
                  <Route path="exams" element={<SchoolExamsPage />} />
                  <Route path="leaderboard" element={<SchoolLeaderboardPage />} />
                  <Route path="settings" element={<SchoolSettingsPage />} />
                </Route>
                <Route path="/dashboard/teacher" element={
                  <ProtectedRoute requiredRole="teacher">
                    <TeacherLayout />
                  </ProtectedRoute>
                }>
                  <Route index element={<TeacherDashboardPage />} />
                  <Route path="students" element={<TeacherStudentsPage />} />
                  <Route path="assignments" element={<TeacherAssignmentsPage />} />
                </Route>
                <Route path="/quiz" element={
                  <ProtectedRoute>
                    <QuizPage />
                  </ProtectedRoute>
                } />
                {/* Admin Routes */}
                <Route path="/admin/login" element={<AdminLoginPage />} />
                <Route path="/admin/setup/:token" element={<AdminPasswordSetupPage />} />
                <Route path="/admin/reset-password" element={<AdminPasswordResetPage />} />
                {/* The presenter screen of Éclat Live takes the whole display, so it stands outside the layout of the admin side, behind the same guards. */}
                <Route path="/admin/live/:gameId/host" element={
                  <AdminProtectedRoute>
                    <AdminPermissionGuard requiredPermission="canManageLive" resourceName="Live quizzes">
                      <AdminLiveHostPage />
                    </AdminPermissionGuard>
                  </AdminProtectedRoute>
                } />
                <Route path="/admin" element={
                  <AdminProtectedRoute>
                    <AdminLayout />
                  </AdminProtectedRoute>
                }>
                  <Route index element={<AdminDashboard />} />
                  <Route path="users" element={
                    <AdminPermissionGuard requiresSuperAdmin={true} resourceName="Admin Users">
                      <AdminUsersPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="platform-users" element={
                    <AdminPermissionGuard requiredPermission="canManageUsers" resourceName="Platform Users">
                      <PlatformUsersPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="questions" element={
                    <AdminPermissionGuard requiredPermission="canManageQuestions" resourceName="Question Bank">
                      <QuestionBankPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="subjects" element={
                    <AdminPermissionGuard requiredPermission="canManageQuestions" resourceName="Subjects">
                      <AdminSubjectsPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="passages" element={
                    <AdminPermissionGuard requiredPermission="canManageQuestions" resourceName="Passages">
                      <PassagesPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="flags" element={
                    <AdminPermissionGuard requiredPermission="canManageFlags" resourceName="Flag Reports">
                      <FlagReportsPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="competitions" element={
                    <AdminPermissionGuard requiredPermission="canManageCompetitions" resourceName="Competitions">
                      <AdminCompetitionsPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="live" element={
                    <AdminPermissionGuard requiredPermission="canManageLive" resourceName="Live quizzes">
                      <AdminLivePage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="live/new" element={
                    <AdminPermissionGuard requiredPermission="canManageLive" resourceName="Live quizzes">
                      <AdminLiveNewPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="live/:gameId" element={
                    <AdminPermissionGuard requiredPermission="canManageLive" resourceName="Live quizzes">
                      <AdminLiveGamePage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="analytics" element={
                    <AdminPermissionGuard requiredPermission="canViewAnalytics" resourceName="Analytics">
                      <AdminAnalyticsPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="reports" element={
                    <AdminPermissionGuard requiredPermission="canViewAnalytics" resourceName="Reports">
                      <AdminReportsPage />
                    </AdminPermissionGuard>
                  } />
                  <Route path="settings" element={<AdminSettingsPage />} />
                </Route>
                {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
