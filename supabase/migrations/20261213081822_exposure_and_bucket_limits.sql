-- =====================================================================
-- S4  Exposure and bucket limits.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, §5: H5, N5, N4, and the
-- anonymous reads of the league tables. Each part can be undone on its own
-- with its piece of the ROLLBACK block.
--
-- 1. H5  Question images. Any signed-in user could upload, replace and
--    delete them. Only the admin question dialogs do that. An upload, a
--    change or a deletion now needs canManageQuestions, through the helper
--    has_permission that S3 added: a super admin passes, any other admin
--    passes when their row holds the flag. The three rules keep their text
--    and get names that say who they are for. Reading them does not change.
--
-- 2. N5  The avatars bucket took any file of any size. Now 2 MB, and JPEG,
--    PNG, WebP or GIF. New uploads only: the files that are there stay.
--
-- 3.     League tables. league_cohorts and league_cohort_members could be
--    read without signing in (22 and 25 rows on 2026-12-13). Their two
--    reading rules keep their names and now apply to signed-in users only.
--    Nothing in the client reads these tables without signing in.
--    A visitor who asks for them now meets the admin rule, which is open to
--    every role and calls is_admin, a function visitors may not run. So they
--    get the same refusal (42501) that every other table gives a visitor,
--    not an empty list. The admin rules themselves are not changed.
--
-- 4. N4  Functions that only the database itself should call were callable
--    through the API. Fifteen are closed to visitors and to signed-in users:
--    the twelve trigger functions, lookup_school_by_code,
--    expire_old_invitations and expire_stale_arena_challenges. A trigger
--    fires whether or not the caller may run its function, so nothing
--    changes for the triggers. The cron job runs expire_stale_arena_challenges
--    as postgres. None of the fifteen has a caller in the client or in the
--    Edge Functions. Three of the plan's list stay as they are:
--      generate_invitation_token   AddAdminDialog calls it (S3 repaired it).
--      get_public_leaderboard      The public home page shows it to visitors.
--                                  Closing it is the owner's decision and
--                                  needs a client change first (plan §10, 1).
--      get_user_unique_id          Not in the plan's list; left alone.
--
-- What changes for users: only an admin with the questions flag can upload,
-- change or delete a question image. An avatar over 2 MB or of another type
-- is refused; the client in the same pull request says so before the upload.
-- A visitor who is not signed in can no longer read the league tables.
--
-- ROLLBACK: everything as it was on live before this file is kept in the
-- comment block at the end, in the order of the parts above.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. H5  question images
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated users can upload question images" ON storage.objects;
CREATE POLICY "Admins can upload question images" ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'question-images' AND (SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Authenticated users can update question images" ON storage.objects;
CREATE POLICY "Admins can update question images" ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'question-images' AND (SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Authenticated users can delete question images" ON storage.objects;
CREATE POLICY "Admins can delete question images" ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'question-images' AND (SELECT public.has_permission('canManageQuestions')));

-- ---------------------------------------------------------------------
-- 2. N5  the avatars bucket
-- ---------------------------------------------------------------------
UPDATE storage.buckets
   SET file_size_limit = 2097152,
       allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
 WHERE id = 'avatars';

-- ---------------------------------------------------------------------
-- 3.  the league tables: signed-in users only
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Public/authenticated can view cohorts" ON public.league_cohorts;
CREATE POLICY "Public/authenticated can view cohorts" ON public.league_cohorts
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Public/authenticated can view cohort members" ON public.league_cohort_members;
CREATE POLICY "Public/authenticated can view cohort members" ON public.league_cohort_members
  FOR SELECT
  TO authenticated
  USING (true);

-- ---------------------------------------------------------------------
-- 4. N4  functions that only the database itself calls
-- ---------------------------------------------------------------------
-- The trigger functions. Each keeps its grant to postgres and service_role.
REVOKE EXECUTE ON FUNCTION public.enforce_notification_rate_limit() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_practice_assignment_rules() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_student_self_update_rules() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_admin_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_student_gamification() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_quiz_completion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_flag_uploaded_by() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_question_uploaded_by() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_school_teacher_email() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_teacher_class_ownership() FROM PUBLIC, anon, authenticated;

-- Three that nothing calls through the API.
REVOKE EXECUTE ON FUNCTION public.lookup_school_by_code(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_old_invitations() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_stale_arena_challenges() FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- ROLLBACK. Everything as it was on live before this file.
-- To undo one part, copy that part out of the comment and run it.
-- =====================================================================
/*
-- 1  question images
DROP POLICY IF EXISTS "Admins can upload question images" ON storage.objects;
CREATE POLICY "Authenticated users can upload question images" ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'question-images');

DROP POLICY IF EXISTS "Admins can update question images" ON storage.objects;
CREATE POLICY "Authenticated users can update question images" ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'question-images');

DROP POLICY IF EXISTS "Admins can delete question images" ON storage.objects;
CREATE POLICY "Authenticated users can delete question images" ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'question-images');

-- 2  the avatars bucket
UPDATE storage.buckets
   SET file_size_limit = NULL,
       allowed_mime_types = NULL
 WHERE id = 'avatars';

-- 3  the league tables
DROP POLICY IF EXISTS "Public/authenticated can view cohorts" ON public.league_cohorts;
CREATE POLICY "Public/authenticated can view cohorts" ON public.league_cohorts
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Public/authenticated can view cohort members" ON public.league_cohort_members;
CREATE POLICY "Public/authenticated can view cohort members" ON public.league_cohort_members
  FOR SELECT
  USING (true);

-- 4  functions. The first seven were closed to visitors already; the next
--    five were open to everyone.
GRANT EXECUTE ON FUNCTION public.enforce_notification_rate_limit() TO authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_practice_assignment_rules() TO authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_student_self_update_rules() TO authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_student_gamification() TO authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.handle_quiz_completion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.validate_teacher_class_ownership() TO authenticated;

GRANT EXECUTE ON FUNCTION public.handle_admin_updated_at() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_admin_updated_at() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_updated_at() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_updated_at() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_flag_uploaded_by() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_flag_uploaded_by() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_question_uploaded_by() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_question_uploaded_by() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_school_teacher_email() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_school_teacher_email() TO PUBLIC;

GRANT EXECUTE ON FUNCTION public.lookup_school_by_code(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expire_old_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_arena_challenges() TO authenticated;
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
