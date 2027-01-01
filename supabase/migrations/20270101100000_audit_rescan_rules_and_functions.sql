-- =====================================================================
-- The re-scan of 2027-01-01: who may write what, and a turn guarded in
-- two steps.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, section 10, items 25, 27,
-- 28, 31 and 23.
--
-- Decided by the owner on 2027-01-01.
--
-- 1. support_message_log (item 25). send-support-email reads who is
--    sending from the signed-in caller and sends at most three messages
--    an hour for one account. The count is kept here. The table is for
--    the service role only: row-level security is on and there is no rule.
--
-- 2. respond_to_link_request (item 27). A link request was answered by
--    the browser in three writes that were not one transaction, with no
--    check that the request was still open or was made for the student
--    who clicked. One function does it now: the caller must be the
--    request's student, the request must be pending, a student who has a
--    parent is not linked to another one, and everything changes together.
--
-- 3. The rule for writing a notification (item 27). The old rule let a
--    parent write any notification to their own child, of any type and
--    with any content. A parent now writes two types only, each with the
--    id of a request or an assignment of their own; a student writes one
--    type, to their own parent. The old rule also refused a parent's
--    first request, because it looked for a child who was theirs already,
--    so a student was never asked in the browser: live held no link
--    request and no such notification. A rule reads the tables it names as
--    the caller does, and a parent cannot see the student row of a child
--    who is not theirs yet, nor a student the parents table. So the
--    comparison stands in may_send_linked_notification, a function with
--    its owner's rights, as has_permission does for the rules that ask
--    for a permission.
--
-- 4. The rule for filing a flag (item 28). It was true for any signed-in
--    user, for any student's id. It now asks that the flag is the
--    caller's own, and the trigger limits a student to twenty flags a day.
--
-- 5. The rule for answering a link request by hand (item 27). The browser
--    of the release before this file still writes the answer itself, so
--    the rule stays, tightened: only a pending request, only to accepted or
--    rejected, and the request must still be the caller's afterwards. This
--    database has no OLD row in the second half of a rule, so the pending
--    condition stands in the first half, which the old row goes through.
--
-- 6. remove_admin (item 31). Removing an administrator was three writes
--    from the browser, the audit entry among them. One function does it
--    for an active super admin, never on themselves, never on the last
--    active super admin, with the audit entry in the same transaction.
--
-- 7. submit_duel_turn (item 23). It read the challenge, checked that the
--    caller's score was empty, and later updated the row by id alone. The
--    update now carries the condition, and a turn that matched no row
--    returns the stored state and awards nothing.
--
-- A refusal raises with P0001, the ordinary code, or P0002 when something was
-- not found. P0004 is not used: it is the code of a failed assertion, which a
-- handler for other errors does not catch.

-- The two functions that existed are the ones on live with the lines named
-- changed: built from the live text, so nothing else in them moves.
--
-- ROLLBACK: the comment block at the end.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. The log of support messages, for the service role only
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.support_message_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_message_log_user_created
  ON public.support_message_log (user_id, created_at DESC);

ALTER TABLE public.support_message_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.support_message_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.support_message_log TO service_role;

