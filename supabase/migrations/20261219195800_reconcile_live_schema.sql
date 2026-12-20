-- =====================================================================
-- S5, N7  The migration files and the live schema, reconciled.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, §6.
--
-- Live is not the same as the folder. Some files were applied by hand and
-- not to the letter (20260526090000 above all), and some things were made
-- in the dashboard and are in no file. So a fresh build from the folder
-- did not give the schema the client runs on.
--
-- What changes on live: parts 1 to 3.
--
-- 1.  Three rules on practice_assignments take the names the files use,
--     with the files' text. The meaning is the same as that of the three
--     live names they replace. The one difference is in the parents' create
--     rule: it now also requires that the student is the parent's child,
--     which the trigger enforce_practice_assignment_rules already checks.
--
-- 2.  N11. Parents get a read rule on student_streaks, with the expression
--     of their rule on student_topic_mastery. The report page reads the
--     table (src/pages/parent/ParentReportsPage.tsx:147), got nothing, and
--     fell back to the profile's streak count.
--
-- 3.  A student is told when practice is assigned to them. The trigger
--     on_practice_assignment_created was written in May and never deployed;
--     the client relies on it (src/components/AssignPracticeDialog.tsx:206).
--     Two things differ from the May text (20260526090000:388):
--       - the type is parent_assignment, the type the client already opens
--         the assignments page for (NotificationItem.tsx:113). With the
--         May type a tap would only mark the notification read;
--       - a notification that fails no longer stops the assignment. The
--         rate limit on notifications raises after fifty of one type for
--         one user in an hour.
--     The notification is written as the owner of the table: teachers and
--     schools assign practice too, and their insert rule on notifications
--     covers only a user's own row and their links.
--
-- What a fresh build needs and live does not: parts 4 and 5. Every
-- statement there is IF EXISTS, a guard, or a text that is already live's.
-- On live each is a no-op, and the rehearsal of this file checks that they
-- leave the catalog as it is.
--
-- 4.  In the files and never on live: eight rules, three triggers and a
--     function, nine indexes, five columns and one column type. They are
--     dropped at the end of the chain, so that a fresh build ends as live
--     is. The eight rules include "Parents can update their children's
--     assignments", which would let a parent write any column of an
--     assignment, the score included: no screen offers it. The function is
--     notify_practice_assignment_completed: complete-quiz-session already
--     writes that notification, so the trigger would double it. Two of the
--     nine indexes are unique ones (a username ignoring case, one active
--     subscription per student); they are a decision for the owner, in
--     plan §10, not a silent addition here.
--
-- 5.  On live and in no file: the column admin_invitations.permissions, the
--     foreign key students.user_id -> profiles.id, the rule "Super admins
--     can delete invitations", and the body of create_arena_challenge. The
--     body is the one on live today, written as it is. The version in the
--     files (20261012090100) is not deployed: it would add a minimum of
--     thirty seconds to a duel, change the default name, take the
--     challenger's name from an id the caller sends, and drop a guard
--     against a null opponent.
--
-- Not in this file, by the owner's decision of 2026-12-19: "Parents can
-- update their children's assignments" (no screen offers it, and it would
-- let a parent write the score), on_practice_assignment_completed (the
-- Edge Function complete-quiz-session already writes that notification),
-- and the two updated_at triggers (practice_assignments has no updated_at
-- on live).
--
-- The migration history was repaired the same day, outside this file: the
-- 16 files that were applied and never entered in supabase_migrations.
-- schema_migrations have their row (plan 10.5).
--
-- ROLLBACK: the comment block at the end.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. practice_assignments: the three live names become the files' names.
--    The live texts are in the ROLLBACK block.
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Parents can view assignments they created" ON public.practice_assignments;
DROP POLICY IF EXISTS "Parents can create assignments" ON public.practice_assignments;
DROP POLICY IF EXISTS "Students can view assignments assigned to them" ON public.practice_assignments;

DROP POLICY IF EXISTS "Parents can view their children's assignments" ON public.practice_assignments;
CREATE POLICY "Parents can view their children's assignments"
  ON public.practice_assignments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.parents p
      WHERE p.id = practice_assignments.parent_id
        AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Parents can create assignments for their children" ON public.practice_assignments;
