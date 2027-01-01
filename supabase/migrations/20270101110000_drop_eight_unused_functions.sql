-- =====================================================================
-- Eight functions that nothing calls (plan section 10, items 22 and 30).
--
-- Read on live on 2027-01-01, before this file was written: no function
-- body, view, rule, trigger, column default, check constraint, scheduled
-- job or dependent object names any of the eight; no Edge Function
-- deployed on the project calls one; the client names them only in the
-- generated types, which are regenerated after this file.
--
-- The eight, and who could execute each on live:
--
--   calculate_level_from_ep(bigint)                       signed-in users and the service role
--   create_admin_from_invitation(text, text)              the service role
--   expire_old_invitations()                              the service role
--   finalize_admin_creation(uuid, uuid)                   the service role
--   get_user_unique_id(uuid)                              signed-in users and the service role
--   ignore_duplicate_question_pair(text, uuid, uuid)      signed-in users and the service role
--   lookup_school_by_code(text)                           the service role
--   unlink_student_from_school(uuid)                      signed-in users and the service role
--
-- Each runs with its owner's rights but calculate_level_from_ep. A door
-- that opens for nobody is best taken out.
--
-- Decided by the owner on 2027-01-01 ("the unused database functions").
--
-- ROLLBACK: the comment block at the end. It holds the definition of each
-- function as it was on live, and gives back its privileges.
-- =====================================================================

DROP FUNCTION IF EXISTS public.calculate_level_from_ep(bigint);
DROP FUNCTION IF EXISTS public.create_admin_from_invitation(text, text);
DROP FUNCTION IF EXISTS public.expire_old_invitations();
DROP FUNCTION IF EXISTS public.finalize_admin_creation(uuid, uuid);
DROP FUNCTION IF EXISTS public.get_user_unique_id(uuid);
DROP FUNCTION IF EXISTS public.ignore_duplicate_question_pair(text, uuid, uuid);
DROP FUNCTION IF EXISTS public.lookup_school_by_code(text);
DROP FUNCTION IF EXISTS public.unlink_student_from_school(uuid);

-- So that the API stops offering them at once.
NOTIFY pgrst, 'reload schema';

/*
-- ROLLBACK: the eight functions as they were on live on 2027-01-01.

CREATE OR REPLACE FUNCTION public.calculate_level_from_ep(p_lifetime_ep bigint)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(MAX(l), 1)::integer
  FROM generate_series(1, 100) AS l
  WHERE p_lifetime_ep >= public.get_required_ep_for_level(l)
$function$;
REVOKE ALL ON FUNCTION public.calculate_level_from_ep(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_level_from_ep(bigint) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_admin_from_invitation(_token text, _password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  invitation_record RECORD;
  new_user_id UUID;
  new_admin_id UUID;
  result JSONB;
BEGIN
  -- Get invitation details
  SELECT * INTO invitation_record
  FROM admin_invitations
  WHERE token = _token
    AND status = 'pending'
    AND expires_at > NOW()
  FOR UPDATE;

  -- Check if invitation exists and is valid
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Invalid or expired invitation'
    );
  END IF;

  -- Check if email already exists in profiles
  IF EXISTS (SELECT 1 FROM profiles WHERE email = invitation_record.target_email) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Email already registered'
    );
  END IF;

  -- Note: User creation with password must be done via Edge Function
  -- This function will be called AFTER user is created
  -- For now, return invitation details for Edge Function to use
  
  RETURN jsonb_build_object(
    'success', true,
    'invitation', jsonb_build_object(
      'id', invitation_record.id,
      'email', invitation_record.target_email,
      'full_name', invitation_record.full_name,
      'is_super_admin', invitation_record.is_super_admin,
      'invited_by', invitation_record.invited_by
    )
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.create_admin_from_invitation(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_admin_from_invitation(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.expire_old_invitations()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  expired_count INTEGER;
BEGIN
  UPDATE admin_invitations
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at < NOW();

  GET DIAGNOSTICS expired_count = ROW_COUNT;
  RETURN expired_count;
END;
$function$;
REVOKE ALL ON FUNCTION public.expire_old_invitations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_old_invitations() TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_admin_creation(_invitation_id uuid, _user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  invitation_record RECORD;
  new_admin_id UUID;
BEGIN
  -- Get invitation details
  SELECT * INTO invitation_record
  FROM admin_invitations
  WHERE id = _invitation_id
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invitation not found');
  END IF;

  -- Add admin role
  INSERT INTO user_roles (user_id, role)
  VALUES (_user_id, 'admin')
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Create admin record
  INSERT INTO admins (
    user_id,
    full_name,
    is_super_admin,
    created_by,
    is_active
  )
  VALUES (
    _user_id,
    invitation_record.full_name,
    invitation_record.is_super_admin,
    invitation_record.invited_by,
    TRUE
  )
  RETURNING id INTO new_admin_id;

  -- Update invitation status
  UPDATE admin_invitations
  SET status = 'accepted',
      accepted_at = NOW()
  WHERE id = _invitation_id;

  -- Log the acceptance
  PERFORM log_admin_action(
    invitation_record.invited_by,
    'accept_invitation',
    'admin',
    new_admin_id,
    jsonb_build_object(
      'invitation_id', _invitation_id,
      'new_admin_id', new_admin_id,
      'is_super_admin', invitation_record.is_super_admin
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'admin_id', new_admin_id,
    'is_super_admin', invitation_record.is_super_admin
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.finalize_admin_creation(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_admin_creation(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_user_unique_id(_user_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT unique_id FROM public.profiles WHERE id = _user_id
$function$;
REVOKE ALL ON FUNCTION public.get_user_unique_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_unique_id(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ignore_duplicate_question_pair(p_class_year text, p_question_id_1 uuid, p_question_id_2 uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id1 UUID;
  v_id2 UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT COALESCE(public.is_admin(auth.uid()), false) THEN
    RAISE EXCEPTION 'Unauthorized: Only administrators can ignore duplicate question pairs.';
  END IF;

  IF p_question_id_1 < p_question_id_2 THEN
    v_id1 := p_question_id_1;
    v_id2 := p_question_id_2;
  ELSE
    v_id1 := p_question_id_2;
    v_id2 := p_question_id_1;
  END IF;

  INSERT INTO public.duplicate_question_ignore_pairs (class_year, question_id_1, question_id_2, ignored_by)
  VALUES (p_class_year, v_id1, v_id2, auth.uid())
  ON CONFLICT (class_year, question_id_1, question_id_2) DO NOTHING;

  RETURN jsonb_build_object('success', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.ignore_duplicate_question_pair(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ignore_duplicate_question_pair(text, uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lookup_school_by_code(_school_code text)
 RETURNS TABLE(id uuid, school_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT id, school_name
  FROM public.schools
  WHERE school_code = _school_code
  LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.lookup_school_by_code(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_school_by_code(text) TO service_role;

CREATE OR REPLACE FUNCTION public.unlink_student_from_school(p_student_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_school_id uuid;
BEGIN
  SELECT s.id INTO v_school_id
  FROM public.schools s
  WHERE s.user_id = auth.uid()
  LIMIT 1;
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'Only schools can unlink students';
  END IF;

  UPDATE public.students
  SET school_id = NULL,
      class_id = NULL,
      updated_at = now()
  WHERE id = p_student_id
    AND school_id = v_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student is not linked to your school';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.unlink_student_from_school(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unlink_student_from_school(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
*/
