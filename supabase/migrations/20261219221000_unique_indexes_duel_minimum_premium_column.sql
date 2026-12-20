-- =====================================================================
-- S6  Two unique indexes, a minimum of thirty seconds for a duel, and the
-- column the premium path writes.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, 7.7 and 7.9.
--
-- Decided by the owner on 2026-12-19.
--
-- 1. Two unique indexes that 20260526090000 meant to create and live never
--    got (N18). S5 made the files follow live and parked the question.
--    - One active subscription per student. The only writer is upgrade-premium
--      in manage-student-account, which updates the active row or inserts one,
--      so it agrees with the rule.
--    - No two usernames that differ only in case. edit-username lower-cases
--      the name and looks for an exact match; the index closes the gap between
--      the check and the write.
--
-- 2. subscriptions, where the premium path writes (N19). Two things there
--    stop a parent's "payment" from succeeding, and S5 missed both.
--    - The column metadata, as 20260526090000 defined it. The Edge Function
--      writes it and live did not have it. S5 had dropped the column from the
--      end of the chain because nothing in the client uses it.
--    - The check on plan. Live allows 'standard' and 'premium' only; it was
--      made outside the files and is in none of them. The Edge Function
--      writes 'premium_annual'. The check now allows all three, and is
--      written down here. Nothing reads the value: the client types it as a
--      string and shows it.
--
-- 3. A duel lasts at least thirty seconds. One line in create_arena_challenge,
--    as the files had it. The client offers 2, 3 or 5 minutes; start_instant_duel
--    hands its own time to this function; a rematch copies the old value. So
--    one place covers every duel. The function is the one on live with that one
--    line changed: built from the live text, so nothing else in it moves.
--
-- ROLLBACK: the comment block at the end.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. The two unique indexes.
-- ---------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_one_active_per_student
  ON public.subscriptions (student_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower_unique
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2. subscriptions: the column and the check.
-- ---------------------------------------------------------------------
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_check;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_plan_check
  CHECK (plan IN ('standard', 'premium', 'premium_annual'));

-- ---------------------------------------------------------------------
-- 3. create_arena_challenge: the live body, with a minimum of thirty seconds.
--    CREATE OR REPLACE keeps the grants. (md5 of the body before:
--    1d271ada29c4b9d541fc529da415fcc0; after: 6dd3a4b0b915a9c2ddfab08ed10e5cb1.)
-- ---------------------------------------------------------------------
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
    GREATEST(30, COALESCE(p_max_time_seconds, 120)),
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

NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- ROLLBACK. Live as it was before this file. To undo one part, copy that
-- part out of the comment and run it.
-- =====================================================================
/*
DROP INDEX IF EXISTS public.idx_subscriptions_one_active_per_student;
DROP INDEX IF EXISTS public.idx_profiles_username_lower_unique;

ALTER TABLE public.subscriptions DROP COLUMN IF EXISTS metadata;

ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_check;
ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_plan_check CHECK (plan IN ('standard', 'premium'));

-- create_arena_challenge as it was on live.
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
NOTIFY pgrst, 'reload schema';
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
