-- =====================================================================
-- S3  Invitations, admin permissions, certificates, audit entries.
-- docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, §4 (M6, M9, M8, N6, N13).
-- Each part can be undone on its own with its piece of the ROLLBACK block.
--
-- 1. M6  Invitations.
--    1a  generate_invitation_token has failed since the search paths were
--        pinned (20261129120000_function_hardening.sql). It calls
--        gen_random_bytes without a schema, and that function lives in
--        "extensions". So AddAdminDialog could not get past its third step.
--        The call now names the schema. Nothing else in it changes.
--    1b  get_invitation_details can be run by visitors again
--        (20261003180000_rpc_surface_hardening.sql took that away). The setup
--        page is used by people who have no account yet, so it has to be.
--        Every bad link now gets one answer, where the old body said whether
--        the invitation was accepted or had expired. It returns invited_by
--        too, which create-admin-user reads twice. It still returns json.
--
-- 2. M9  finalize_admin_creation has no caller, and it made any signed-in
--    user an admin. The service role keeps the right to call it.
--
-- 3. M8  The permission flags are now enforced by the database, as the admin
--    area already does: a super admin passes everything, any other admin
--    passes only what their row says. has_permission(_permission) is the one
--    helper. The rules that change, under their old names:
--      competitions                    insert, update, delete   canManageCompetitions
--      flagged_questions               "Admins can view and manage flags"   canManageFlags
--      the six question tables         insert, update, delete   canManageQuestions
--      system_settings                 "Admins can update settings"         super admin
--    Every rule for reading stays as it was. "Students can insert flags" stays.
--    The flags rule no longer goes through a role label in user_roles.
--    canManageUsers is not enforced here (§10).
--
-- 4. N6  Certificates. A signed-in student could insert one for themselves,
--    with any code, and anyone could list every certificate. Now the student,
--    their parents and admins can read them; only the service role writes,
--    through issue_certificate. verify_certificate is open to visitors and
--    returns what the certificate shows, nothing else.
--    The code is ECLAT-XXXX-XXXX: eight characters out of 31. The client made
--    four, about 900,000 a year, which anyone could go through.
--    Nothing issues a certificate today. That decision is §10, item 12.
--
-- 5. N13 log_admin_action. A signed-in admin's entry now carries that admin's
--    own row, whichever id was sent. The service role names the admin itself.
--
-- What changes for users: inviting an admin works again, from the dialog to
-- the setup page. The five admins keep everything they have: four are super,
-- and the fifth has every flag but canManageUsers, which this file does not
-- touch. No certificate exists, so the verification page shows nothing either
-- way until one does.
--
-- Body fingerprints before (md5 of the text between the dollar quotes):
--   generate_invitation_token  1d539784ba4d0ae3daffae776dea3b05
--   get_invitation_details     a088679d5f5f6de5ad1f30d15f1602d0
--   log_admin_action           e3611e22e41ef2c9a73ac266eecbbe16
--
-- ROLLBACK: everything as it was on live before this file is kept in the
-- comment block at the end, in the order of the parts above.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. M6  invitations
-- ---------------------------------------------------------------------
-- 1a  the token generator can run again
CREATE OR REPLACE FUNCTION public.generate_invitation_token()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_token TEXT;
  token_exists BOOLEAN;
BEGIN
  LOOP
    -- Generate a random 32-character token
    new_token := encode(extensions.gen_random_bytes(24), 'base64');
    -- Remove URL-unsafe characters
    new_token := replace(replace(replace(new_token, '/', '_'), '+', '-'), '=', '');

    -- Check if token already exists
    SELECT EXISTS(
      SELECT 1 FROM public.admin_invitations WHERE admin_invitations.token = new_token
    ) INTO token_exists;

    -- Exit loop if unique
    EXIT WHEN NOT token_exists;
  END LOOP;

  RETURN new_token;
END;
$function$;

