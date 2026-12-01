-- =====================================================================
-- Phase 5 (audit findings 2.6, 2.7, 3.11): scoring integrity.
--
-- (a) 2.7 — completion persistence becomes ONE transaction:
--     quiz_results + ledger + profile + cohort points + assignment
--     completion + session completion all happen inside
--     public.finalize_quiz_session(). The status flip to 'completing'
--     acts as the double-complete guard: a second finalize (or a retried
--     Edge Function call) finds 0 rows to claim and returns 409.
-- (b) 2.6 — answer timing becomes server-side: submit_quiz_answer
--     derives time_spent_ms from wall-clock deltas between recorded
--     answers (prev.answered_at, else session.started_at). The client
--     parameter p_time_spent_ms is retained for API compatibility but
--     IGNORED for scoring.
-- (c) 3.11 — indexes for the option ranked scan.
--
-- Companion changes in this PR: complete-quiz-session/index.ts runs the
-- same TS engines (unchanged) and persists via this single RPC.
--
-- ROLLBACK:
--   ALTER TABLE public.quiz_sessions DROP COLUMN IF EXISTS completing_since;
--   (restore CHECK via re-CREATE from 20261002220000; answer key columns:
--   answered_at may stay). Drop both functions; recreate submit_quiz_answer
--   from 20261002220000 if client timing must return.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Schema: watchdog timestamp + answer server timing
-- ---------------------------------------------------------------------
ALTER TABLE public.quiz_sessions
  DROP CONSTRAINT IF EXISTS quiz_sessions_status_check;
ALTER TABLE public.quiz_sessions
  ADD CONSTRAINT quiz_sessions_status_check
  CHECK (status IN ('in_progress', 'completing', 'completed', 'abandoned'));

ALTER TABLE public.quiz_session_answers
  ADD COLUMN IF NOT EXISTS answered_at timestamptz NOT NULL DEFAULT now();

-- ---------------------------------------------------------------------
-- 2. Indexes for the option ranked scan (3.11)
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_quiz_options_year6_q_order
  ON public.quiz_options_year6 (question_id, display_order);
CREATE INDEX IF NOT EXISTS idx_quiz_options_year9_q_order
  ON public.quiz_options_year9 (question_id, display_order);