CREATE POLICY "Parents can create assignments for their children"
  ON public.practice_assignments FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.parents p
      JOIN public.students s ON s.parent_id = p.id
      WHERE p.id = practice_assignments.parent_id
        AND s.id = practice_assignments.student_id
        AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Students can view own assignments" ON public.practice_assignments;
CREATE POLICY "Students can view own assignments"
  ON public.practice_assignments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = practice_assignments.student_id
        AND s.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------
-- 2. N11. Parents read the streaks of their own children.
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Parents can view their children's streaks" ON public.student_streaks;
CREATE POLICY "Parents can view their children's streaks"
  ON public.student_streaks
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.students s
      JOIN public.parents p ON p.id = s.parent_id
      WHERE s.id = student_streaks.student_id
        AND p.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------
-- 3. The student's notification when practice is assigned.
--    The function is replaced, then the trigger is created.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_practice_assignment_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- The student the task is for. A student row without a sign-in gets none.
  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  SELECT
    s.user_id,
    'parent_assignment',
    'New Practice Task',
    'You have a new ' || NEW.subject || ' practice task.',
    jsonb_build_object(
      'assignment_id', NEW.id,
      'student_id', NEW.student_id,
      'subject', NEW.subject
    )
  FROM public.students s
  WHERE s.id = NEW.student_id
    AND s.user_id IS NOT NULL;

  RETURN NEW;
EXCEPTION
  -- A notification is a courtesy. It must never stop the assignment.
  WHEN OTHERS THEN
    RAISE WARNING 'assignment %: the notification was not written: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$$;

-- A trigger fires whether or not the caller may run its function. Closed
-- to the API as the other trigger functions are (20261213081822, N4).
REVOKE EXECUTE ON FUNCTION public.notify_practice_assignment_created() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_practice_assignment_created ON public.practice_assignments;
CREATE TRIGGER on_practice_assignment_created
  AFTER INSERT ON public.practice_assignments
  FOR EACH ROW EXECUTE FUNCTION public.notify_practice_assignment_created();

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- 4. In the files and never on live. No-ops on live: each object is absent.
-- ---------------------------------------------------------------------
-- Rules: "Parents can update their children's assignments" (decision of the
-- owner, 2026-12-19), and the seven of plan 6.2.
DROP POLICY IF EXISTS "Parents can update their children's assignments" ON public.practice_assignments;
DROP POLICY IF EXISTS "Parents can view their children's schools" ON public.schools;
DROP POLICY IF EXISTS "Schools can view own record (existing)" ON public.schools;
DROP POLICY IF EXISTS "Students can view their own school" ON public.schools;
DROP POLICY IF EXISTS "Parents can view subscriptions for their children" ON public.subscriptions;
DROP POLICY IF EXISTS "Students can view own subscriptions" ON public.subscriptions;
DROP POLICY IF EXISTS "Users can view their own invitations" ON public.admin_invitations;
DROP POLICY IF EXISTS "Schools can create their classes" ON public.school_classes;

-- Triggers: the completion notification (doubled by complete-quiz-session)
-- and the two updated_at triggers. practice_assignments has no updated_at
-- on live, and the column goes below, so its trigger goes first.
DROP TRIGGER IF EXISTS on_practice_assignment_completed ON public.practice_assignments;
DROP FUNCTION IF EXISTS public.notify_practice_assignment_completed();
DROP TRIGGER IF EXISTS set_practice_assignments_updated_at ON public.practice_assignments;
DROP TRIGGER IF EXISTS set_subscriptions_updated_at ON public.subscriptions;

-- Indexes of 20260526090000 that live never had.
DROP INDEX IF EXISTS public.idx_profiles_username_lower_unique;
DROP INDEX IF EXISTS public.idx_students_parent_id;
DROP INDEX IF EXISTS public.idx_students_school_id;
DROP INDEX IF EXISTS public.idx_practice_assignments_student_id;
DROP INDEX IF EXISTS public.idx_practice_assignments_parent_id;
DROP INDEX IF EXISTS public.idx_practice_assignments_status;
DROP INDEX IF EXISTS public.idx_subscriptions_parent_id;
DROP INDEX IF EXISTS public.idx_subscriptions_student_id;
DROP INDEX IF EXISTS public.idx_subscriptions_one_active_per_student;

-- Columns the files add and live does not have. The client is built on
-- live's shape (types.ts is generated from live).
ALTER TABLE public.practice_assignments DROP COLUMN IF EXISTS updated_at;
ALTER TABLE public.school_classes
  DROP COLUMN IF EXISTS student_count,
  DROP COLUMN IF EXISTS average_score,
  DROP COLUMN IF EXISTS status;