-- ---------------------------------------------------------------------
-- 2. One function answers a link request
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.respond_to_link_request(p_request_id uuid, p_accept boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_student_id uuid;
  v_parent_id uuid;
  v_parent_user_id uuid;
  v_rows integer;
BEGIN
  -- The caller is read from the token. The request must be theirs.
  SELECT r.student_id, r.parent_id, p.user_id
    INTO v_student_id, v_parent_id, v_parent_user_id
  FROM public.parent_child_link_requests r
  JOIN public.parents p ON p.id = r.parent_id
  WHERE r.id = p_request_id
    AND EXISTS (SELECT 1 FROM public.students s WHERE s.id = r.student_id AND s.user_id = auth.uid());
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Link request not found' USING ERRCODE = 'P0002';
  END IF;

  -- A student who has a parent is not linked to another one. Checked before
  -- anything is written, so a refusal leaves the request as it was.
  IF p_accept AND EXISTS (SELECT 1 FROM public.students WHERE id = v_student_id AND parent_id IS NOT NULL) THEN
    RAISE EXCEPTION 'This student already has a linked parent' USING ERRCODE = 'P0001';
  END IF;

  -- The request leaves pending for its answer, and only from pending. A second
  -- call, or two in the same instant: the first moves it, the others match no row.
  UPDATE public.parent_child_link_requests
     SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END
   WHERE id = p_request_id AND status = 'pending';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'This link request was already answered' USING ERRCODE = 'P0001';
  END IF;

  IF p_accept THEN
    UPDATE public.students SET parent_id = v_parent_id WHERE id = v_student_id AND parent_id IS NULL;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'This student already has a linked parent' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES (v_parent_user_id, 'link_accepted', 'Link Request Accepted',
            'Your link request has been accepted!',
            jsonb_build_object('student_id', v_student_id));
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.respond_to_link_request(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_link_request(uuid, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. The rule for writing a notification
-- ---------------------------------------------------------------------
-- A rule reads the tables it names as the caller does: a row the caller
-- cannot see cannot be compared. A parent cannot see the student row of a
-- child who is not theirs yet, and a student cannot see the parents table.
-- So the comparison runs in a function with its owner's rights, as
-- has_permission does for the rules that ask for a permission. It answers
-- only about the caller's own requests, assignments and parent.
CREATE OR REPLACE FUNCTION public.may_send_linked_notification(p_user_id uuid, p_type text, p_metadata jsonb)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT CASE p_type
    -- a parent asking a student to link: the id is an open request of theirs for that student
    WHEN 'link_request' THEN EXISTS (
      SELECT 1 FROM public.parent_child_link_requests r
      WHERE r.id::text = p_metadata ->> 'request_id'
        AND r.status = 'pending'
        AND r.parent_id IN (SELECT id FROM public.parents WHERE user_id = auth.uid())
        AND r.student_id = (SELECT id FROM public.students WHERE user_id = p_user_id))
    -- a parent reminding their own child: the id is an assignment the parent gave that student
    WHEN 'parent_assignment' THEN EXISTS (
      SELECT 1 FROM public.practice_assignments a
      WHERE a.id::text = p_metadata ->> 'assignment_id'
        AND a.parent_id IN (SELECT id FROM public.parents WHERE user_id = auth.uid())
        AND a.student_id = (SELECT id FROM public.students WHERE user_id = p_user_id))
    -- a student telling their own parent that a request was accepted (the browser of the
    -- release before this file writes this one itself)
    WHEN 'link_accepted' THEN EXISTS (
      SELECT 1 FROM public.students s
      JOIN public.parents p ON p.id = s.parent_id
      WHERE s.user_id = auth.uid() AND p.user_id = p_user_id
        AND s.id::text = p_metadata ->> 'student_id')
    ELSE false
  END
$function$;

REVOKE ALL ON FUNCTION public.may_send_linked_notification(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.may_send_linked_notification(uuid, text, jsonb) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can insert notifications for themselves or their links" ON public.notifications;

CREATE POLICY "Users can insert notifications for themselves or their links"
  ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    -- every other write stands on a request, an assignment or a parent of the caller's
    OR public.may_send_linked_notification(user_id, type, metadata)
  );

-- ---------------------------------------------------------------------
-- 4. A flag is the caller's own, and twenty a day at most
-- ---------------------------------------------------------------------

DROP POLICY IF EXISTS "Students can insert flags" ON public.flagged_questions;

CREATE POLICY "Students can insert flags"
  ON public.flagged_questions
  FOR INSERT
  TO authenticated
  WITH CHECK (student_id = (SELECT s.id FROM public.students s WHERE s.user_id = auth.uid()));

-- ---------------------------------------------------------------------
-- 5. A link request answered by hand: pending only
-- ---------------------------------------------------------------------

DROP POLICY IF EXISTS "Students can update requests for them" ON public.parent_child_link_requests;

CREATE POLICY "Students can update requests for them"
  ON public.parent_child_link_requests
  FOR UPDATE
  USING (
    EXISTS ( SELECT 1 FROM public.students
      WHERE ((public.students.id = parent_child_link_requests.student_id) AND (public.students.user_id = auth.uid())))
    AND parent_child_link_requests.status = 'pending'
  )
  WITH CHECK (
    parent_child_link_requests.status IN ('accepted', 'rejected')
    AND EXISTS ( SELECT 1 FROM public.students
      WHERE ((public.students.id = parent_child_link_requests.student_id) AND (public.students.user_id = auth.uid())))
  );

-- ---------------------------------------------------------------------
-- 6. One function removes an administrator
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.remove_admin(p_admin_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_caller_admin_id uuid;
  v_target public.admins;
  v_target_email text;
  v_active_super_admins_left integer;
BEGIN
  -- The caller is read from the token.
  SELECT a.id INTO v_caller_admin_id
  FROM public.admins a
  WHERE a.user_id = auth.uid() AND a.is_active AND a.is_super_admin;
  IF v_caller_admin_id IS NULL THEN
    RAISE EXCEPTION 'Only active super administrators can remove an administrator' USING ERRCODE = '42501';
  END IF;

  -- The two rows are locked in one order, so that two super admins removing each
  -- other at the same instant cannot both succeed and leave none.
  PERFORM 1 FROM public.admins WHERE id IN (v_caller_admin_id, p_admin_id) ORDER BY id FOR UPDATE;

  SELECT * INTO v_target FROM public.admins WHERE id = p_admin_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Administrator not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_target.user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot remove your own administrator account' USING ERRCODE = 'P0001';
  END IF;

  IF v_target.is_super_admin AND v_target.is_active THEN
    SELECT count(*) INTO v_active_super_admins_left
    FROM public.admins
    WHERE is_super_admin AND is_active AND id <> p_admin_id;
    IF v_active_super_admins_left = 0 THEN
      RAISE EXCEPTION 'The last active super administrator cannot be removed' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT p.email INTO v_target_email FROM public.profiles p WHERE p.id = v_target.user_id;

  -- One transaction: the audit entry, the admin row and the admin role row stand or fall together.
  -- The sign-in and the profile stay: the person can still sign in, as an ordinary user.
  PERFORM public.log_admin_action_impl(
    v_caller_admin_id, 'delete_admin', 'admin', p_admin_id,
    jsonb_build_object('admin_name', v_target.full_name, 'admin_email', v_target_email)
  );
  DELETE FROM public.admins WHERE id = p_admin_id;
  DELETE FROM public.user_roles WHERE user_id = v_target.user_id AND role = 'admin';
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_admin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_admin(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7. The flag trigger, with the day's limit
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_flag_uploaded_by()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uploaded_by uuid;
  v_flags_today integer;
BEGIN
  -- A student may flag at most twenty questions a day. The count must see every
  -- row, so the function runs with its owner's rights. An insert by anybody
  -- but a signed-in student is not limited.
  IF EXISTS (SELECT 1 FROM public.students s WHERE s.user_id = auth.uid()) THEN
    SELECT count(*) INTO v_flags_today
    FROM public.flagged_questions f
    WHERE f.student_id = NEW.student_id
      AND f.created_at >= date_trunc('day', now());
    IF v_flags_today >= 20 THEN
      RAISE EXCEPTION 'You have flagged 20 questions today. Please try again tomorrow.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.class_year = 'year_9' THEN
    SELECT q.uploaded_by INTO v_uploaded_by
    FROM public.quiz_questions_year9 q
    WHERE q.id = NEW.question_id;
  ELSE
    SELECT q.uploaded_by INTO v_uploaded_by
    FROM public.quiz_questions_year6 q
    WHERE q.id = NEW.question_id;
  END IF;
  NEW.uploaded_by := v_uploaded_by;
  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------
-- 8. The turn of a duel, guarded in the statement that records it
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_duel_turn(p_challenge_id uuid, p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_student public.students;
  v_challenge public.arena_challenges;
  v_session public.quiz_sessions;
  v_is_challenger boolean;
  v_is_opponent boolean;
  v_score integer;
  v_time_taken integer;
  v_winner_id uuid := NULL;
  v_outcome text;
  v_caller_ep integer := 0;
  v_upset_bonus integer := 0;
  v_streak_bonus integer := 0;
  v_new_streak integer := 0;
  v_capped boolean := false;
  v_pair_today integer := 0;
  v_rows integer;
  v_breakdown jsonb := '[]'::jsonb;
  -- Both sides' payouts
  v_challenger_ep integer := 0;
  v_opponent_ep integer := 0;
  v_challenger_new_streak integer;
  v_opponent_new_streak integer;
  v_challenger_tier integer;
  v_opponent_tier integer;
  v_challenger_user_id uuid;
  v_opponent_user_id uuid;
  v_challenger_name text;
  v_opponent_name text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM public.expire_stale_arena_challenges();

  SELECT * INTO v_student FROM public.students WHERE user_id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not found';
  END IF;

  SELECT * INTO v_challenge FROM public.arena_challenges WHERE id = p_challenge_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  v_is_challenger := v_challenge.challenger_id = v_student.id;
  v_is_opponent := v_challenge.opponent_id = v_student.id;
  IF NOT (v_is_challenger OR v_is_opponent) THEN
    RAISE EXCEPTION 'Not a participant of this challenge';
  END IF;
  IF v_challenge.status = 'completed' THEN
    RAISE EXCEPTION 'Challenge already completed';
  END IF;
  IF v_challenge.status NOT IN ('pending', 'accepted') THEN
    RAISE EXCEPTION 'Challenge is no longer playable';
  END IF;

  -- Idempotency: if the caller's turn is already recorded, return the stored
  -- state without re-recording or re-awarding EP.
  IF (v_is_challenger AND v_challenge.challenger_score IS NOT NULL)
     OR (v_is_opponent AND v_challenge.opponent_score IS NOT NULL) THEN
    IF v_challenge.status = 'completed' THEN
      v_outcome := CASE
        WHEN v_challenge.winner_id IS NULL THEN 'draw'
        WHEN v_challenge.winner_id = v_student.id THEN 'win'
        ELSE 'loss'
      END;
      v_caller_ep := CASE WHEN v_is_challenger THEN v_challenge.challenger_ep ELSE v_challenge.opponent_ep END;
      RETURN jsonb_build_object('status', 'completed', 'resolved', true, 'outcome', v_outcome,
        'ep_awarded', v_caller_ep, 'capped', false, 'breakdown', '[]'::jsonb);
    END IF;
    RETURN jsonb_build_object('status', v_challenge.status, 'resolved', false);
  END IF;

  -- The turn must reference the caller's own completed session for this duel.
  SELECT * INTO v_session FROM public.quiz_sessions WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz session not found';
  END IF;
  IF v_session.student_id <> v_student.id THEN
    RAISE EXCEPTION 'Session does not belong to this student';
  END IF;
  IF v_session.arena_challenge_id IS DISTINCT FROM p_challenge_id THEN
    RAISE EXCEPTION 'Session does not belong to this challenge';
  END IF;
  IF v_session.status <> 'completed' OR v_session.completed_at IS NULL THEN
    RAISE EXCEPTION 'Quiz session is not completed';
  END IF;

  -- Score and duration come from the server record, never the client.
  SELECT count(*) INTO v_score
  FROM public.quiz_session_answers
  WHERE session_id = p_session_id AND is_correct;

  v_time_taken := GREATEST(0, EXTRACT(EPOCH FROM (v_session.completed_at - v_session.started_at))::integer);

  -- Record the caller's turn
  IF v_is_challenger THEN
    UPDATE public.arena_challenges
    SET challenger_score = v_score,
        challenger_time_taken = v_time_taken,
        status = CASE WHEN status = 'pending' THEN 'accepted' ELSE status END
    WHERE id = p_challenge_id AND challenger_score IS NULL;
  ELSE
    UPDATE public.arena_challenges
    SET opponent_score = v_score,
        opponent_time_taken = v_time_taken,
        status = CASE WHEN status = 'pending' THEN 'accepted' ELSE status END
    WHERE id = p_challenge_id AND opponent_score IS NULL;
  END IF;

  -- The update carries the condition that the check above relied on, so two
  -- calls in the same instant cannot both pass it. A turn that matched no row
  -- was recorded by another call in the meantime: return the stored state and
  -- award nothing.
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    SELECT * INTO v_challenge FROM public.arena_challenges WHERE id = p_challenge_id;
    IF v_challenge.status = 'completed' THEN
      v_outcome := CASE
        WHEN v_challenge.winner_id IS NULL THEN 'draw'
        WHEN v_challenge.winner_id = v_student.id THEN 'win'
        ELSE 'loss'
      END;
      v_caller_ep := CASE WHEN v_is_challenger THEN v_challenge.challenger_ep ELSE v_challenge.opponent_ep END;
      RETURN jsonb_build_object('status', 'completed', 'resolved', true, 'outcome', v_outcome,
        'ep_awarded', v_caller_ep, 'capped', false, 'breakdown', '[]'::jsonb);
    END IF;
    RETURN jsonb_build_object('status', v_challenge.status, 'resolved', false);
  END IF;

  -- If both turns are in, resolve the duel server-side
  SELECT * INTO v_challenge FROM public.arena_challenges WHERE id = p_challenge_id;
  IF v_challenge.challenger_score IS NULL OR v_challenge.opponent_score IS NULL THEN
    RETURN jsonb_build_object('status', v_challenge.status, 'resolved', false);
  END IF;

  -- Winner: higher score; tie broken by faster time
  IF v_challenge.challenger_score > v_challenge.opponent_score
     OR (v_challenge.challenger_score = v_challenge.opponent_score
         AND COALESCE(v_challenge.challenger_time_taken, 0) < COALESCE(v_challenge.opponent_time_taken, 0)) THEN
    v_winner_id := v_challenge.challenger_id;
  ELSIF v_challenge.opponent_score > v_challenge.challenger_score
     OR (v_challenge.opponent_score = v_challenge.challenger_score
         AND COALESCE(v_challenge.opponent_time_taken, 0) < COALESCE(v_challenge.challenger_time_taken, 0)) THEN
    v_winner_id := v_challenge.opponent_id;
  END IF;

  -- Names/ids for notifications (both sides)
  SELECT s.user_id, COALESCE(p.full_name, p.username, 'A scholar')
    INTO v_challenger_user_id, v_challenger_name
  FROM public.students s JOIN public.profiles p ON p.id = s.user_id
  WHERE s.id = v_challenge.challenger_id;
  SELECT s.user_id, COALESCE(p.full_name, p.username, 'A scholar')
    INTO v_opponent_user_id, v_opponent_name
  FROM public.students s JOIN public.profiles p ON p.id = s.user_id
  WHERE s.id = v_challenge.opponent_id;

  -- Ensure gamification profiles exist before reading/writing tiers+streaks.
  INSERT INTO public.student_gamification_profile (student_id)
  VALUES (v_challenge.challenger_id), (v_challenge.opponent_id)
  ON CONFLICT (student_id) DO NOTHING;

  SELECT current_league_tier INTO v_challenger_tier FROM public.student_gamification_profile WHERE student_id = v_challenge.challenger_id;
  SELECT current_league_tier INTO v_opponent_tier FROM public.student_gamification_profile WHERE student_id = v_challenge.opponent_id;

  -- Anti-collusion cap (arenaEngine MAX_DAILY_MATCHES_PER_PAIR = 2): once a
  -- pair has completed 2 matches today, further matches still resolve (so the
  -- UI shows an honest result) but award 0 EP and leave streaks untouched.
  SELECT count(*) INTO v_pair_today
  FROM public.arena_challenges c
  WHERE c.status = 'completed'
    AND c.completed_at >= date_trunc('day', now())
    AND (
      (c.challenger_id = v_challenge.challenger_id AND c.opponent_id = v_challenge.opponent_id)
      OR (c.challenger_id = v_challenge.opponent_id AND c.opponent_id = v_challenge.challenger_id)
    );

  IF v_pair_today >= 2 THEN
    v_capped := true;

    UPDATE public.arena_challenges
    SET winner_id = v_winner_id,
        status = 'completed',
        completed_at = now(),
        challenger_ep = 0,
        opponent_ep = 0
    WHERE id = p_challenge_id;

    v_outcome := CASE
      WHEN v_winner_id IS NULL THEN 'draw'
      WHEN v_winner_id = v_student.id THEN 'win'
      ELSE 'loss'
    END;

    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES
      (v_challenger_user_id, 'duel_result', 'Duel complete',
        'Daily duel limit with ' || v_opponent_name || ' reached — today''s rematches award no EP.',
        jsonb_build_object('challenge_id', p_challenge_id, 'outcome', 'capped')),
      (v_opponent_user_id, 'duel_result', 'Duel complete',
        'Daily duel limit with ' || v_challenger_name || ' reached — today''s rematches award no EP.',
        jsonb_build_object('challenge_id', p_challenge_id, 'outcome', 'capped'));

    v_breakdown := jsonb_build_array(jsonb_build_object(
      'category', 'session_bonus',
      'label', 'Anti-Collusion Cap Reached',
      'amount', 0,
      'description', 'Daily limit of 2 matches between this pair reached. Further matches today yield 0 EP.'
    ));

    RETURN jsonb_build_object(
      'status', 'completed',
      'resolved', true,
      'outcome', v_outcome,
      'ep_awarded', 0,
      'upset_bonus', 0,
      'streak_bonus', 0,
      'new_win_streak', 0,
      'capped', true,
      'breakdown', v_breakdown
    );
  END IF;

  -- Base economy (arenaEngine ARENA_BASE_REWARDS)
  IF v_winner_id IS NULL THEN
    v_challenger_ep := 20;
    v_opponent_ep := 20;
    v_outcome := 'draw';
    -- Draw: streaks untouched
    SELECT duel_win_streak INTO v_challenger_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.challenger_id;
    SELECT duel_win_streak INTO v_opponent_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.opponent_id;
  ELSE
    -- Upset bonus (engine: winner at least 2 tiers below the loser)
    IF (v_winner_id = v_challenge.challenger_id AND v_challenger_tier <= v_opponent_tier - 2)
       OR (v_winner_id = v_challenge.opponent_id AND v_opponent_tier <= v_challenger_tier - 2) THEN
      v_upset_bonus := 25;
    END IF;

    -- Win streak: winner +1 (bonus at 3/5/10), loser resets to 0.
    SELECT duel_win_streak INTO v_challenger_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.challenger_id;
    SELECT duel_win_streak INTO v_opponent_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.opponent_id;

    IF v_winner_id = v_challenge.challenger_id THEN
      v_challenger_new_streak := v_challenger_new_streak + 1;
      v_opponent_new_streak := 0;
    ELSE
      v_opponent_new_streak := v_opponent_new_streak + 1;
      v_challenger_new_streak := 0;
    END IF;

    v_streak_bonus := CASE
      WHEN v_challenger_new_streak = 3 OR v_opponent_new_streak = 3 THEN 30
      WHEN v_challenger_new_streak = 5 OR v_opponent_new_streak = 5 THEN 75
      WHEN v_challenger_new_streak = 10 OR v_opponent_new_streak = 10 THEN 200
      ELSE 0
    END;

    v_challenger_ep := CASE WHEN v_winner_id = v_challenge.challenger_id THEN 50 + v_upset_bonus + v_streak_bonus ELSE 5 END;
    v_opponent_ep := CASE WHEN v_winner_id = v_challenge.opponent_id THEN 50 + v_upset_bonus + v_streak_bonus ELSE 5 END;
    v_outcome := CASE WHEN v_winner_id = v_student.id THEN 'win' ELSE 'loss' END;

    UPDATE public.student_gamification_profile
    SET duel_win_streak = CASE student_id
        WHEN v_challenge.challenger_id THEN v_challenger_new_streak
        ELSE v_opponent_new_streak END,
      updated_at = now()
    WHERE student_id IN (v_challenge.challenger_id, v_challenge.opponent_id);
  END IF;

  v_new_streak := CASE WHEN v_is_challenger THEN v_challenger_new_streak ELSE v_opponent_new_streak END;

  UPDATE public.arena_challenges
  SET winner_id = v_winner_id,
      status = 'completed',
      completed_at = now(),
      challenger_ep = v_challenger_ep,
      opponent_ep = v_opponent_ep
  WHERE id = p_challenge_id;

  v_caller_ep := CASE WHEN v_is_challenger THEN v_challenger_ep ELSE v_opponent_ep END;

  -- Caller's EP breakdown for the results ledger UI
  v_breakdown := jsonb_build_array(
    jsonb_build_object(
      'category', 'base',
      'label', CASE WHEN v_caller_ep > 0 AND v_outcome = 'win' THEN 'Arena Victory (+50 EP)'
                    WHEN v_outcome = 'draw' THEN 'Arena Tie (+20 EP)'
                    WHEN v_outcome = 'loss' THEN 'Arena Participation (+5 EP)'
                    ELSE 'Match result' END,
      'amount', CASE WHEN v_outcome = 'win' THEN 50 WHEN v_outcome = 'draw' THEN 20 ELSE 5 END,
      'description', 'Match result: ' || upper(v_outcome)
    )
  );
  IF v_upset_bonus > 0 AND (v_outcome = 'win' OR (v_is_challenger AND v_winner_id = v_challenge.challenger_id) OR (v_is_opponent AND v_winner_id = v_challenge.opponent_id)) THEN
    v_breakdown := v_breakdown || jsonb_build_array(jsonb_build_object(
      'category', 'session_bonus',
      'label', 'Upset Victory Bonus (+25 EP)',
      'amount', v_upset_bonus,
      'description', 'Defeated an opponent 2+ leagues above you!'
    ));
  END IF;
  IF v_streak_bonus > 0 AND v_caller_ep > 5 THEN
    v_breakdown := v_breakdown || jsonb_build_array(jsonb_build_object(
      'category', 'streak_bonus',
      'label', 'Arena Win Streak (' || v_new_streak || ' in a row)',
      'amount', v_streak_bonus,
      'description', 'Dominant competitive form: ' || v_new_streak || ' consecutive duel victories!'
    ));
  END IF;

  -- Award BOTH players through ledger + profile + league cohort. (The old
  -- version only ever paid the student making this final submit; the first
  -- player's EP existed only in the display columns.)
  INSERT INTO public.student_points_ledger (student_id, amount, source_type, reference_id, metadata)
  VALUES
    (v_challenge.challenger_id, v_challenger_ep, 'duel', p_challenge_id,
      jsonb_build_object('outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.challenger_id THEN 'win' ELSE 'loss' END,
        'score', v_challenge.challenger_score, 'upset_bonus', v_upset_bonus, 'streak_bonus', v_streak_bonus)),
    (v_challenge.opponent_id, v_opponent_ep, 'duel', p_challenge_id,
      jsonb_build_object('outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.opponent_id THEN 'win' ELSE 'loss' END,
        'score', v_challenge.opponent_score, 'upset_bonus', v_upset_bonus, 'streak_bonus', v_streak_bonus));

  UPDATE public.student_gamification_profile
  SET lifetime_ep = lifetime_ep + CASE student_id WHEN v_challenge.challenger_id THEN v_challenger_ep ELSE v_opponent_ep END,
      weekly_ep = weekly_ep + CASE student_id WHEN v_challenge.challenger_id THEN v_challenger_ep ELSE v_opponent_ep END,
      updated_at = now()
  WHERE student_id IN (v_challenge.challenger_id, v_challenge.opponent_id);

  PERFORM public.assign_student_to_weekly_cohort(v_challenge.challenger_id);
  PERFORM public.assign_student_to_weekly_cohort(v_challenge.opponent_id);
  PERFORM public.update_student_cohort_points(v_challenge.challenger_id, v_challenger_ep);
  PERFORM public.update_student_cohort_points(v_challenge.opponent_id, v_opponent_ep);

  -- Notify both players with their personal outcome.
  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (
      v_challenger_user_id,
      'duel_result',
      CASE WHEN v_winner_id IS NULL THEN 'Duel drawn!'
           WHEN v_winner_id = v_challenge.challenger_id THEN 'Arena victory!'
           ELSE 'Duel concluded' END,
      CASE
        WHEN v_winner_id IS NULL THEN 'Your ' || v_challenge.subject || ' duel vs ' || v_opponent_name || ' ended in a draw. +' || v_challenger_ep || ' EP.'
        WHEN v_winner_id = v_challenge.challenger_id THEN 'You beat ' || v_opponent_name || ' in your ' || v_challenge.subject || ' duel! +' || v_challenger_ep || ' EP.'
        ELSE v_opponent_name || ' won your ' || v_challenge.subject || ' duel. +' || v_challenger_ep || ' EP for showing up — rematch?' END,
      jsonb_build_object('challenge_id', p_challenge_id,
        'outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.challenger_id THEN 'win' ELSE 'loss' END)
    ),
    (
      v_opponent_user_id,
      'duel_result',
      CASE WHEN v_winner_id IS NULL THEN 'Duel drawn!'
           WHEN v_winner_id = v_challenge.opponent_id THEN 'Arena victory!'
           ELSE 'Duel concluded' END,
      CASE
        WHEN v_winner_id IS NULL THEN 'Your ' || v_challenge.subject || ' duel vs ' || v_challenger_name || ' ended in a draw. +' || v_opponent_ep || ' EP.'
        WHEN v_winner_id = v_challenge.opponent_id THEN 'You beat ' || v_challenger_name || ' in your ' || v_challenge.subject || ' duel! +' || v_opponent_ep || ' EP.'
        ELSE v_challenger_name || ' won your ' || v_challenge.subject || ' duel. +' || v_opponent_ep || ' EP for showing up — rematch?' END,
      jsonb_build_object('challenge_id', p_challenge_id,
        'outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.opponent_id THEN 'win' ELSE 'loss' END)
    );

  RETURN jsonb_build_object(
    'status', 'completed',
    'resolved', true,
    'outcome', v_outcome,
    'ep_awarded', v_caller_ep,
    'upset_bonus', v_upset_bonus,
    'streak_bonus', v_streak_bonus,
    'new_win_streak', v_new_streak,
    'capped', false,
    'breakdown', v_breakdown
  );
END;
$function$;

-- So that the API offers the three new functions at once.
NOTIFY pgrst, 'reload schema';

-- =====================================================================
-- ROLLBACK. Gives the two functions and the three rules their old text,
-- and removes what this file added. support_message_log is dropped: the
-- Edge Function then stops every mail, by design, until its earlier
-- version is deployed again.
-- =====================================================================
/*
DROP FUNCTION IF EXISTS public.respond_to_link_request(uuid, boolean);
DROP FUNCTION IF EXISTS public.remove_admin(uuid);
DROP TABLE IF EXISTS public.support_message_log;

DROP POLICY IF EXISTS "Students can insert flags" ON public.flagged_questions;
CREATE POLICY "Students can insert flags" ON public.flagged_questions
  FOR INSERT
  TO "authenticated"
  WITH CHECK (true);
DROP POLICY IF EXISTS "Students can update requests for them" ON public.parent_child_link_requests;
CREATE POLICY "Students can update requests for them" ON public.parent_child_link_requests
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM students
  WHERE ((students.id = parent_child_link_requests.student_id) AND (students.user_id = auth.uid())))));
DROP POLICY IF EXISTS "Users can insert notifications for themselves or their links" ON public.notifications;
CREATE POLICY "Users can insert notifications for themselves or their links" ON public.notifications
  FOR INSERT
  TO "authenticated"
  WITH CHECK (((user_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM (students s
     JOIN parents pa ON ((pa.id = s.parent_id)))
  WHERE ((s.user_id = notifications.user_id) AND (pa.user_id = auth.uid())))) OR (EXISTS ( SELECT 1
   FROM (students s
     JOIN parents pa ON ((pa.id = s.parent_id)))
  WHERE ((s.user_id = auth.uid()) AND (pa.user_id = notifications.user_id))))));
DROP FUNCTION IF EXISTS public.may_send_linked_notification(uuid, text, jsonb);
CREATE OR REPLACE FUNCTION public.set_flag_uploaded_by()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_uploaded_by uuid;
BEGIN
  IF NEW.class_year = 'year_9' THEN
    SELECT q.uploaded_by INTO v_uploaded_by
    FROM public.quiz_questions_year9 q
    WHERE q.id = NEW.question_id;
  ELSE
    SELECT q.uploaded_by INTO v_uploaded_by
    FROM public.quiz_questions_year6 q
    WHERE q.id = NEW.question_id;
  END IF;
  NEW.uploaded_by := v_uploaded_by;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.submit_duel_turn(p_challenge_id uuid, p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_student public.students;
  v_challenge public.arena_challenges;
  v_session public.quiz_sessions;
  v_is_challenger boolean;
  v_is_opponent boolean;
  v_score integer;
  v_time_taken integer;
  v_winner_id uuid := NULL;
  v_outcome text;
  v_caller_ep integer := 0;
  v_upset_bonus integer := 0;
  v_streak_bonus integer := 0;
  v_new_streak integer := 0;
  v_capped boolean := false;
  v_pair_today integer := 0;
  v_breakdown jsonb := '[]'::jsonb;
  -- Both sides' payouts
  v_challenger_ep integer := 0;
  v_opponent_ep integer := 0;
  v_challenger_new_streak integer;
  v_opponent_new_streak integer;
  v_challenger_tier integer;
  v_opponent_tier integer;
  v_challenger_user_id uuid;
  v_opponent_user_id uuid;
  v_challenger_name text;
  v_opponent_name text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM public.expire_stale_arena_challenges();

  SELECT * INTO v_student FROM public.students WHERE user_id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not found';
  END IF;

  SELECT * INTO v_challenge FROM public.arena_challenges WHERE id = p_challenge_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Challenge not found';
  END IF;

  v_is_challenger := v_challenge.challenger_id = v_student.id;
  v_is_opponent := v_challenge.opponent_id = v_student.id;
  IF NOT (v_is_challenger OR v_is_opponent) THEN
    RAISE EXCEPTION 'Not a participant of this challenge';
  END IF;
  IF v_challenge.status = 'completed' THEN
    RAISE EXCEPTION 'Challenge already completed';
  END IF;
  IF v_challenge.status NOT IN ('pending', 'accepted') THEN
    RAISE EXCEPTION 'Challenge is no longer playable';
  END IF;

  -- Idempotency: if the caller's turn is already recorded, return the stored
  -- state without re-recording or re-awarding EP.
  IF (v_is_challenger AND v_challenge.challenger_score IS NOT NULL)
     OR (v_is_opponent AND v_challenge.opponent_score IS NOT NULL) THEN
    IF v_challenge.status = 'completed' THEN
      v_outcome := CASE
        WHEN v_challenge.winner_id IS NULL THEN 'draw'
        WHEN v_challenge.winner_id = v_student.id THEN 'win'
        ELSE 'loss'
      END;
      v_caller_ep := CASE WHEN v_is_challenger THEN v_challenge.challenger_ep ELSE v_challenge.opponent_ep END;
      RETURN jsonb_build_object('status', 'completed', 'resolved', true, 'outcome', v_outcome,
        'ep_awarded', v_caller_ep, 'capped', false, 'breakdown', '[]'::jsonb);
    END IF;
    RETURN jsonb_build_object('status', v_challenge.status, 'resolved', false);
  END IF;

  -- The turn must reference the caller's own completed session for this duel.
  SELECT * INTO v_session FROM public.quiz_sessions WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz session not found';
  END IF;
  IF v_session.student_id <> v_student.id THEN
    RAISE EXCEPTION 'Session does not belong to this student';
  END IF;
  IF v_session.arena_challenge_id IS DISTINCT FROM p_challenge_id THEN
    RAISE EXCEPTION 'Session does not belong to this challenge';
  END IF;
  IF v_session.status <> 'completed' OR v_session.completed_at IS NULL THEN
    RAISE EXCEPTION 'Quiz session is not completed';
  END IF;

  -- Score and duration come from the server record, never the client.
  SELECT count(*) INTO v_score
  FROM public.quiz_session_answers
  WHERE session_id = p_session_id AND is_correct;

  v_time_taken := GREATEST(0, EXTRACT(EPOCH FROM (v_session.completed_at - v_session.started_at))::integer);

  -- Record the caller's turn
  IF v_is_challenger THEN
    UPDATE public.arena_challenges
    SET challenger_score = v_score,
        challenger_time_taken = v_time_taken,
        status = CASE WHEN status = 'pending' THEN 'accepted' ELSE status END
    WHERE id = p_challenge_id;
  ELSE
    UPDATE public.arena_challenges
    SET opponent_score = v_score,
        opponent_time_taken = v_time_taken,
        status = CASE WHEN status = 'pending' THEN 'accepted' ELSE status END
    WHERE id = p_challenge_id;
  END IF;

  -- If both turns are in, resolve the duel server-side
  SELECT * INTO v_challenge FROM public.arena_challenges WHERE id = p_challenge_id;
  IF v_challenge.challenger_score IS NULL OR v_challenge.opponent_score IS NULL THEN
    RETURN jsonb_build_object('status', v_challenge.status, 'resolved', false);
  END IF;

  -- Winner: higher score; tie broken by faster time
  IF v_challenge.challenger_score > v_challenge.opponent_score
     OR (v_challenge.challenger_score = v_challenge.opponent_score
         AND COALESCE(v_challenge.challenger_time_taken, 0) < COALESCE(v_challenge.opponent_time_taken, 0)) THEN
    v_winner_id := v_challenge.challenger_id;
  ELSIF v_challenge.opponent_score > v_challenge.challenger_score
     OR (v_challenge.opponent_score = v_challenge.challenger_score
         AND COALESCE(v_challenge.opponent_time_taken, 0) < COALESCE(v_challenge.challenger_time_taken, 0)) THEN
    v_winner_id := v_challenge.opponent_id;
  END IF;

  -- Names/ids for notifications (both sides)
  SELECT s.user_id, COALESCE(p.full_name, p.username, 'A scholar')
    INTO v_challenger_user_id, v_challenger_name
  FROM public.students s JOIN public.profiles p ON p.id = s.user_id
  WHERE s.id = v_challenge.challenger_id;
  SELECT s.user_id, COALESCE(p.full_name, p.username, 'A scholar')
    INTO v_opponent_user_id, v_opponent_name
  FROM public.students s JOIN public.profiles p ON p.id = s.user_id
  WHERE s.id = v_challenge.opponent_id;

  -- Ensure gamification profiles exist before reading/writing tiers+streaks.
  INSERT INTO public.student_gamification_profile (student_id)
  VALUES (v_challenge.challenger_id), (v_challenge.opponent_id)
  ON CONFLICT (student_id) DO NOTHING;

  SELECT current_league_tier INTO v_challenger_tier FROM public.student_gamification_profile WHERE student_id = v_challenge.challenger_id;
  SELECT current_league_tier INTO v_opponent_tier FROM public.student_gamification_profile WHERE student_id = v_challenge.opponent_id;

  -- Anti-collusion cap (arenaEngine MAX_DAILY_MATCHES_PER_PAIR = 2): once a
  -- pair has completed 2 matches today, further matches still resolve (so the
  -- UI shows an honest result) but award 0 EP and leave streaks untouched.
  SELECT count(*) INTO v_pair_today
  FROM public.arena_challenges c
  WHERE c.status = 'completed'
    AND c.completed_at >= date_trunc('day', now())
    AND (
      (c.challenger_id = v_challenge.challenger_id AND c.opponent_id = v_challenge.opponent_id)
      OR (c.challenger_id = v_challenge.opponent_id AND c.opponent_id = v_challenge.challenger_id)
    );

  IF v_pair_today >= 2 THEN
    v_capped := true;

    UPDATE public.arena_challenges
    SET winner_id = v_winner_id,
        status = 'completed',
        completed_at = now(),
        challenger_ep = 0,
        opponent_ep = 0
    WHERE id = p_challenge_id;

    v_outcome := CASE
      WHEN v_winner_id IS NULL THEN 'draw'
      WHEN v_winner_id = v_student.id THEN 'win'
      ELSE 'loss'
    END;

    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES
      (v_challenger_user_id, 'duel_result', 'Duel complete',
        'Daily duel limit with ' || v_opponent_name || ' reached — today''s rematches award no EP.',
        jsonb_build_object('challenge_id', p_challenge_id, 'outcome', 'capped')),
      (v_opponent_user_id, 'duel_result', 'Duel complete',
        'Daily duel limit with ' || v_challenger_name || ' reached — today''s rematches award no EP.',
        jsonb_build_object('challenge_id', p_challenge_id, 'outcome', 'capped'));

    v_breakdown := jsonb_build_array(jsonb_build_object(
      'category', 'session_bonus',
      'label', 'Anti-Collusion Cap Reached',
      'amount', 0,
      'description', 'Daily limit of 2 matches between this pair reached. Further matches today yield 0 EP.'
    ));

    RETURN jsonb_build_object(
      'status', 'completed',
      'resolved', true,
      'outcome', v_outcome,
      'ep_awarded', 0,
      'upset_bonus', 0,
      'streak_bonus', 0,
      'new_win_streak', 0,
      'capped', true,
      'breakdown', v_breakdown
    );
  END IF;

  -- Base economy (arenaEngine ARENA_BASE_REWARDS)
  IF v_winner_id IS NULL THEN
    v_challenger_ep := 20;
    v_opponent_ep := 20;
    v_outcome := 'draw';
    -- Draw: streaks untouched
    SELECT duel_win_streak INTO v_challenger_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.challenger_id;
    SELECT duel_win_streak INTO v_opponent_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.opponent_id;
  ELSE
    -- Upset bonus (engine: winner at least 2 tiers below the loser)
    IF (v_winner_id = v_challenge.challenger_id AND v_challenger_tier <= v_opponent_tier - 2)
       OR (v_winner_id = v_challenge.opponent_id AND v_opponent_tier <= v_challenger_tier - 2) THEN
      v_upset_bonus := 25;
    END IF;

    -- Win streak: winner +1 (bonus at 3/5/10), loser resets to 0.
    SELECT duel_win_streak INTO v_challenger_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.challenger_id;
    SELECT duel_win_streak INTO v_opponent_new_streak FROM public.student_gamification_profile WHERE student_id = v_challenge.opponent_id;

    IF v_winner_id = v_challenge.challenger_id THEN
      v_challenger_new_streak := v_challenger_new_streak + 1;
      v_opponent_new_streak := 0;
    ELSE
      v_opponent_new_streak := v_opponent_new_streak + 1;
      v_challenger_new_streak := 0;
    END IF;

    v_streak_bonus := CASE
      WHEN v_challenger_new_streak = 3 OR v_opponent_new_streak = 3 THEN 30
      WHEN v_challenger_new_streak = 5 OR v_opponent_new_streak = 5 THEN 75
      WHEN v_challenger_new_streak = 10 OR v_opponent_new_streak = 10 THEN 200
      ELSE 0
    END;

    v_challenger_ep := CASE WHEN v_winner_id = v_challenge.challenger_id THEN 50 + v_upset_bonus + v_streak_bonus ELSE 5 END;
    v_opponent_ep := CASE WHEN v_winner_id = v_challenge.opponent_id THEN 50 + v_upset_bonus + v_streak_bonus ELSE 5 END;
    v_outcome := CASE WHEN v_winner_id = v_student.id THEN 'win' ELSE 'loss' END;

    UPDATE public.student_gamification_profile
    SET duel_win_streak = CASE student_id
        WHEN v_challenge.challenger_id THEN v_challenger_new_streak
        ELSE v_opponent_new_streak END,
      updated_at = now()
    WHERE student_id IN (v_challenge.challenger_id, v_challenge.opponent_id);
  END IF;

  v_new_streak := CASE WHEN v_is_challenger THEN v_challenger_new_streak ELSE v_opponent_new_streak END;

  UPDATE public.arena_challenges
  SET winner_id = v_winner_id,
      status = 'completed',
      completed_at = now(),
      challenger_ep = v_challenger_ep,
      opponent_ep = v_opponent_ep
  WHERE id = p_challenge_id;

  v_caller_ep := CASE WHEN v_is_challenger THEN v_challenger_ep ELSE v_opponent_ep END;

  -- Caller's EP breakdown for the results ledger UI
  v_breakdown := jsonb_build_array(
    jsonb_build_object(
      'category', 'base',
      'label', CASE WHEN v_caller_ep > 0 AND v_outcome = 'win' THEN 'Arena Victory (+50 EP)'
                    WHEN v_outcome = 'draw' THEN 'Arena Tie (+20 EP)'
                    WHEN v_outcome = 'loss' THEN 'Arena Participation (+5 EP)'
                    ELSE 'Match result' END,
      'amount', CASE WHEN v_outcome = 'win' THEN 50 WHEN v_outcome = 'draw' THEN 20 ELSE 5 END,
      'description', 'Match result: ' || upper(v_outcome)
    )
  );
  IF v_upset_bonus > 0 AND (v_outcome = 'win' OR (v_is_challenger AND v_winner_id = v_challenge.challenger_id) OR (v_is_opponent AND v_winner_id = v_challenge.opponent_id)) THEN
    v_breakdown := v_breakdown || jsonb_build_array(jsonb_build_object(
      'category', 'session_bonus',
      'label', 'Upset Victory Bonus (+25 EP)',
      'amount', v_upset_bonus,
      'description', 'Defeated an opponent 2+ leagues above you!'
    ));
  END IF;
  IF v_streak_bonus > 0 AND v_caller_ep > 5 THEN
    v_breakdown := v_breakdown || jsonb_build_array(jsonb_build_object(
      'category', 'streak_bonus',
      'label', 'Arena Win Streak (' || v_new_streak || ' in a row)',
      'amount', v_streak_bonus,
      'description', 'Dominant competitive form: ' || v_new_streak || ' consecutive duel victories!'
    ));
  END IF;

  -- Award BOTH players through ledger + profile + league cohort. (The old
  -- version only ever paid the student making this final submit; the first
  -- player's EP existed only in the display columns.)
  INSERT INTO public.student_points_ledger (student_id, amount, source_type, reference_id, metadata)
  VALUES
    (v_challenge.challenger_id, v_challenger_ep, 'duel', p_challenge_id,
      jsonb_build_object('outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.challenger_id THEN 'win' ELSE 'loss' END,
        'score', v_challenge.challenger_score, 'upset_bonus', v_upset_bonus, 'streak_bonus', v_streak_bonus)),
    (v_challenge.opponent_id, v_opponent_ep, 'duel', p_challenge_id,
      jsonb_build_object('outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.opponent_id THEN 'win' ELSE 'loss' END,
        'score', v_challenge.opponent_score, 'upset_bonus', v_upset_bonus, 'streak_bonus', v_streak_bonus));

  UPDATE public.student_gamification_profile
  SET lifetime_ep = lifetime_ep + CASE student_id WHEN v_challenge.challenger_id THEN v_challenger_ep ELSE v_opponent_ep END,
      weekly_ep = weekly_ep + CASE student_id WHEN v_challenge.challenger_id THEN v_challenger_ep ELSE v_opponent_ep END,
      updated_at = now()
  WHERE student_id IN (v_challenge.challenger_id, v_challenge.opponent_id);

  PERFORM public.assign_student_to_weekly_cohort(v_challenge.challenger_id);
  PERFORM public.assign_student_to_weekly_cohort(v_challenge.opponent_id);
  PERFORM public.update_student_cohort_points(v_challenge.challenger_id, v_challenger_ep);
  PERFORM public.update_student_cohort_points(v_challenge.opponent_id, v_opponent_ep);

  -- Notify both players with their personal outcome.
  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (
      v_challenger_user_id,
      'duel_result',
      CASE WHEN v_winner_id IS NULL THEN 'Duel drawn!'
           WHEN v_winner_id = v_challenge.challenger_id THEN 'Arena victory!'
           ELSE 'Duel concluded' END,
      CASE
        WHEN v_winner_id IS NULL THEN 'Your ' || v_challenge.subject || ' duel vs ' || v_opponent_name || ' ended in a draw. +' || v_challenger_ep || ' EP.'
        WHEN v_winner_id = v_challenge.challenger_id THEN 'You beat ' || v_opponent_name || ' in your ' || v_challenge.subject || ' duel! +' || v_challenger_ep || ' EP.'
        ELSE v_opponent_name || ' won your ' || v_challenge.subject || ' duel. +' || v_challenger_ep || ' EP for showing up — rematch?' END,
      jsonb_build_object('challenge_id', p_challenge_id,
        'outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.challenger_id THEN 'win' ELSE 'loss' END)
    ),
    (
      v_opponent_user_id,
      'duel_result',
      CASE WHEN v_winner_id IS NULL THEN 'Duel drawn!'
           WHEN v_winner_id = v_challenge.opponent_id THEN 'Arena victory!'
           ELSE 'Duel concluded' END,
      CASE
        WHEN v_winner_id IS NULL THEN 'Your ' || v_challenge.subject || ' duel vs ' || v_challenger_name || ' ended in a draw. +' || v_opponent_ep || ' EP.'
        WHEN v_winner_id = v_challenge.opponent_id THEN 'You beat ' || v_challenger_name || ' in your ' || v_challenge.subject || ' duel! +' || v_opponent_ep || ' EP.'
        ELSE v_challenger_name || ' won your ' || v_challenge.subject || ' duel. +' || v_opponent_ep || ' EP for showing up — rematch?' END,
      jsonb_build_object('challenge_id', p_challenge_id,
        'outcome', CASE WHEN v_winner_id IS NULL THEN 'draw' WHEN v_winner_id = v_challenge.opponent_id THEN 'win' ELSE 'loss' END)
    );

  RETURN jsonb_build_object(
    'status', 'completed',
    'resolved', true,
    'outcome', v_outcome,
    'ep_awarded', v_caller_ep,
    'upset_bonus', v_upset_bonus,
    'streak_bonus', v_streak_bonus,
    'new_win_streak', v_new_streak,
    'capped', false,
    'breakdown', v_breakdown
  );
END;
$function$;
NOTIFY pgrst, 'reload schema';
*/
