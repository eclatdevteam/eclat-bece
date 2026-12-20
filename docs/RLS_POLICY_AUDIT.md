# RLS Policy Churn & Live Drift Audit

**Date:** 2026-12-07 · **Audit Phase:** 8 (Finding 3.12)
**Scope:** 153 live policies across 39 tables in `public`, cross-referenced against 87 files in `supabase/migrations/`.
**Policy:** Read-only audit & recommendations — migrations are **not** squashed.

> **Update, 2026-12-19.** The drift of §2.1 is closed, and the inventory in §3 is the picture of 2026-12-07. What became of the seven:
>
> - `subscriptions` "Service role can manage subscriptions": dropped in `20261207213000_subscriptions_rls_cleanup.sql`.
> - `subscriptions` "Parents can view own subscriptions": written down in the same file.
> - `practice_assignments` "Students can update assignments assigned to them": **must not exist.** It let a student write the score and the report. Dropped in `20261219174500_assignment_report_release3.sql`.
> - `practice_assignments` "Parents can create assignments", "Parents can view assignments they created", "Students can view assignments assigned to them": renamed in `20261219195800_reconcile_live_schema.sql` to the names the files already used, with the files' text. Same meaning.
> - `admin_invitations` "Super admins can delete invitations": written down in `20261219195800_reconcile_live_schema.sql`, as it is on live (to every role, like its three sibling rules; a visitor holds no `DELETE` on the table).
>
> The same file brings the rest of the folder and the live schema together: `docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md`, §6.
>
> **Update, 2026-12-20.** Five rules in the inventory of section 3 changed on live in `20261220065238_admin_people_rules_need_can_manage_users.sql` (the security plan, section 7.10): "Admins can view all profiles", "… students", "… parents", "… schools" and "… user_roles". Each is now for `{authenticated}` and asks for `canManageUsers`; a super admin passes whatever the flags say. Before, any active admin could read all five tables. The rows below say so.

---

## 1. Executive Summary

| Category | Count | Severity / Action |
| --- | ---: | --- |
| Live policies in `public` | 153 | Across 39 tables |
| High-churn policies (created in >= 3 migrations) | 1 | Low — consolidate only if table RLS is revisited |
| Dashboard-drift policies (live, absent from migrations) | 7 | **1 CRITICAL** (`subscriptions`), 6 medium (backfill into migrations) |
| Dead `DROP POLICY IF EXISTS` statements (never created in repo) | 2 | Informational — historical cleanup artifacts |

---

## 2. Flagged Findings

### 2.1 Dashboard Drift (Live Policies Absent from `supabase/migrations/`)

> **CRITICAL SECURITY FINDING (Remediated in `20261207213000_subscriptions_rls_cleanup.sql`):** `public.subscriptions` had a live policy `"Service role can manage subscriptions"` created outside migrations with `cmd = ALL`, `roles = {public}`, `qual = true`, `with_check = true`. Because `TO service_role` was omitted, Postgres defaulted to `TO public` (granting `anon` and `authenticated` full read/write/delete access to `subscriptions`). `20261207213000_subscriptions_rls_cleanup.sql` drops this policy (`service_role` bypasses RLS natively), scopes `"Parents can view own subscriptions"` to `TO authenticated`, and revokes client write/anon privileges.

