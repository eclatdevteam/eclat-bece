-- =====================================================================
-- Audit Phase 8 (Finding 3.13): Column-Grant Hygiene on Core User Tables
-- =====================================================================
-- Replaces blanket table-level UPDATE privileges on public.students,
-- public.parents, and public.profiles with explicit least-privilege
-- column grants (and revokes UPDATE from anon entirely):
--
--   * public.profiles:
--       Client call sites (StudentProfileSettings, ParentSettingsPage,
--       AdminSettingsPage) update only full_name, display_name,
--       avatar_url, email, and updated_at. Protects id, unique_id,
--       email_verified, username, and created_at.
--
--   * public.parents:
--       Zero client UPDATE call sites exist across src/. Revoke UPDATE
--       completely from anon and authenticated.
--
--   * public.students:
--       Client call sites update only parent_id (AccountSettingsDialog,
--       NotificationItem — guarded NULL->parent by BEFORE UPDATE trigger
--       enforce_student_self_update_rules) and class_id / class_year
--       (SchoolCreateDialogs, SchoolBulkStudentDialog — guarded by
--       "Schools can update their students" RLS policy and trigger).
--       Revoking table-level UPDATE locks down is_premium, school_id,
--       user_id, id, created_at, date_of_birth, and onboarding_completed
--       at the Postgres privilege layer (closing self/parent is_premium
--       tampering as well).
--
-- ROLLBACK:
--   GRANT UPDATE ON public.profiles TO anon, authenticated;
--   GRANT UPDATE ON public.parents TO anon, authenticated;
--   GRANT UPDATE ON public.students TO anon, authenticated;
-- =====================================================================

-- 1. public.profiles
REVOKE UPDATE ON public.profiles FROM anon, authenticated;
GRANT UPDATE (full_name, display_name, avatar_url, email, updated_at)
  ON public.profiles TO authenticated;

-- 2. public.parents (no client UPDATE paths)
REVOKE UPDATE ON public.parents FROM anon, authenticated;

-- 3. public.students
REVOKE UPDATE ON public.students FROM anon, authenticated;
GRANT UPDATE (parent_id, class_id, class_year, updated_at)
  ON public.students TO authenticated;
