-- =====================================================================
-- Phase 2 (audit findings 1.4, 3.9): definer search_path + grant sweep
--
-- (a) generate_invitation_token() and expire_old_invitations() are the
--     only SECURITY DEFINER functions missing SET search_path (1.4).
--     search_path inheritance allows schema-shadowing attacks.
-- (b) Sweep EXECUTE grants: Postgres grants every function to PUBLIC by
--     default; anything without an explicit REVOKE is anon-callable (3.9).
--     Callers verified before each revoke:
--       - create_admin_from_invitation: ZERO callers (client/edge/SQL);
--         granted to anon — dead attack surface, revoke hard.
--       - lookup_school_by_code: zero callers; superseded by the
--         school-link flow. Revoke from anon/public.
--       - calculate_level_from_ep: zero external callers (server-side
--         scoring only). Revoke from anon/public.
--       - check_teacher_email_availability: called from authenticated
--         school-portal dialogs — revoke from PUBLIC/anon only.
--     get_invitation_details stays anon-executable on purpose: it powers
--     the emailed admin-invitation link before any login exists.
--
-- ROLLBACK:
--   (search_path) re-CREATE both functions without SET, or from the
--   20251204112500 original definitions.
--   (grants) GRANT EXECUTE ON FUNCTION public.<fn>(<sig>) TO anon, public;
--   — deliberately not scripted: they were the exposure.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. generate_invitation_token: add SET search_path
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_invitation_token()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
$$;

GRANT EXECUTE ON FUNCTION public.generate_invitation_token() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.generate_invitation_token() FROM PUBLIC, anon;

-- ---------------------------------------------------------------------
-- 2. expire_old_invitations: add SET search_path
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_old_invitations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
$$;

GRANT EXECUTE ON FUNCTION public.expire_old_invitations() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_old_invitations() FROM PUBLIC, anon;

-- ---------------------------------------------------------------------
-- 3. Grant sweep: functions never revoked anywhere (verified: zero or
--    authenticated-only callers)
-- ---------------------------------------------------------------------

-- Dead surface: granted to anon, never called by anything.
REVOKE EXECUTE ON FUNCTION public.create_admin_from_invitation(TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;

-- Superseded lookup helpers, no callers.
REVOKE EXECUTE ON FUNCTION public.lookup_school_by_code(text)
  FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.calculate_level_from_ep(bigint)
  FROM PUBLIC, anon;

-- Called from authenticated school-portal dialogs only.
REVOKE EXECUTE ON FUNCTION public.check_teacher_email_availability(text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_teacher_email_availability(text, uuid)
  TO authenticated;

-- Belt & braces: kill table-level anon UPDATE on invitations, which would
-- let an anon caller flip invitation status/expiry directly.
REVOKE UPDATE, DELETE, INSERT ON public.admin_invitations FROM anon;