| Table | Policy Name | Cmd | Roles | USING (`qual`) | Recommendation |
| --- | --- | --- | --- | --- | --- |
| `admin_invitations` | `Super admins can delete invitations` | `DELETE` | `{public}` | `(EXISTS ( SELECT 1 FROM admins WHERE ((admins.user_id = auth.uid()) AND (admins.is_super_admin = true) AND (admins.is...` | Codify in a forward migration (with explicit `TO authenticated`) so fresh environments match live. |
| `practice_assignments` | `Parents can create assignments` | `INSERT` | `{public}` | `—` | Codify in a forward migration (with explicit `TO authenticated`) so fresh environments match live. |
| `practice_assignments` | `Parents can view assignments they created` | `SELECT` | `{public}` | `(parent_id = ( SELECT parents.id FROM parents WHERE (parents.user_id = auth.uid())))` | Codify in a forward migration (with explicit `TO authenticated`) so fresh environments match live. |
| `practice_assignments` | `Students can update assignments assigned to them` | `UPDATE` | `{public}` | `(student_id = ( SELECT students.id FROM students WHERE (students.user_id = auth.uid())))` | Codify in a forward migration (with explicit `TO authenticated`) so fresh environments match live. |
| `practice_assignments` | `Students can view assignments assigned to them` | `SELECT` | `{public}` | `(student_id = ( SELECT students.id FROM students WHERE (students.user_id = auth.uid())))` | Codify in a forward migration (with explicit `TO authenticated`) so fresh environments match live. |
| `subscriptions` | `Parents can view own subscriptions` | `SELECT` | `{public}` | `(parent_id = ( SELECT parents.id FROM parents WHERE (parents.user_id = auth.uid())))` | Codify in a forward migration (with explicit `TO authenticated`) so fresh environments match live. |
| `subscriptions` | `Service role can manage subscriptions` | `ALL` | `{public}` | `true` | **DROP immediately** — `TO public` with `USING (true)` exposes all subscription rows; `service_role` bypasses RLS natively. |

### 2.2 Policy Churn (Created in >= 3 Migrations)

| Table | Policy Name | Count | Migrations |
| --- | --- | ---: | --- |
| `students` | `Schools can update their students` | 3 | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql`, `20260526090000_parent_student_accounts_assignments.sql`, `20261003120000_school_security_hardening.sql` |

*(Note: `students` / `"Schools can update their students"` converged cleanly in `20261003120000_school_security_hardening.sql` with explicit `TO authenticated` and class-ownership `WITH CHECK`. No squash recommended.)*

### 2.3 Dead `DROP POLICY IF EXISTS` Statements

Statements referencing a `(table, policyname)` pair never created in any earlier or same migration file (excluding intentional idempotent same-file `DROP` + `CREATE` pairs):

| Migration | Table | Policy Name | Explanation |
| --- | --- | --- | --- |
| `20261003120000_school_security_hardening.sql` | `school_classes` | `Schools can insert their classes` | Defensive drop for an alternate name never created in migrations (harmless no-op). |
| `20261201142000_schools_policy_cleanup.sql` | `schools` | `Authenticated users can view schools` | Dropped a dashboard-created policy (`schools` Phase 4.1 cleanup — valid live target, absent from git history). |

---

## 3. Complete Live Policy Inventory (All 39 Tables)

**How to read "Last Touched Migration".** It is the last file that names the policy, whether it creates it or drops it. **A `DROP` means the policy must not exist**: the row is then a policy that was live without a file, and the flag says so.

### `admin_audit_log` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Only admins can insert audit logs` | `INSERT` | `{public}` | `20251203053523_21c33ad3-1829-47c6-a288-c72d146ccc1a.sql` | — |
| `Admins can view audit logs` | `SELECT` | `{public}` | `20251203050650_add_admin_role.sql` | — |

### `admin_invitations` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Super admins can delete invitations` | `DELETE` | `{public}` | *None (live drift)* | DRIFT |
| `Super admins can create invitations` | `INSERT` | `{public}` | `20251204112500_create_admin_invitations.sql` | — |
| `Super admins can view all invitations` | `SELECT` | `{public}` | `20251204112500_create_admin_invitations.sql` | — |
| `Super admins can update invitations` | `UPDATE` | `{public}` | `20251204112500_create_admin_invitations.sql` | — |

### `admins` (5 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Super admins can delete admins` | `DELETE` | `{public}` | `20251203051000_9cbd07e5-9573-49ea-9a4a-8be0e6b18bf5.sql` | — |
| `Super admins can insert admins` | `INSERT` | `{public}` | `20251203051000_9cbd07e5-9573-49ea-9a4a-8be0e6b18bf5.sql` | — |
| `Admins can view own record` | `SELECT` | `{public}` | `20251203050650_add_admin_role.sql` | — |
| `Super admins can view all admins` | `SELECT` | `{public}` | `20251203051000_9cbd07e5-9573-49ea-9a4a-8be0e6b18bf5.sql` | — |
| `Super admins can update admins` | `UPDATE` | `{public}` | `20251203051000_9cbd07e5-9573-49ea-9a4a-8be0e6b18bf5.sql` | — |