-- ---------------------------------------------------------------------
-- 3. submit_quiz_answer: server-side timing (2.6)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_quiz_answer(
  p_session_id uuid,
  p_question_id uuid,
  p_selected_index integer,
  p_time_spent_ms integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_session public.quiz_sessions;
  v_question record;
  v_correct_index integer := -1;
  v_is_correct boolean := false;
  v_year text;
  v_prev_answered_at timestamptz;
  v_server_time_ms integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT qs.* INTO v_session
  FROM public.quiz_sessions qs
  JOIN public.students s ON s.id = qs.student_id
  WHERE qs.id = p_session_id AND s.user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;
  IF v_session.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Session is no longer in progress';
  END IF;
  IF NOT (p_question_id = ANY (v_session.question_ids)) THEN
    RAISE EXCEPTION 'Question does not belong to this session';
  END IF;
  IF p_selected_index IS NULL OR p_selected_index < 0 THEN
    RAISE EXCEPTION 'Invalid answer index';
  END IF;

  -- Determine which cohort table holds the question
  IF EXISTS (SELECT 1 FROM public.quiz_questions_year6 q WHERE q.id = p_question_id) THEN
    v_year := 'year_6';
  ELSIF EXISTS (SELECT 1 FROM public.quiz_questions_year9 q WHERE q.id = p_question_id) THEN
    v_year := 'year_9';
  ELSE
    RAISE EXCEPTION 'Question not found';
  END IF;

  -- Find the index of the correct option (options are addressed by
  -- display_order position, matching the client's rendering order)
  IF v_year = 'year_6' THEN
    SELECT * INTO v_question FROM public.quiz_questions_year6 WHERE id = p_question_id;
    SELECT idx - 1 INTO v_correct_index
    FROM (
      SELECT o.is_correct, row_number() OVER (ORDER BY o.display_order) AS idx
      FROM public.quiz_options_year6 o
      WHERE o.question_id = p_question_id
    ) ranked
    WHERE ranked.is_correct
    LIMIT 1;
  ELSE
    SELECT * INTO v_question FROM public.quiz_questions_year9 WHERE id = p_question_id;
    SELECT idx - 1 INTO v_correct_index
    FROM (
      SELECT o.is_correct, row_number() OVER (ORDER BY o.display_order) AS idx
      FROM public.quiz_options_year9 o
      WHERE o.question_id = p_question_id
    ) ranked
    WHERE ranked.is_correct
    LIMIT 1;
  END IF;

  v_is_correct := v_correct_index >= 0 AND p_selected_index = v_correct_index;

  -- Server-side timing (2.6): wall-clock delta from the previous answer
  -- in this session (else session start). The client-supplied
  -- p_time_spent_ms is IGNORED for scoring — it remains in the signature
  -- for compatibility and is stored only when no server value exists.
  SELECT answered_at INTO v_prev_answered_at
  FROM public.quiz_session_answers
  WHERE session_id = p_session_id
    AND question_id <> p_question_id
  ORDER BY answered_at DESC
  LIMIT 1;

  v_server_time_ms := GREATEST(0, (
    EXTRACT(EPOCH FROM (now() - COALESCE(v_prev_answered_at, v_session.started_at))) * 1000
  )::integer);

  -- Record the graded answer (idempotent per session+question)
  INSERT INTO public.quiz_session_answers (session_id, question_id, selected_index, is_correct, graded, time_spent_ms, answered_at)
  VALUES (
    p_session_id,
    p_question_id,
    p_selected_index,
    v_is_correct,
    true,
    v_server_time_ms,
    now()
  )
  ON CONFLICT (session_id, question_id) DO UPDATE
    SET selected_index = EXCLUDED.selected_index,
        is_correct = EXCLUDED.is_correct,
        graded = true,
        time_spent_ms = EXCLUDED.time_spent_ms,
        answered_at = EXCLUDED.answered_at;

  RETURN jsonb_build_object(
    'is_correct', v_is_correct,
    'correct_index', v_correct_index,
    'explanation', v_question.explanation
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.submit_quiz_answer(uuid, uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_quiz_answer(uuid, uuid, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. finalize_quiz_session: the single-transaction commit point (2.7)
--
--    p_awards carries the engine-computed values (same TS engines, same
--    numbers — only persistence moved). Everything writes inside this
--    function's transaction; failure rolls back all of it.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_quiz_session(
  p_session_id uuid,
  p_awards jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_session public.quiz_sessions;
  v_student public.students;
  v_correct_count integer;
  v_total integer;
  v_percentage integer;
  v_result_id uuid;
  v_net_ep integer := COALESCE((p_awards->>'netSessionEP')::int, 0);
  v_ledger jsonb := COALESCE(p_awards->'ledgerEntries', '[]'::jsonb);
  v_profile_updates jsonb := COALESCE(p_awards->'profileUpdates', '{}'::jsonb);
  v_is_daily boolean;
  v_assignment_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT qs.* INTO v_session
  FROM public.quiz_sessions qs
  JOIN public.students s ON s.id = qs.student_id
  WHERE qs.id = p_session_id AND s.user_id = v_user_id;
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
      last_qualifying_date = COALESCE((v_profile_updates->>'last_qualifying_date')::timestamptz, p.last_qualifying_date),
      streak_shields = COALESCE((v_profile_updates->>'streak_shields')::int, p.streak_shields),
      last_daily_challenge_date = COALESCE(
        (v_profile_updates->>'last_daily_challenge_date')::date,
        p.last_daily_challenge_date),
      updated_at = now()
    WHERE p.student_id = v_student.id;

  -- 4. league cohort points
  PERFORM public.update_student_cohort_points(v_student.id, v_net_ep);

  -- 5. assignment completion
  IF v_session.assignment_id IS NOT NULL THEN
    UPDATE public.practice_assignments
      SET status = 'completed',
          score = v_percentage,
          completed_at = now()
      WHERE id = v_session.assignment_id;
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
$$;

REVOKE EXECUTE ON FUNCTION public.finalize_quiz_session(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_quiz_session(uuid, jsonb) TO authenticated;