-- 1b  the lookup: one answer for every bad link
CREATE OR REPLACE FUNCTION public.get_invitation_details(_token text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    inv_record RECORD;
BEGIN
    -- One answer for every link that does not lead to a pending invitation. So
    -- the function cannot be used to tell whether a token exists, or whether
    -- an invitation was accepted, rejected or has expired.
    IF _token IS NULL OR length(_token) < 20 THEN
        RETURN json_build_object('success', false, 'error', 'Invalid invitation link');
    END IF;

    SELECT
        id,
        target_email,
        full_name,
        is_super_admin,
        permissions,
        invited_by,
        expires_at
    INTO inv_record
    FROM public.admin_invitations
    WHERE token = _token
      AND status = 'pending'
      AND expires_at > now();

    IF NOT FOUND THEN
        RETURN json_build_object('success', false, 'error', 'Invalid invitation link');
    END IF;

    RETURN json_build_object(
        'success', true,
        'invitation', json_build_object(
            'id', inv_record.id,
            'target_email', inv_record.target_email,
            'full_name', inv_record.full_name,
            'is_super_admin', inv_record.is_super_admin,
            'permissions', inv_record.permissions,
            'invited_by', inv_record.invited_by,
            'expires_at', inv_record.expires_at
        )
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_invitation_details(text) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. M9  finalize_admin_creation
-- ---------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.finalize_admin_creation(uuid, uuid) FROM authenticated;

-- ---------------------------------------------------------------------
-- 3. M8  the permission flags
-- ---------------------------------------------------------------------
-- A super admin passes every permission. Any other admin passes one only when
-- their row holds it as the boolean true. Anything else is false: a missing
-- key, null, a string, a number. SECURITY DEFINER, so reading "admins" here
-- does not enter the row security of that table.
CREATE OR REPLACE FUNCTION public.has_permission(_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.admins
    WHERE user_id = auth.uid()
      AND is_active = TRUE
      AND (
        is_super_admin = TRUE
        OR (
          jsonb_typeof(permissions -> _permission) = 'boolean'
          AND (permissions ->> _permission) = 'true'
        )
      )
  )
$function$;

REVOKE EXECUTE ON FUNCTION public.has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(text) TO authenticated;

-- The rules. Each keeps its name and who it applies to. Only the condition
-- changes: "is an active admin" becomes "holds this permission".
DROP POLICY IF EXISTS "Admins can view and manage flags" ON public.flagged_questions;
CREATE POLICY "Admins can view and manage flags" ON public.flagged_questions
  FOR ALL
  TO "authenticated"
  USING ((SELECT public.has_permission('canManageFlags')));

DROP POLICY IF EXISTS "Admins can insert competitions" ON public.competitions;
CREATE POLICY "Admins can insert competitions" ON public.competitions
  FOR INSERT
  WITH CHECK ((SELECT public.has_permission('canManageCompetitions')));

DROP POLICY IF EXISTS "Admins can update competitions" ON public.competitions;
CREATE POLICY "Admins can update competitions" ON public.competitions
  FOR UPDATE
  USING ((SELECT public.has_permission('canManageCompetitions')));

DROP POLICY IF EXISTS "Admins can delete competitions" ON public.competitions;
CREATE POLICY "Admins can delete competitions" ON public.competitions
  FOR DELETE
  USING ((SELECT public.has_permission('canManageCompetitions')));

DROP POLICY IF EXISTS "Admins can insert year 6 questions" ON public.quiz_questions_year6;
CREATE POLICY "Admins can insert year 6 questions" ON public.quiz_questions_year6
  FOR INSERT
  WITH CHECK ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can update year 6 questions" ON public.quiz_questions_year6;
CREATE POLICY "Admins can update year 6 questions" ON public.quiz_questions_year6
  FOR UPDATE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can delete year 6 questions" ON public.quiz_questions_year6;
CREATE POLICY "Admins can delete year 6 questions" ON public.quiz_questions_year6
  FOR DELETE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can insert year 9 questions" ON public.quiz_questions_year9;
CREATE POLICY "Admins can insert year 9 questions" ON public.quiz_questions_year9
  FOR INSERT
  WITH CHECK ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can update year 9 questions" ON public.quiz_questions_year9;
CREATE POLICY "Admins can update year 9 questions" ON public.quiz_questions_year9
  FOR UPDATE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can delete year 9 questions" ON public.quiz_questions_year9;
CREATE POLICY "Admins can delete year 9 questions" ON public.quiz_questions_year9
  FOR DELETE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can insert year 6 options" ON public.quiz_options_year6;
CREATE POLICY "Admins can insert year 6 options" ON public.quiz_options_year6
  FOR INSERT
  WITH CHECK ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can update year 6 options" ON public.quiz_options_year6;
CREATE POLICY "Admins can update year 6 options" ON public.quiz_options_year6
  FOR UPDATE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can delete year 6 options" ON public.quiz_options_year6;
CREATE POLICY "Admins can delete year 6 options" ON public.quiz_options_year6
  FOR DELETE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can insert year 9 options" ON public.quiz_options_year9;
CREATE POLICY "Admins can insert year 9 options" ON public.quiz_options_year9
  FOR INSERT
  WITH CHECK ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can update year 9 options" ON public.quiz_options_year9;
CREATE POLICY "Admins can update year 9 options" ON public.quiz_options_year9
  FOR UPDATE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can delete year 9 options" ON public.quiz_options_year9;
CREATE POLICY "Admins can delete year 9 options" ON public.quiz_options_year9
  FOR DELETE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can insert year 6 passages" ON public.comprehension_passages_year6;
CREATE POLICY "Admins can insert year 6 passages" ON public.comprehension_passages_year6
  FOR INSERT
  WITH CHECK ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can update year 6 passages" ON public.comprehension_passages_year6;
CREATE POLICY "Admins can update year 6 passages" ON public.comprehension_passages_year6
  FOR UPDATE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can delete year 6 passages" ON public.comprehension_passages_year6;
CREATE POLICY "Admins can delete year 6 passages" ON public.comprehension_passages_year6
  FOR DELETE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can insert year 9 passages" ON public.comprehension_passages_year9;
CREATE POLICY "Admins can insert year 9 passages" ON public.comprehension_passages_year9
  FOR INSERT
  WITH CHECK ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can update year 9 passages" ON public.comprehension_passages_year9;
CREATE POLICY "Admins can update year 9 passages" ON public.comprehension_passages_year9
  FOR UPDATE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can delete year 9 passages" ON public.comprehension_passages_year9;
CREATE POLICY "Admins can delete year 9 passages" ON public.comprehension_passages_year9
  FOR DELETE
  USING ((SELECT public.has_permission('canManageQuestions')));

DROP POLICY IF EXISTS "Admins can update settings" ON public.system_settings;
CREATE POLICY "Admins can update settings" ON public.system_settings
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_super_admin = true) AND (admins.is_active = true)))));