### `arena_challenges` (3 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to challenges` | `ALL` | `{public}` | `20260926140000_create_arena_challenges.sql` | — |
| `Students can view challenges involving them` | `SELECT` | `{public}` | `20260926140000_create_arena_challenges.sql` | — |
| `Participants can update status only` | `UPDATE` | `{public}` | `20261002230000_server_authoritative_scoring_phase_b_rls_lockdown.sql` | — |

### `competitions` (5 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete competitions` | `DELETE` | `{public}` | `20251203090000_create_competitions.sql` | — |
| `Admins can insert competitions` | `INSERT` | `{public}` | `20251203090000_create_competitions.sql` | — |
| `Admins can view all competitions` | `SELECT` | `{public}` | `20251203090000_create_competitions.sql` | — |
| `Public can view active competitions` | `SELECT` | `{public}` | `20251203090000_create_competitions.sql` | — |
| `Admins can update competitions` | `UPDATE` | `{public}` | `20251203090000_create_competitions.sql` | — |

### `comprehension_passages_year6` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete year 6 passages` | `DELETE` | `{public}` | `20251203143252_add_comprehension_passages.sql` | — |
| `Admins can insert year 6 passages` | `INSERT` | `{public}` | `20251203143252_add_comprehension_passages.sql` | — |
| `Admins can view year 6 passages` | `SELECT` | `{authenticated}` | `20261130100000_question_bank_lockdown.sql` | — |
| `Admins can update year 6 passages` | `UPDATE` | `{public}` | `20251203143252_add_comprehension_passages.sql` | — |

### `comprehension_passages_year9` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete year 9 passages` | `DELETE` | `{public}` | `20251203143252_add_comprehension_passages.sql` | — |
| `Admins can insert year 9 passages` | `INSERT` | `{public}` | `20251203143252_add_comprehension_passages.sql` | — |
| `Admins can view year 9 passages` | `SELECT` | `{authenticated}` | `20261130100000_question_bank_lockdown.sql` | — |
| `Admins can update year 9 passages` | `UPDATE` | `{public}` | `20251203143252_add_comprehension_passages.sql` | — |

### `duplicate_question_ignore_pairs` (1 policy)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can manage duplicate ignore pairs` | `ALL` | `{authenticated}` | `20260914_question_deduplication_engine.sql` | — |

### `flagged_questions` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can view and manage flags` | `ALL` | `{authenticated}` | `20260628120000_create_flagged_questions.sql` | — |
| `Students can insert flags` | `INSERT` | `{authenticated}` | `20260628120000_create_flagged_questions.sql` | — |

### `league_cohort_members` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to cohort members` | `ALL` | `{public}` | `20260926130000_create_league_cohort_system.sql` | — |
| `Public/authenticated can view cohort members` | `SELECT` | `{public}` | `20260926130000_create_league_cohort_system.sql` | OPEN_TO_PUBLIC |

### `league_cohorts` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to cohorts` | `ALL` | `{public}` | `20260926130000_create_league_cohort_system.sql` | — |
| `Public/authenticated can view cohorts` | `SELECT` | `{public}` | `20260926130000_create_league_cohort_system.sql` | OPEN_TO_PUBLIC |

### `notifications` (3 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Users can insert notifications for themselves or their links` | `INSERT` | `{authenticated}` | `20261003180000_rpc_surface_hardening.sql` | — |
| `Users can view their own notifications` | `SELECT` | `{public}` | `20251118105556_28e1e769-e936-4abf-b1f5-87de39e73c20.sql` | — |
| `Users can update their own notifications` | `UPDATE` | `{public}` | `20251118105556_28e1e769-e936-4abf-b1f5-87de39e73c20.sql` | — |

### `parent_child_link_requests` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Parents can insert their own requests` | `INSERT` | `{public}` | `20251118105556_28e1e769-e936-4abf-b1f5-87de39e73c20.sql` | — |
| `Parents can view their own requests` | `SELECT` | `{public}` | `20251118105556_28e1e769-e936-4abf-b1f5-87de39e73c20.sql` | — |
| `Students can view requests for them` | `SELECT` | `{public}` | `20251118105556_28e1e769-e936-4abf-b1f5-87de39e73c20.sql` | — |
| `Students can update requests for them` | `UPDATE` | `{public}` | `20251118105556_28e1e769-e936-4abf-b1f5-87de39e73c20.sql` | — |