ALTER TABLE public.subscriptions DROP COLUMN IF EXISTS metadata;

-- subscriptions.amount is numeric on live and integer in the files.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute a
    WHERE a.attrelid = 'public.subscriptions'::regclass
      AND a.attname = 'amount'
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND a.atttypid = 'int4'::regtype
  ) THEN
    ALTER TABLE public.subscriptions ALTER COLUMN amount TYPE numeric;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------
-- 5. On live and in no file. No-ops on live: each object is already there.
-- ---------------------------------------------------------------------
-- admin_invitations.permissions, with the default the dashboard gave it.
ALTER TABLE public.admin_invitations
  ADD COLUMN IF NOT EXISTS permissions JSONB
  DEFAULT '{"canManageUsers": false, "canViewAnalytics": true, "canManageQuestions": true, "canManageCompetitions": true}'::jsonb;

-- students.user_id also points at profiles.id: deleting a profile deletes
-- the student row. Checked by name, so that the key on live stays as it is.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'students_user_id_profiles_fkey'
  ) THEN
    ALTER TABLE public.students
      ADD CONSTRAINT students_user_id_profiles_fkey
      FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;
END;
$$;

-- "Super admins can delete invitations", as on live: to every role, like its
-- three sibling rules. A visitor holds no DELETE on the table, and the
-- expression needs auth.uid(). Dropped and recreated so that the statement
-- runs on a fresh build too.
DROP POLICY IF EXISTS "Super admins can delete invitations" ON public.admin_invitations;
CREATE POLICY "Super admins can delete invitations"
  ON public.admin_invitations
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.admins
      WHERE admins.user_id = auth.uid()
        AND admins.is_super_admin = true
        AND admins.is_active = true
    )
  );

-- create_arena_challenge: the body that is on live, as it is
-- (md5 of the body: 1d271ada29c4b9d541fc529da415fcc0). CREATE OR REPLACE
-- keeps the grants of the function. The minimum of thirty seconds that the
-- files have is the owner's decision: plan §10.
CREATE OR REPLACE FUNCTION public.create_arena_challenge(p_challenger_id uuid, p_opponent_id uuid, p_challenge_name text, p_subject text, p_topic text DEFAULT NULL::text, p_max_time_seconds integer DEFAULT 120, p_question_ids uuid[] DEFAULT NULL::uuid[], p_question_count integer DEFAULT 10)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_challenge_id uuid;
  v_challenger_class_year public.class_year;
  v_picked uuid[];
  v_missing integer;
  v_challenger_name text;
  v_opponent_user_id uuid;
  v_count integer;