-- ---------------------------------------------------------------------
-- 4. N6  certificates
-- ---------------------------------------------------------------------
-- Who can read: the student, their parents, admins. The shape is the one
-- student_badges has.
DROP POLICY IF EXISTS "Students can insert own certificates" ON public.student_certificates;
DROP POLICY IF EXISTS "Public / authenticated users can view certificates" ON public.student_certificates;

CREATE POLICY "Students can view own certificates" ON public.student_certificates
  FOR SELECT
  USING ((EXISTS ( SELECT 1
   FROM students
  WHERE ((students.id = student_certificates.student_id) AND (students.user_id = auth.uid())))));

CREATE POLICY "Parents can view linked children certificates" ON public.student_certificates
  FOR SELECT
  USING ((EXISTS ( SELECT 1
   FROM (students s
     JOIN parents p ON ((p.id = s.parent_id)))
  WHERE ((s.id = student_certificates.student_id) AND (p.user_id = auth.uid())))));

-- Who can write: the service role only. "Admins have full access to
-- certificates" stays as it is; a visitor loses the table, since the lookup
-- below goes through the function.
REVOKE ALL PRIVILEGES ON public.student_certificates FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.student_certificates FROM authenticated;

-- One certificate per title per student.
CREATE UNIQUE INDEX student_certificates_student_id_title_key
  ON public.student_certificates (student_id, title);