### `parent_weekly_digests` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to digests` | `ALL` | `{public}` | `20260926160000_phase3_ecosystem_and_parent_digests.sql` | — |
| `Parents can insert own digests` | `INSERT` | `{public}` | `20260926160000_phase3_ecosystem_and_parent_digests.sql` | — |
| `Parents can view own digests` | `SELECT` | `{public}` | `20260926160000_phase3_ecosystem_and_parent_digests.sql` | — |
| `Parents can update own digests` | `UPDATE` | `{public}` | `20260926160000_phase3_ecosystem_and_parent_digests.sql` | — |

### `parents` (3 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Parents can insert own record` | `INSERT` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |
| `Admins can view all parents` | `SELECT` | `{authenticated}` | `20261220065238_admin_people_rules_need_can_manage_users.sql` | asks for `canManageUsers`; a super admin passes |
| `Parents can view own record` | `SELECT` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |

### `practice_assignments` (10 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Schools can delete assignments they created` | `DELETE` | `{public}` | `20260901_school_assignments_and_settings.sql` | — |
| `Parents can create assignments` | `INSERT` | `{public}` | *None (live drift)* | DRIFT |
| `Schools can create assignments` | `INSERT` | `{public}` | `20260901_school_assignments_and_settings.sql` | — |
| `Teachers can create assignments for their led classes` | `INSERT` | `{authenticated}` | `20261004140000_teacher_lead_class_scope.sql` | — |
| `Parents can view assignments they created` | `SELECT` | `{public}` | *None (live drift)* | DRIFT |
| `Schools can view assignments they created` | `SELECT` | `{public}` | `20260901_school_assignments_and_settings.sql` | — |
| `Students can view assignments assigned to them` | `SELECT` | `{public}` | *None (live drift)* | DRIFT |
| `Teachers can view their led classes' assignments` | `SELECT` | `{authenticated}` | `20261004140000_teacher_lead_class_scope.sql` | — |
| `Schools can update assignments they created` | `UPDATE` | `{public}` | `20260901_school_assignments_and_settings.sql` | — |
| `Students can update assignments assigned to them` | `UPDATE` | `{public}` | *None (live drift)* | DRIFT |

### `profiles` (6 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can view all profiles` | `SELECT` | `{authenticated}` | `20261220065238_admin_people_rules_need_can_manage_users.sql` | asks for `canManageUsers`; a super admin passes |
| `Parents can view their children's profiles` | `SELECT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` | — |
| `Schools can view their students' profiles` | `SELECT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` | — |
| `Teachers can view their led classes' students' profiles` | `SELECT` | `{authenticated}` | `20261004140000_teacher_lead_class_scope.sql` | — |
| `Users can view own profile` | `SELECT` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |
| `Users can update own profile` | `UPDATE` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |

### `quiz_options_year6` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete year 6 options` | `DELETE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can insert year 6 options` | `INSERT` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can view year 6 quiz options` | `SELECT` | `{authenticated}` | `20261130100000_question_bank_lockdown.sql` | — |
| `Admins can update year 6 options` | `UPDATE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |

### `quiz_options_year9` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete year 9 options` | `DELETE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can insert year 9 options` | `INSERT` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can view year 9 quiz options` | `SELECT` | `{authenticated}` | `20261130100000_question_bank_lockdown.sql` | — |
| `Admins can update year 9 options` | `UPDATE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |

### `quiz_questions_year6` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete year 6 questions` | `DELETE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can insert year 6 questions` | `INSERT` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can view year 6 quiz questions` | `SELECT` | `{authenticated}` | `20261130100000_question_bank_lockdown.sql` | — |
| `Admins can update year 6 questions` | `UPDATE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |

### `quiz_questions_year9` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete year 9 questions` | `DELETE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can insert year 9 questions` | `INSERT` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |
| `Admins can view year 9 quiz questions` | `SELECT` | `{authenticated}` | `20261130100000_question_bank_lockdown.sql` | — |
| `Admins can update year 9 questions` | `UPDATE` | `{public}` | `20251203070000_admin_quiz_permissions.sql` | — |