BEGIN
  IF p_challenger_id IS NULL OR p_opponent_id IS NULL OR p_challenger_id = p_opponent_id THEN
    RAISE EXCEPTION 'Invalid duel participants';
  END IF;

  -- Only the signed-in student may issue a duel in their own name.
  IF NOT EXISTS (
    SELECT 1 FROM public.students
    WHERE id = p_challenger_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'You can only issue duels as yourself';
  END IF;

  SELECT class_year INTO v_challenger_class_year
  FROM public.students WHERE id = p_challenger_id;
  IF v_challenger_class_year IS NULL THEN
    RAISE EXCEPTION 'Challenger has no class year';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.students
    WHERE id = p_opponent_id AND class_year = v_challenger_class_year
  ) THEN
    RAISE EXCEPTION 'Opponent must be in the same class year as the challenger';
  END IF;

  IF p_question_ids IS NOT NULL AND COALESCE(array_length(p_question_ids, 1), 0) > 20 THEN
    p_question_ids := p_question_ids[1:20];
  END IF;

  IF p_question_ids IS NULL OR COALESCE(array_length(p_question_ids, 1), 0) = 0 THEN
    -- Server-side pick: random cohort questions for the subject (+ topics).
    SELECT array_agg(id) INTO v_picked
    FROM (
      SELECT q.id
      FROM (
        SELECT id, subject, topic FROM public.quiz_questions_year9
        WHERE v_challenger_class_year = 'year_9'::public.class_year
        UNION ALL
        SELECT id, subject, topic FROM public.quiz_questions_year6
        WHERE v_challenger_class_year <> 'year_9'::public.class_year
      ) q
      WHERE q.subject = p_subject
        AND (
          NULLIF(trim(p_topic), '') IS NULL
          OR trim(q.topic) = ANY(SELECT trim(t) FROM unnest(string_to_array(p_topic, ',')) AS t)
        )
      ORDER BY random()
      LIMIT LEAST(GREATEST(COALESCE(p_question_count, 10), 1), 20)
    ) pick;

    IF v_picked IS NULL THEN
      RAISE EXCEPTION 'No questions are available for % yet — try another subject or topic', p_subject;
    END IF;
    p_question_ids := v_picked;
  ELSE
    -- Explicit IDs must still be real, cohort-matched questions.
    IF v_challenger_class_year = 'year_9'::public.class_year THEN
      SELECT count(*) INTO v_missing
      FROM unnest(p_question_ids) AS qid
      WHERE NOT EXISTS (SELECT 1 FROM public.quiz_questions_year9 q WHERE q.id = qid);
    ELSE
      SELECT count(*) INTO v_missing
      FROM unnest(p_question_ids) AS qid
      WHERE NOT EXISTS (SELECT 1 FROM public.quiz_questions_year6 q WHERE q.id = qid);
    END IF;
    IF v_missing > 0 THEN
      RAISE EXCEPTION 'Challenge questions must belong to the challenger''s class year';
    END IF;
  END IF;

  INSERT INTO public.arena_challenges (
    challenger_id,
    opponent_id,
    challenge_name,
    subject,
    topic,
    max_time_seconds,
    question_ids,
    status
  ) VALUES (
    p_challenger_id,
    p_opponent_id,
    COALESCE(NULLIF(trim(p_challenge_name), ''), 'Duel of Minds'),
    p_subject,
    p_topic,
    COALESCE(p_max_time_seconds, 120),
    p_question_ids,
    'pending'
  )
  RETURNING id INTO v_challenge_id;

  -- Notify the opponent so the duel is never invisible.
  SELECT s.user_id INTO v_opponent_user_id
  FROM public.students s WHERE s.id = p_opponent_id;

  SELECT COALESCE(p.full_name, p.username, 'A classmate') INTO v_challenger_name
  FROM public.profiles p WHERE p.id = auth.uid();

  IF v_opponent_user_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES (
      v_opponent_user_id,
      'duel_challenge',
      'New duel challenge!',
      v_challenger_name || ' challenged you to a ' || p_subject || ' duel.',
      jsonb_build_object('challenge_id', v_challenge_id, 'challenger_name', v_challenger_name, 'subject', p_subject)
    );
  END IF;

  RETURN v_challenge_id;
END;
$function$;

-- =====================================================================
-- ROLLBACK. Live as it was before this file. Parts 4 and 5 changed
-- nothing on live. To undo one part, copy that part out and run it.
-- =====================================================================
/*
-- 1. The three rules under the names they had on live.
DROP POLICY IF EXISTS "Parents can view their children's assignments" ON public.practice_assignments;
DROP POLICY IF EXISTS "Parents can create assignments for their children" ON public.practice_assignments;
DROP POLICY IF EXISTS "Students can view own assignments" ON public.practice_assignments;
CREATE POLICY "Parents can view assignments they created" ON public.practice_assignments
  FOR SELECT
  USING ((parent_id = ( SELECT parents.id FROM parents WHERE (parents.user_id = auth.uid()))));
CREATE POLICY "Parents can create assignments" ON public.practice_assignments
  FOR INSERT
  WITH CHECK ((parent_id = ( SELECT parents.id FROM parents WHERE (parents.user_id = auth.uid()))));
CREATE POLICY "Students can view assignments assigned to them" ON public.practice_assignments
  FOR SELECT
  USING ((student_id = ( SELECT students.id FROM students WHERE (students.user_id = auth.uid()))));

-- 2. N11.
DROP POLICY IF EXISTS "Parents can view their children's streaks" ON public.student_streaks;

-- 3. The notification. Students are no longer told of a new assignment.
DROP TRIGGER IF EXISTS on_practice_assignment_created ON public.practice_assignments;
DROP FUNCTION IF EXISTS public.notify_practice_assignment_created();
NOTIFY pgrst, 'reload schema';

-- 5. "Super admins can delete invitations" and the body of create_arena_challenge
--    are the same as before this file: nothing to restore.
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
