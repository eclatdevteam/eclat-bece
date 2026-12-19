-- =====================================================================
-- S2, the part release 3 does not close (docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md,
-- 3.5 and §10 item 10). Found on 2026-12-13 while checking S2.
--
-- M12  An assignment can be attempted again, and by another student.
--      start_quiz_session stored whatever assignment id it was given, and
--      finalize_quiz_session then marked that assignment completed with the
--      caller's score. So a student could take a completed assignment again
--      after reading its answers, and replace its score, its completion time
--      and its report. Another student could complete it if they had its id.
--      Now a session may name an assignment only if that assignment was given
--      to the caller and is not completed. An assignment is marked completed
--      only under the same two conditions.
--
-- M13  What an assignment contains is no longer the client's choice.
--      The database picks the questions when an assignment starts: the number
--      the assignment asks for, from its subject and topics, for the student's
--      class year. The ids the client sends for an assignment are not used.
--      The client already shows the questions the session returns, so it needs
--      no change for this.
--      Not in this file: the time limit of an assignment. It is still kept by
--      the client alone. That is the owner's decision (§10, item 10).
--
-- Both functions keep their privileges: CREATE OR REPLACE, never DROP.
-- Safe with the old client: it gets its questions from the session as before.
-- What changes for users: an assignment has one attempt. To let a child try
-- again, the parent assigns a new one. A completed assignment opened without
-- review=true gets "This assignment is not open for you".
--
-- ROLLBACK: the two functions as they were on live before this file are kept
-- in the comment block at the end. Copy them out of it and run them.
-- Body fingerprints before (md5 of the text between the dollar quotes):
--   start_quiz_session     c8ef1b5f2923133425627dfae214534f
--   finalize_quiz_session  9a660edd2571b122928b3df709209a70

