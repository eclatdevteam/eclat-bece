-- =====================================================================
-- S4  Minutes taken on an assignment.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, M13 and §10, item 10. An
-- assignment carries a time limit, but only the client's countdown kept it:
-- nothing recorded whether a child kept to it, and nothing refused late
-- work. The owner decided on 2026-12-13: record the time taken. Late work
-- is not refused.
--
-- 1. practice_assignments.minutes_taken. Whole minutes from the start of
--    the attempt (quiz_sessions.started_at, the database's own clock) to
--    the moment the work was handed in, counted up to the next minute and
--    never fewer than one. NULL for an assignment that is not completed,
--    that was completed before this file, or that was marked completed
--    without a quiz session.
--
-- 2. finalize_quiz_session, step 5, fills it when it completes an
--    assignment. Nothing else in the function changes: same arguments, same
--    answer, same who-may-call-it, so no Edge Function changes with it.
--
-- What the number means: wall-clock time. A child who starts an assignment,
-- closes the app and hands it in the next day has that day counted. The
-- client in the same pull request shows it next to the time allowed, to
-- the child in the result and to the parent in the assignment's details.
--
-- Not changed here: a student can still set an assignment's status to
-- "completed" through the table without a session. Nothing in the client
-- does that any more, and such an assignment gets no time and no score.
--
-- ROLLBACK: the previous definition and the two undo statements are in the
-- comment block at the end.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1.  the column
-- ---------------------------------------------------------------------
ALTER TABLE public.practice_assignments
  ADD COLUMN minutes_taken integer,
  ADD CONSTRAINT practice_assignments_minutes_taken_check
    CHECK (minutes_taken IS NULL OR minutes_taken >= 1);

COMMENT ON COLUMN public.practice_assignments.minutes_taken IS
  'Whole minutes from the start of the attempt to the moment the work was handed in, never fewer than one. Counted by the database when the assignment is completed. NULL for an assignment completed before 2026-12-13 or marked completed without a quiz session.';

-- ---------------------------------------------------------------------
-- 2.  finalize_quiz_session, step 5
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_quiz_session(p_session_id uuid, p_awards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_session public.quiz_sessions;
  v_student public.students;
  v_correct_count integer;
  v_total integer;
  v_percentage integer;
  v_result_id uuid;
  v_net_ep integer := COALESCE((p_awards->>'netSessionEP')::int, 0);
  v_ledger jsonb := COALESCE(p_awards->'ledgerEntries', '[]'::jsonb);
  v_profile_updates jsonb := COALESCE(p_awards->'profileUpdates', '{}'::jsonb);
BEGIN
  IF COALESCE(auth.jwt() ->> 'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: service_role required';
  END IF;

  SELECT qs.* INTO v_session
  FROM public.quiz_sessions qs
  WHERE qs.id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  -- Double-complete guard: claim the session atomically. A second call
  -- (retry, double click, parallel client) finds 0 rows and 409s.
  UPDATE public.quiz_sessions
    SET status = 'completing'
    WHERE id = p_session_id
      AND (status = 'in_progress'
           OR (status = 'completing' AND completed_at IS NULL AND started_at < now() - interval '5 minutes'));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_ALREADY_COMPLETED';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = v_session.student_id;
  SELECT count(*) INTO v_total FROM public.quiz_session_answers WHERE session_id = p_session_id;
  IF v_total = 0 THEN
    RAISE EXCEPTION 'Session has no recorded answers';
  END IF;
  SELECT count(*) INTO v_correct_count
  FROM public.quiz_session_answers WHERE session_id = p_session_id AND is_correct;
  v_percentage := round(v_correct_count::numeric * 100 / v_total)::int;

  -- 1. quiz_results
  INSERT INTO public.quiz_results (student_id, subject, score, total_questions, correct_answers)
  VALUES (
    v_student.id,
    CASE WHEN v_session.mode = 'daily_challenge' THEN 'Daily Challenge'
         ELSE COALESCE(v_session.subject, 'Mixed Topics') END,
    v_percentage,
    v_total,
    v_correct_count
  )
  RETURNING id INTO v_result_id;

  -- 2. points ledger (append-only journal; reference the new result)
  INSERT INTO public.student_points_ledger (student_id, amount, source_type, reference_id, metadata)
  SELECT
    v_student.id,
    (entry->>'amount')::int,
    entry->>'source_type',
    v_result_id,
    entry->'metadata'
  FROM jsonb_array_elements(v_ledger) AS entry
  WHERE COALESCE((entry->>'amount')::int, 0) <> 0;

  -- 3. gamification profile (engine-computed values applied verbatim)
  INSERT INTO public.student_gamification_profile AS p (student_id)
  VALUES (v_student.id)
  ON CONFLICT (student_id) DO NOTHING;

  UPDATE public.student_gamification_profile p
    SET
      lifetime_ep = p.lifetime_ep + v_net_ep,
      weekly_ep = p.weekly_ep + v_net_ep,
      monthly_ep = p.monthly_ep + v_net_ep,
      current_level = COALESCE((v_profile_updates->>'current_level')::int, p.current_level),
      streak_count = COALESCE((v_profile_updates->>'streak_count')::int, p.streak_count),
      longest_streak = COALESCE((v_profile_updates->>'longest_streak')::int, p.longest_streak),
      last_qualifying_date = COALESCE((v_profile_updates->>'last_qualifying_date')::date, p.last_qualifying_date),
      streak_shields = COALESCE((v_profile_updates->>'streak_shields')::int, p.streak_shields),
      last_daily_challenge_date = COALESCE(
        (v_profile_updates->>'last_daily_challenge_date')::date,
        p.last_daily_challenge_date),
      updated_at = now()
    WHERE p.student_id = v_student.id;

  -- 4. league cohort points
  PERFORM public.update_student_cohort_points(v_student.id, v_net_ep);

  -- 5. assignment completion: only an assignment that is still open and was
  --    given to the student of this session
  IF v_session.assignment_id IS NOT NULL THEN
    UPDATE public.practice_assignments
      SET status = 'completed',
          score = v_percentage,
          completed_at = now(),
          -- How long the child took, in whole minutes and never fewer than one:
          -- from the start of the attempt to the moment the work was handed in.
          -- The time allowed is not enforced here. Work that comes in late is
          -- recorded, not refused.
          minutes_taken = GREATEST(1, CEIL(EXTRACT(EPOCH FROM (now() - v_session.started_at)) / 60)::int)
      WHERE id = v_session.assignment_id
        AND student_id = v_student.id
        AND status <> 'completed';
  END IF;

  -- 6. Commit point: mark completed
  UPDATE public.quiz_sessions
    SET status = 'completed', completed_at = now()
    WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'quizResultId', v_result_id,
    'score', v_percentage,
    'totalQuestions', v_total,
    'correctAnswers', v_correct_count
  );
END;
$function$;

-- =====================================================================
-- ROLLBACK. Everything as it was on live before this file.
-- =====================================================================
/*
ALTER TABLE public.practice_assignments
  DROP CONSTRAINT IF EXISTS practice_assignments_minutes_taken_check;
ALTER TABLE public.practice_assignments
  DROP COLUMN IF EXISTS minutes_taken;

CREATE OR REPLACE FUNCTION public.finalize_quiz_session(p_session_id uuid, p_awards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_session public.quiz_sessions;
  v_student public.students;
  v_correct_count integer;
  v_total integer;
  v_percentage integer;
  v_result_id uuid;
  v_net_ep integer := COALESCE((p_awards->>'netSessionEP')::int, 0);
  v_ledger jsonb := COALESCE(p_awards->'ledgerEntries', '[]'::jsonb);
  v_profile_updates jsonb := COALESCE(p_awards->'profileUpdates', '{}'::jsonb);
BEGIN
  IF COALESCE(auth.jwt() ->> 'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: service_role required';
  END IF;

  SELECT qs.* INTO v_session
  FROM public.quiz_sessions qs
  WHERE qs.id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  -- Double-complete guard: claim the session atomically. A second call
  -- (retry, double click, parallel client) finds 0 rows and 409s.
  UPDATE public.quiz_sessions
    SET status = 'completing'
    WHERE id = p_session_id
      AND (status = 'in_progress'
           OR (status = 'completing' AND completed_at IS NULL AND started_at < now() - interval '5 minutes'));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_ALREADY_COMPLETED';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE id = v_session.student_id;
  SELECT count(*) INTO v_total FROM public.quiz_session_answers WHERE session_id = p_session_id;
  IF v_total = 0 THEN
    RAISE EXCEPTION 'Session has no recorded answers';
  END IF;
  SELECT count(*) INTO v_correct_count
  FROM public.quiz_session_answers WHERE session_id = p_session_id AND is_correct;
  v_percentage := round(v_correct_count::numeric * 100 / v_total)::int;

  -- 1. quiz_results
  INSERT INTO public.quiz_results (student_id, subject, score, total_questions, correct_answers)
  VALUES (
    v_student.id,
    CASE WHEN v_session.mode = 'daily_challenge' THEN 'Daily Challenge'
         ELSE COALESCE(v_session.subject, 'Mixed Topics') END,
    v_percentage,
    v_total,
    v_correct_count
  )
  RETURNING id INTO v_result_id;

  -- 2. points ledger (append-only journal; reference the new result)
  INSERT INTO public.student_points_ledger (student_id, amount, source_type, reference_id, metadata)
  SELECT
    v_student.id,
    (entry->>'amount')::int,
    entry->>'source_type',
    v_result_id,
    entry->'metadata'
  FROM jsonb_array_elements(v_ledger) AS entry
  WHERE COALESCE((entry->>'amount')::int, 0) <> 0;

  -- 3. gamification profile (engine-computed values applied verbatim)
  INSERT INTO public.student_gamification_profile AS p (student_id)
  VALUES (v_student.id)
  ON CONFLICT (student_id) DO NOTHING;

  UPDATE public.student_gamification_profile p
    SET
      lifetime_ep = p.lifetime_ep + v_net_ep,
      weekly_ep = p.weekly_ep + v_net_ep,
      monthly_ep = p.monthly_ep + v_net_ep,
      current_level = COALESCE((v_profile_updates->>'current_level')::int, p.current_level),
      streak_count = COALESCE((v_profile_updates->>'streak_count')::int, p.streak_count),
      longest_streak = COALESCE((v_profile_updates->>'longest_streak')::int, p.longest_streak),
      last_qualifying_date = COALESCE((v_profile_updates->>'last_qualifying_date')::date, p.last_qualifying_date),
      streak_shields = COALESCE((v_profile_updates->>'streak_shields')::int, p.streak_shields),
      last_daily_challenge_date = COALESCE(
        (v_profile_updates->>'last_daily_challenge_date')::date,
        p.last_daily_challenge_date),
      updated_at = now()
    WHERE p.student_id = v_student.id;

  -- 4. league cohort points
  PERFORM public.update_student_cohort_points(v_student.id, v_net_ep);

  -- 5. assignment completion: only an assignment that is still open and was
  --    given to the student of this session
  IF v_session.assignment_id IS NOT NULL THEN
    UPDATE public.practice_assignments
      SET status = 'completed',
          score = v_percentage,
          completed_at = now()
      WHERE id = v_session.assignment_id
        AND student_id = v_student.id
        AND status <> 'completed';
  END IF;

  -- 6. Commit point: mark completed
  UPDATE public.quiz_sessions
    SET status = 'completed', completed_at = now()
    WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'quizResultId', v_result_id,
    'score', v_percentage,
    'totalQuestions', v_total,
    'correctAnswers', v_correct_count
  );
END;
$function$;
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