-- The only way a certificate is made. The completion function of the Edge
-- Functions would call it with the service key, once certificates are awarded.
CREATE OR REPLACE FUNCTION public.issue_certificate(p_student_id uuid, p_certificate_type text, p_title text, p_description text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_alphabet text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_part text;
  v_code text;
  v_bytes bytea;
  v_id uuid;
  i integer;
BEGIN
  IF COALESCE(auth.jwt() ->> 'role', '') <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: service_role required';
  END IF;
  IF p_student_id IS NULL OR p_certificate_type IS NULL OR p_title IS NULL OR btrim(p_title) = '' OR p_description IS NULL THEN
    RAISE EXCEPTION 'A certificate needs a student, a type, a title and a description';
  END IF;

  -- One certificate per title per student. The first one stays.
  SELECT id INTO v_id
  FROM public.student_certificates
  WHERE student_id = p_student_id AND title = p_title;
  IF FOUND THEN
    RETURN v_id;
  END IF;

  -- Eight characters out of 31, without 0, 1, I and O, shown as
  -- ECLAT-XXXX-XXXX. That is about 850 billion codes.
  LOOP
    v_bytes := extensions.gen_random_bytes(8);
    v_part := '';
    FOR i IN 0..7 LOOP
      v_part := v_part || substr(v_alphabet, 1 + (get_byte(v_bytes, i) % 31)::int, 1);
    END LOOP;
    v_code := 'ECLAT-' || substr(v_part, 1, 4) || '-' || substr(v_part, 5, 4);
    -- The code must also be found by its eight characters alone.
    EXIT WHEN v_part !~ '^ECLAT'
            AND NOT EXISTS (SELECT 1 FROM public.student_certificates c WHERE c.verification_code = v_code);
  END LOOP;

  INSERT INTO public.student_certificates
    (student_id, certificate_type, title, description, metadata, verification_code)
  VALUES
    (p_student_id, p_certificate_type, p_title, p_description, COALESCE(p_metadata, '{}'::jsonb), v_code)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

-- The public lookup. Case, spaces and dashes do not count, and the word
-- ECLAT can be left out. Every code that is not a certificate gets the same
-- answer. The answer holds what the certificate shows and nothing else.
CREATE OR REPLACE FUNCTION public.verify_certificate(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_key text;
  v_row public.student_certificates;
  v_student_name text;
  v_school_name text;
BEGIN
  v_key := upper(regexp_replace(COALESCE(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_key := regexp_replace(v_key, '^ECLAT', '');
  IF v_key !~ '^[A-Z0-9]{8}$' THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  SELECT c.* INTO v_row
  FROM public.student_certificates c
  WHERE c.verification_code = 'ECLAT-' || substr(v_key, 1, 4) || '-' || substr(v_key, 5, 4);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  -- A name and a school that the certificate does not carry come from the
  -- student's own rows. Neither the student's id nor the metadata is returned.
  SELECT
    COALESCE(v_row.metadata ->> 'student_name', pr.full_name),
    COALESCE(v_row.metadata ->> 'school_name', sc.school_name)
  INTO v_student_name, v_school_name
  FROM public.students s
  LEFT JOIN public.profiles pr ON pr.id = s.user_id
  LEFT JOIN public.schools sc ON sc.id = s.school_id
  WHERE s.id = v_row.student_id;

  RETURN jsonb_build_object(
    'valid', true,
    'certificate', jsonb_build_object(
      'verification_code', v_row.verification_code,
      'certificate_type', v_row.certificate_type,
      'title', v_row.title,
      'description', v_row.description,
      'issued_at', v_row.issued_at,
      'student_name', v_student_name,
      'school_name', v_school_name,
      'academic_year', v_row.metadata ->> 'academic_year'
    )
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.issue_certificate(uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_certificate(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_certificate(text) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. N13  the audit entry carries the writer's own row
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_admin_action(_admin_id uuid, _action text, _resource_type text, _resource_id uuid, _details jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_admin_id uuid := _admin_id;
BEGIN
  -- The service role names the admin itself: an Edge Function acts for the
  -- service, not for a signed-in admin.
  IF COALESCE(auth.jwt() ->> 'role', '') = 'service_role' THEN
    NULL;
  ELSE
    -- A signed-in admin writes under their own row, whichever id they send.
    IF NOT COALESCE(public.is_admin(auth.uid()), false) THEN
      RAISE EXCEPTION 'Only administrators can write audit entries';
    END IF;
    SELECT id INTO v_admin_id
    FROM public.admins
    WHERE user_id = auth.uid() AND is_active = true;
  END IF;
  PERFORM public.log_admin_action_impl(v_admin_id, _action, _resource_type, _resource_id, _details);
END;
$function$;

-- =====================================================================
-- ROLLBACK. Everything as it was on live before this file.
-- To undo one part, copy that part out of the comment and run it.
-- =====================================================================
/*
-- 1a  generate_invitation_token
CREATE OR REPLACE FUNCTION public.generate_invitation_token()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_token TEXT;
  token_exists BOOLEAN;
BEGIN
  LOOP
    -- Generate a random 32-character token
    new_token := encode(gen_random_bytes(24), 'base64');
    -- Remove URL-unsafe characters
    new_token := replace(replace(replace(new_token, '/', '_'), '+', '-'), '=', '');

    -- Check if token already exists
    SELECT EXISTS(
      SELECT 1 FROM public.admin_invitations WHERE admin_invitations.token = new_token
    ) INTO token_exists;

    -- Exit loop if unique
    EXIT WHEN NOT token_exists;
  END LOOP;

  RETURN new_token;
END;
$function$;

-- 1b  get_invitation_details
CREATE OR REPLACE FUNCTION public.get_invitation_details(_token text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    inv_record RECORD;
BEGIN
    SELECT 
        id,
        target_email,
        full_name,
        is_super_admin,
        permissions,
        status,
        expires_at
    INTO inv_record
    FROM admin_invitations
    WHERE token = _token;

    IF NOT FOUND THEN
        RETURN json_build_object('success', false, 'error', 'Invalid invitation link');
    END IF;

    IF inv_record.status != 'pending' THEN
        RETURN json_build_object('success', false, 'error', 'This invitation has already been ' || inv_record.status);
    END IF;

    IF inv_record.expires_at < NOW() THEN
        RETURN json_build_object('success', false, 'error', 'This invitation has expired');
    END IF;

    RETURN json_build_object(
        'success', true,
        'invitation', json_build_object(
            'id', inv_record.id,
            'target_email', inv_record.target_email,
            'full_name', inv_record.full_name,
            'is_super_admin', inv_record.is_super_admin,
            'permissions', inv_record.permissions,
            'expires_at', inv_record.expires_at
        )
    );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.get_invitation_details(text) FROM anon;

-- 2  finalize_admin_creation
GRANT EXECUTE ON FUNCTION public.finalize_admin_creation(uuid, uuid) TO authenticated;

-- 3  the permission flags
DROP FUNCTION IF EXISTS public.has_permission(text);

DROP POLICY IF EXISTS "Admins can view and manage flags" ON public.flagged_questions;
CREATE POLICY "Admins can view and manage flags" ON public.flagged_questions
  FOR ALL
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM user_roles
  WHERE ((user_roles.user_id = auth.uid()) AND ((user_roles.role)::text = 'admin'::text)))));

DROP POLICY IF EXISTS "Admins can insert competitions" ON public.competitions;
CREATE POLICY "Admins can insert competitions" ON public.competitions
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update competitions" ON public.competitions;
CREATE POLICY "Admins can update competitions" ON public.competitions
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can delete competitions" ON public.competitions;
CREATE POLICY "Admins can delete competitions" ON public.competitions
  FOR DELETE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can insert year 6 questions" ON public.quiz_questions_year6;
CREATE POLICY "Admins can insert year 6 questions" ON public.quiz_questions_year6
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update year 6 questions" ON public.quiz_questions_year6;
CREATE POLICY "Admins can update year 6 questions" ON public.quiz_questions_year6
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can delete year 6 questions" ON public.quiz_questions_year6;
CREATE POLICY "Admins can delete year 6 questions" ON public.quiz_questions_year6
  FOR DELETE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can insert year 9 questions" ON public.quiz_questions_year9;
CREATE POLICY "Admins can insert year 9 questions" ON public.quiz_questions_year9
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update year 9 questions" ON public.quiz_questions_year9;
CREATE POLICY "Admins can update year 9 questions" ON public.quiz_questions_year9
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can delete year 9 questions" ON public.quiz_questions_year9;
CREATE POLICY "Admins can delete year 9 questions" ON public.quiz_questions_year9
  FOR DELETE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can insert year 6 options" ON public.quiz_options_year6;
CREATE POLICY "Admins can insert year 6 options" ON public.quiz_options_year6
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update year 6 options" ON public.quiz_options_year6;
CREATE POLICY "Admins can update year 6 options" ON public.quiz_options_year6
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can delete year 6 options" ON public.quiz_options_year6;
CREATE POLICY "Admins can delete year 6 options" ON public.quiz_options_year6
  FOR DELETE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can insert year 9 options" ON public.quiz_options_year9;
CREATE POLICY "Admins can insert year 9 options" ON public.quiz_options_year9
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update year 9 options" ON public.quiz_options_year9;
CREATE POLICY "Admins can update year 9 options" ON public.quiz_options_year9
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can delete year 9 options" ON public.quiz_options_year9;
CREATE POLICY "Admins can delete year 9 options" ON public.quiz_options_year9
  FOR DELETE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can insert year 6 passages" ON public.comprehension_passages_year6;
CREATE POLICY "Admins can insert year 6 passages" ON public.comprehension_passages_year6
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update year 6 passages" ON public.comprehension_passages_year6;
CREATE POLICY "Admins can update year 6 passages" ON public.comprehension_passages_year6
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can delete year 6 passages" ON public.comprehension_passages_year6;
CREATE POLICY "Admins can delete year 6 passages" ON public.comprehension_passages_year6
  FOR DELETE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can insert year 9 passages" ON public.comprehension_passages_year9;
CREATE POLICY "Admins can insert year 9 passages" ON public.comprehension_passages_year9
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update year 9 passages" ON public.comprehension_passages_year9;
CREATE POLICY "Admins can update year 9 passages" ON public.comprehension_passages_year9
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can delete year 9 passages" ON public.comprehension_passages_year9;
CREATE POLICY "Admins can delete year 9 passages" ON public.comprehension_passages_year9
  FOR DELETE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

DROP POLICY IF EXISTS "Admins can update settings" ON public.system_settings;
CREATE POLICY "Admins can update settings" ON public.system_settings
  FOR UPDATE
  USING ((EXISTS ( SELECT 1
   FROM admins
  WHERE ((admins.user_id = auth.uid()) AND (admins.is_active = true)))));

-- 4  certificates
DROP POLICY IF EXISTS "Students can view own certificates" ON public.student_certificates;
DROP POLICY IF EXISTS "Parents can view linked children certificates" ON public.student_certificates;

DROP POLICY IF EXISTS "Students can insert own certificates" ON public.student_certificates;
CREATE POLICY "Students can insert own certificates" ON public.student_certificates
  FOR INSERT
  WITH CHECK ((EXISTS ( SELECT 1
   FROM students
  WHERE ((students.id = student_certificates.student_id) AND (students.user_id = auth.uid())))));

DROP POLICY IF EXISTS "Public / authenticated users can view certificates" ON public.student_certificates;
CREATE POLICY "Public / authenticated users can view certificates" ON public.student_certificates
  FOR SELECT
  USING (true);

GRANT ALL ON public.student_certificates TO anon, authenticated;
DROP INDEX IF EXISTS public.student_certificates_student_id_title_key;
DROP FUNCTION IF EXISTS public.issue_certificate(uuid, text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.verify_certificate(text);

-- 5  log_admin_action
CREATE OR REPLACE FUNCTION public.log_admin_action(_admin_id uuid, _action text, _resource_type text, _resource_id uuid, _details jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(auth.jwt() ->> 'role', '') <> 'service_role'
     AND NOT COALESCE(public.is_admin(auth.uid()), false) THEN
    RAISE EXCEPTION 'Only administrators can write audit entries';
  END IF;
  PERFORM public.log_admin_action_impl(_admin_id, _action, _resource_type, _resource_id, _details);
END;
$function$;
*/
-- =====================================================================
-- end of ROLLBACK
-- =====================================================================