-- ---------------------------------------------------------------------
-- M12, M13  start_quiz_session
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.start_quiz_session(p_mode text, p_question_ids uuid[], p_subject text DEFAULT NULL::text, p_topic text DEFAULT NULL::text, p_assignment_id uuid DEFAULT NULL::uuid, p_arena_challenge_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_student public.students;
  v_session_id uuid;
  v_today date := (now() AT TIME ZONE 'utc')::date;
  v_already_daily boolean := false;
  v_class_year public.class_year;
  v_questions jsonb;
  v_count integer;
  v_asg_subject text;
  v_asg_topics text[];
  v_asg_count integer;
  v_picked uuid[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_mode NOT IN ('practice', 'daily_challenge', 'duel') THEN
    RAISE EXCEPTION 'Invalid session mode';
  END IF;
  -- For an assignment the database picks the questions further down, so the client need not send any.
  IF p_assignment_id IS NULL
     AND (p_question_ids IS NULL OR array_length(p_question_ids, 1) IS NULL) THEN
    RAISE EXCEPTION 'No questions selected';
  END IF;
  IF array_length(p_question_ids, 1) > 100 THEN
    RAISE EXCEPTION 'Too many questions';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE user_id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not found';
  END IF;
  v_class_year := v_student.class_year;

  -- An assignment is attempted once, by the student it was given to. And the
  -- database decides what it contains: the number of questions it asks for,
  -- from its subject and topics, for the student's class year. For an assignment
  -- the question ids sent by the client are not used.
  IF p_assignment_id IS NOT NULL THEN
    SELECT subject, topics, num_questions INTO v_asg_subject, v_asg_topics, v_asg_count
    FROM public.practice_assignments
    WHERE id = p_assignment_id
      AND student_id = v_student.id
      AND status <> 'completed';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This assignment is not open for you';
    END IF;

    SELECT array_agg(id) INTO v_picked
    FROM (
      SELECT q.id
      FROM (
        SELECT id, subject, topic FROM public.quiz_questions_year9
        WHERE v_class_year = 'year_9'::public.class_year
        UNION ALL
        SELECT id, subject, topic FROM public.quiz_questions_year6
        WHERE v_class_year <> 'year_9'::public.class_year
      ) q
      WHERE q.subject = v_asg_subject
        AND q.topic = ANY (v_asg_topics)
      ORDER BY random()
      LIMIT LEAST(GREATEST(COALESCE(v_asg_count, 1), 1), 100)
    ) pick;
    IF v_picked IS NULL THEN
      RAISE EXCEPTION 'No questions are available for this assignment';
    END IF;

    p_question_ids := v_picked;
    p_subject := v_asg_subject;
    p_mode := 'practice';
  END IF;

  -- Daily-challenge lock is enforced HERE, server-side. (unchanged)
  IF p_mode = 'daily_challenge' THEN
    IF EXISTS (
      SELECT 1 FROM public.quiz_sessions
      WHERE student_id = v_student.id
        AND mode = 'daily_challenge'
        AND status = 'completed'
        AND (completed_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;
    IF NOT v_already_daily AND EXISTS (
      SELECT 1 FROM public.student_points_ledger
      WHERE student_id = v_student.id
        AND source_type = 'daily_challenge'
        AND (created_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;
    IF NOT v_already_daily AND EXISTS (
      SELECT 1 FROM public.quiz_results
      WHERE student_id = v_student.id
        AND subject = 'Daily Challenge'
        AND (completed_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;

    IF v_already_daily THEN
      UPDATE public.student_gamification_profile
      SET last_daily_challenge_date = v_today
      WHERE student_id = v_student.id
        AND (last_daily_challenge_date IS DISTINCT FROM v_today);
      RAISE EXCEPTION 'DAILY_CHALLENGE_ALREADY_COMPLETED';
    END IF;
  END IF;

  INSERT INTO public.quiz_sessions (student_id, mode, subject, topic, assignment_id, arena_challenge_id, question_ids)
  VALUES (v_student.id, p_mode, p_subject, p_topic, p_assignment_id, p_arena_challenge_id, p_question_ids)
  RETURNING id INTO v_session_id;

  -- Sanitized question payload: no correct_answer, no explanation, no
  -- is_correct. Explanations/correct_index arrive per-answer from
  -- submit_quiz_answer and at completion from the answer key.
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'question_text', q.question_text,
      'subject', q.subject,
      'topic', q.topic,
      'difficulty', q.difficulty,
      'image_url', q.image_url,
      'passage', CASE WHEN q.passage_id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'title', p.title,
          'passage_text', p.passage_text
        ) END,
      'options', (
        SELECT jsonb_agg(
          jsonb_build_object(
            'text', o.option_text,
            'image_url', o.image_url,
            'display_order', o.display_order
          ) ORDER BY o.display_order
        )
        FROM public.quiz_options_year6 o WHERE o.question_id = q.id
      )
    ) ORDER BY array_position(p_question_ids, q.id)
  ) INTO v_questions
  FROM public.quiz_questions_year6 q
  LEFT JOIN public.comprehension_passages_year6 p ON p.id = q.passage_id
  WHERE q.id = ANY (p_question_ids)
    AND v_class_year = 'year_6'::public.class_year;

  IF v_questions IS NULL THEN
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'question_text', q.question_text,
        'subject', q.subject,
        'topic', q.topic,
        'difficulty', q.difficulty,
        'image_url', q.image_url,
        'passage', CASE WHEN q.passage_id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'title', p.title,
            'passage_text', p.passage_text
          ) END,
        'options', (
          SELECT jsonb_agg(
            jsonb_build_object(
              'text', o.option_text,
              'image_url', o.image_url,
              'display_order', o.display_order
            ) ORDER BY o.display_order
          )
          FROM public.quiz_options_year9 o WHERE o.question_id = q.id
        )
      ) ORDER BY array_position(p_question_ids, q.id)
    ) INTO v_questions
    FROM public.quiz_questions_year9 q
    LEFT JOIN public.comprehension_passages_year9 p ON p.id = q.passage_id
    WHERE q.id = ANY (p_question_ids)
      AND v_class_year = 'year_9'::public.class_year;
  END IF;

  SELECT count(*) INTO v_count FROM jsonb_array_elements(COALESCE(v_questions, '[]'::jsonb));
  IF v_count <> array_length(p_question_ids, 1) THEN
    -- All requested questions must resolve in the caller's cohort tables;
    -- a mismatch means stale client ids or a cross-cohort probe.
    DELETE FROM public.quiz_sessions WHERE id = v_session_id;
    RAISE EXCEPTION 'Question set invalid for this student';
  END IF;

  RETURN jsonb_build_object(
    'session_id', v_session_id,
    'questions', COALESCE(v_questions, '[]'::jsonb)
  );
END;
$function$;

-- ---------------------------------------------------------------------
-- M12  finalize_quiz_session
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

-- =====================================================================
-- ROLLBACK. The two functions as they were on live before this file.
-- To undo the file, copy everything between the two marker lines and run it.
-- ---------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.start_quiz_session(p_mode text, p_question_ids uuid[], p_subject text DEFAULT NULL::text, p_topic text DEFAULT NULL::text, p_assignment_id uuid DEFAULT NULL::uuid, p_arena_challenge_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_student public.students;
  v_session_id uuid;
  v_today date := (now() AT TIME ZONE 'utc')::date;
  v_already_daily boolean := false;
  v_class_year public.class_year;
  v_questions jsonb;
  v_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_mode NOT IN ('practice', 'daily_challenge', 'duel') THEN
    RAISE EXCEPTION 'Invalid session mode';
  END IF;
  IF p_question_ids IS NULL OR array_length(p_question_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'No questions selected';
  END IF;
  IF array_length(p_question_ids, 1) > 100 THEN
    RAISE EXCEPTION 'Too many questions';
  END IF;

  SELECT * INTO v_student FROM public.students WHERE user_id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not found';
  END IF;
  v_class_year := v_student.class_year;

  -- Daily-challenge lock is enforced HERE, server-side. (unchanged)
  IF p_mode = 'daily_challenge' THEN
    IF EXISTS (
      SELECT 1 FROM public.quiz_sessions
      WHERE student_id = v_student.id
        AND mode = 'daily_challenge'
        AND status = 'completed'
        AND (completed_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;
    IF NOT v_already_daily AND EXISTS (
      SELECT 1 FROM public.student_points_ledger
      WHERE student_id = v_student.id
        AND source_type = 'daily_challenge'
        AND (created_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;
    IF NOT v_already_daily AND EXISTS (
      SELECT 1 FROM public.quiz_results
      WHERE student_id = v_student.id
        AND subject = 'Daily Challenge'
        AND (completed_at AT TIME ZONE 'utc')::date = v_today
    ) THEN
      v_already_daily := true;
    END IF;

    IF v_already_daily THEN
      UPDATE public.student_gamification_profile
      SET last_daily_challenge_date = v_today
      WHERE student_id = v_student.id
        AND (last_daily_challenge_date IS DISTINCT FROM v_today);
      RAISE EXCEPTION 'DAILY_CHALLENGE_ALREADY_COMPLETED';
    END IF;
  END IF;

  INSERT INTO public.quiz_sessions (student_id, mode, subject, topic, assignment_id, arena_challenge_id, question_ids)
  VALUES (v_student.id, p_mode, p_subject, p_topic, p_assignment_id, p_arena_challenge_id, p_question_ids)
  RETURNING id INTO v_session_id;

  -- Sanitized question payload: no correct_answer, no explanation, no
  -- is_correct. Explanations/correct_index arrive per-answer from
  -- submit_quiz_answer and at completion from the answer key.
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'question_text', q.question_text,
      'subject', q.subject,
      'topic', q.topic,
      'difficulty', q.difficulty,
      'image_url', q.image_url,
      'passage', CASE WHEN q.passage_id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'title', p.title,
          'passage_text', p.passage_text
        ) END,
      'options', (
        SELECT jsonb_agg(
          jsonb_build_object(
            'text', o.option_text,
            'image_url', o.image_url,
            'display_order', o.display_order
          ) ORDER BY o.display_order
        )
        FROM public.quiz_options_year6 o WHERE o.question_id = q.id
      )
    ) ORDER BY array_position(p_question_ids, q.id)
  ) INTO v_questions
  FROM public.quiz_questions_year6 q
  LEFT JOIN public.comprehension_passages_year6 p ON p.id = q.passage_id
  WHERE q.id = ANY (p_question_ids)
    AND v_class_year = 'year_6'::public.class_year;

  IF v_questions IS NULL THEN
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'question_text', q.question_text,
        'subject', q.subject,
        'topic', q.topic,
        'difficulty', q.difficulty,
        'image_url', q.image_url,
        'passage', CASE WHEN q.passage_id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'title', p.title,
            'passage_text', p.passage_text
          ) END,
        'options', (
          SELECT jsonb_agg(
            jsonb_build_object(
              'text', o.option_text,
              'image_url', o.image_url,
              'display_order', o.display_order
            ) ORDER BY o.display_order
          )
          FROM public.quiz_options_year9 o WHERE o.question_id = q.id
        )
      ) ORDER BY array_position(p_question_ids, q.id)
    ) INTO v_questions
    FROM public.quiz_questions_year9 q
    LEFT JOIN public.comprehension_passages_year9 p ON p.id = q.passage_id
    WHERE q.id = ANY (p_question_ids)
      AND v_class_year = 'year_9'::public.class_year;
  END IF;

  SELECT count(*) INTO v_count FROM jsonb_array_elements(COALESCE(v_questions, '[]'::jsonb));
  IF v_count <> array_length(p_question_ids, 1) THEN
    -- All requested questions must resolve in the caller's cohort tables;
    -- a mismatch means stale client ids or a cross-cohort probe.
    DELETE FROM public.quiz_sessions WHERE id = v_session_id;
    RAISE EXCEPTION 'Question set invalid for this student';
  END IF;

  RETURN jsonb_build_object(
    'session_id', v_session_id,
    'questions', COALESCE(v_questions, '[]'::jsonb)
  );
END;
$function$;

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
$function$;
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
