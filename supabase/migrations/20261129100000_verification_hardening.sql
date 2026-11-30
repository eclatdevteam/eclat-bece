-- =====================================================================
-- Phase 1 (audit findings 1.1, 1.2, 1.3, 2.5, 2.8, 2.10):
-- Kill the email-verification bypass chain.
--
-- Chain being closed:
--   (a) unauthenticated Edge Functions trusting body user_id
--       (fixed in the functions themselves, deployed separately)
--   (b) users could INSERT their own email_verification_codes rows and
--       UPDATE them (self-chosen code -> self-verify)      [2.5]
--   (c) codes stored in plaintext                           [2.10]
--   (d) profiles UPDATE policy unrestricted -> users could set
--       email_verified = true themselves                    [1.2 / 2.8]
--
-- ROLLBACK:
--   ALTER TABLE public.email_verification_codes ADD COLUMN IF NOT EXISTS code text;
--   UPDATE public.email_verification_codes SET code = '0' WHERE code IS NULL; -- codes unusable either way
--   GRANT UPDATE ON public.profiles TO authenticated;
--   (Recreating the dropped policies is possible but intentionally NOT
--    provided: they were the vulnerability.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. email_verification_codes: service-role (Edge Function) writes only
-- ---------------------------------------------------------------------

-- Drop every client-writable policy on the codes table. The Edge Functions
-- use the service role, which bypasses RLS, so nothing legitimate breaks.
DROP POLICY IF EXISTS "Users can view own verification codes"
  ON public.email_verification_codes;
DROP POLICY IF EXISTS "Users can insert own verification codes"
  ON public.email_verification_codes;
DROP POLICY IF EXISTS "Users can update own verification codes"
  ON public.email_verification_codes;

-- ---------------------------------------------------------------------
-- 2. Store only hashes, never the plaintext code
-- ---------------------------------------------------------------------

ALTER TABLE public.email_verification_codes
  ADD COLUMN IF NOT EXISTS code_hash text;

-- Hard cutover: in-flight plaintext codes are invalidated (10-minute TTL
-- makes this a non-issue; a user mid-verification simply requests a new one).
ALTER TABLE public.email_verification_codes
  DROP COLUMN IF EXISTS code;

-- ---------------------------------------------------------------------
-- 3. profiles: column-level grants replace the blanket UPDATE
-- ---------------------------------------------------------------------

REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name, display_name, avatar_url, email, updated_at)
  ON public.profiles TO authenticated;

-- Column grants scope which columns authenticated users may UPDATE; the
-- existing row-level policy ("Users can update own profile", USING
-- auth.uid() = id) continues to scope WHICH rows. Server-only columns now:
-- id, created_at, email_verified, unique_id, username.
--
-- AuthCallback.tsx's client-side `email_verified = true` for Google users is
-- being removed in the same PR; the OAuth path now relies on
-- provision-user (service role) which already runs in that flow.

-- Email-verification lockout support: failed_attempts is already used by
-- verify-email-code; keep it (no change).