### `quiz_results` (5 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can view all quiz results` | `SELECT` | `{public}` | `20251203080000_admin_analytics_permissions.sql` | — |
| `Parents can view their children's quiz results` | `SELECT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` | — |
| `Schools can view their students' quiz results` | `SELECT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` | — |
| `Students can view own quiz results` | `SELECT` | `{public}` | `20251107085341_1338e684-1bcd-404a-98ba-24f06e2e9764.sql` | — |
| `Teachers can view their led classes' results` | `SELECT` | `{authenticated}` | `20261004140000_teacher_lead_class_scope.sql` | — |

### `quiz_session_answers` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to quiz session answers` | `ALL` | `{public}` | `20261002220000_server_authoritative_scoring_phase_a.sql` | — |
| `Students can view own session answers` | `SELECT` | `{public}` | `20261002220000_server_authoritative_scoring_phase_a.sql` | — |

### `quiz_sessions` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to quiz sessions` | `ALL` | `{public}` | `20261002220000_server_authoritative_scoring_phase_a.sql` | — |
| `Students can view own quiz sessions` | `SELECT` | `{public}` | `20261002220000_server_authoritative_scoring_phase_a.sql` | — |

### `school_classes` (6 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to school_classes` | `ALL` | `{public}` | `20261002100000_create_school_classes_system.sql` | — |
| `Schools can delete own classes` | `DELETE` | `{public}` | `20261002100000_create_school_classes_system.sql` | — |
| `Schools can insert own classes` | `INSERT` | `{public}` | `20261002100000_create_school_classes_system.sql` | — |
| `Schools can view own classes` | `SELECT` | `{public}` | `20261002100000_create_school_classes_system.sql` | — |
| `Teachers can view their led classes` | `SELECT` | `{authenticated}` | `20261004140000_teacher_lead_class_scope.sql` | — |
| `Schools can update own classes` | `UPDATE` | `{public}` | `20261002100000_create_school_classes_system.sql` | — |

### `school_exams` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Schools can delete own exams` | `DELETE` | `{public}` | `20261002110000_create_school_exams_system.sql` | — |
| `Schools can insert own exams` | `INSERT` | `{authenticated}` | `20261003120000_school_security_hardening.sql` | — |
| `Schools can view own exams` | `SELECT` | `{public}` | `20261002110000_create_school_exams_system.sql` | — |
| `Schools can update own exams` | `UPDATE` | `{authenticated}` | `20261003120000_school_security_hardening.sql` | — |

### `school_teachers` (5 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Schools can delete own teachers` | `DELETE` | `{public}` | `20261002120000_create_school_teachers_system.sql` | — |
| `Schools can insert own teachers` | `INSERT` | `{public}` | `20261002120000_create_school_teachers_system.sql` | — |
| `Schools can view own teachers` | `SELECT` | `{public}` | `20261002120000_create_school_teachers_system.sql` | — |
| `Teachers can view own record` | `SELECT` | `{authenticated}` | `20261004120000_teacher_accounts.sql` | — |
| `Schools can update own teachers` | `UPDATE` | `{public}` | `20261002120000_create_school_teachers_system.sql` | — |

### `schools` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Schools can insert own record` | `INSERT` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |
| `Admins can view all schools` | `SELECT` | `{authenticated}` | `20261220065238_admin_people_rules_need_can_manage_users.sql` | asks for `canManageUsers`; a super admin passes |
| `Schools can view own record` | `SELECT` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |
| `Schools can update own record` | `UPDATE` | `{authenticated}` | `20261003120000_school_security_hardening.sql` | — |

### `student_badges` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to badges` | `ALL` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Parents can view linked children badges` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Public / authenticated users can view badges for showcases` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Students can view own badges` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |

### `student_certificates` (3 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to certificates` | `ALL` | `{public}` | `20260926160000_phase3_ecosystem_and_parent_digests.sql` | — |
| `Students can insert own certificates` | `INSERT` | `{public}` | `20260926160000_phase3_ecosystem_and_parent_digests.sql` | — |
| `Public / authenticated users can view certificates` | `SELECT` | `{public}` | `20260926160000_phase3_ecosystem_and_parent_digests.sql` | OPEN_TO_PUBLIC |

### `student_gamification_profile` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to gamification profiles` | `ALL` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Parents can view linked children gamification profile` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Public / authenticated users can view profiles for leaderboards` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Students can view own gamification profile` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |

### `student_points_ledger` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to points ledger` | `ALL` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Parents can view linked children points ledger` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Schools can view student points ledger` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Students can view own points ledger` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |

### `student_streaks` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Students can insert own streak` | `INSERT` | `{public}` | `20251107085341_1338e684-1bcd-404a-98ba-24f06e2e9764.sql` | — |
| `Admins can view all student streaks` | `SELECT` | `{public}` | `20251203080000_admin_analytics_permissions.sql` | — |
| `Students can view own streak` | `SELECT` | `{public}` | `20251107085341_1338e684-1bcd-404a-98ba-24f06e2e9764.sql` | — |
| `Students can update own streak` | `UPDATE` | `{public}` | `20251107085341_1338e684-1bcd-404a-98ba-24f06e2e9764.sql` | — |

### `student_topic_mastery` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins have full access to topic mastery` | `ALL` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Parents can view linked children topic mastery` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |
| `Schools can view linked students topic mastery` | `SELECT` | `{public}` | `20260926170000_school_hub_and_curriculum_heatmap.sql` | — |
| `Students can view own topic mastery` | `SELECT` | `{public}` | `20260926100000_student_gamification_system.sql` | — |

### `students` (9 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Students can insert own record` | `INSERT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` (a `DROP`) | **LIVE-ONLY, MUST NOT EXIST.** Any signed-in user could create their own student row. Dropped in `20261213021600_close_live_only_write_paths.sql`. |
| `Admins can view all students` | `SELECT` | `{authenticated}` | `20261220065238_admin_people_rules_need_can_manage_users.sql` | asks for `canManageUsers`; a super admin passes |
| `Parents can view their children` | `SELECT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` | — |
| `Schools can view their students` | `SELECT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` | — |
| `Students can view own record` | `SELECT` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |
| `Teachers can view their led classes' students` | `SELECT` | `{authenticated}` | `20261004140000_teacher_lead_class_scope.sql` | — |
| `Parents can update their children` | `UPDATE` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` | — |
| `Schools can update their students` | `UPDATE` | `{authenticated}` | `20261003120000_school_security_hardening.sql` | CHURN (3x) |
| `Students can update own record` | `UPDATE` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |

### `subjects` (5 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can delete subjects` | `DELETE` | `{authenticated}` | `20260926000000_create_subjects_system.sql` | — |
| `Admins can insert subjects` | `INSERT` | `{authenticated}` | `20260926000000_create_subjects_system.sql` | — |
| `Admins can view all subjects` | `SELECT` | `{authenticated}` | `20260926000000_create_subjects_system.sql` | — |
| `Public can view active subjects` | `SELECT` | `{public}` | `20260926000000_create_subjects_system.sql` | — |
| `Admins can update subjects` | `UPDATE` | `{authenticated}` | `20260926000000_create_subjects_system.sql` | — |

### `subscriptions` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Service role can manage subscriptions` | `ALL` | `{public}` | *None (live drift)* | DRIFT, OPEN_TO_PUBLIC |
| `Parents can view own subscriptions` | `SELECT` | `{public}` | *None (live drift)* | DRIFT |

### `system_settings` (2 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Admins can view all settings` | `SELECT` | `{public}` | `20251203100000_create_system_settings.sql` | — |
| `Admins can update settings` | `UPDATE` | `{public}` | `20251203100000_create_system_settings.sql` | — |

### `user_roles` (4 policies)

| Policy Name | Cmd | Roles | Last Touched Migration | Flags |
| --- | --- | --- | --- | --- |
| `Super admins can manage user_roles` | `ALL` | `{public}` | `20251203060000_admin_permissions.sql` | — |
| `System can insert roles` | `INSERT` | `{public}` | `20260526090000_parent_student_accounts_assignments.sql` (a `DROP`) | **LIVE-ONLY, MUST NOT EXIST.** Any signed-in user could give themselves the `admin` label. Dropped in `20261213021600_close_live_only_write_paths.sql`. |
| `Admins can view all user_roles` | `SELECT` | `{authenticated}` | `20261220065238_admin_people_rules_need_can_manage_users.sql` | asks for `canManageUsers`; a super admin passes |
| `Users can view own roles` | `SELECT` | `{public}` | `20251028060532_4075cd20-e430-48d2-aeab-8898774beaea.sql` | — |
