-- =====================================================================
-- Audit Phase 8 (Finding 3.12 Follow-up): Subscriptions RLS Drift Cleanup
-- =====================================================================
-- Closes the critical dashboard-drift exposure identified in
-- docs/RLS_POLICY_AUDIT.md:
--
--   * Live table public.subscriptions had a dashboard-created policy
--     "Service role can manage subscriptions" with cmd = ALL,
--     roles = {public}, USING (true), WITH CHECK (true). Because
--     TO service_role was omitted, Postgres defaulted to TO public,
--     granting anon and authenticated full read/write/delete access to
--     all subscription rows.
--
--   * Fix:
--       1. Drop "Service role can manage subscriptions" (service_role
--          bypasses RLS natively and needs no policy).
--       2. Codify "Parents can view own subscriptions" with explicit
--          TO authenticated (used read-only by SubscriptionsPage.tsx).
--       3. Revoke INSERT/UPDATE/DELETE on public.subscriptions from
--          anon and authenticated, and revoke SELECT from anon.
--
-- ROLLBACK:
--   GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscriptions TO anon, authenticated;
--   CREATE POLICY "Service role can manage subscriptions"
--     ON public.subscriptions FOR ALL USING (true) WITH CHECK (true);
-- =====================================================================

-- 1. Drop the permissive dashboard-drift policy
DROP POLICY IF EXISTS "Service role can manage subscriptions" ON public.subscriptions;

-- 2. Codify the legitimate parent read policy scoped to authenticated
DROP POLICY IF EXISTS "Parents can view own subscriptions" ON public.subscriptions;
CREATE POLICY "Parents can view own subscriptions"
  ON public.subscriptions
  FOR SELECT
  TO authenticated
  USING (
    parent_id = (
      SELECT parents.id
      FROM public.parents
      WHERE parents.user_id = auth.uid()
    )
  );

-- 3. Defense-in-depth: revoke unnecessary table privileges from anon/authenticated
REVOKE ALL ON public.subscriptions FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.subscriptions FROM authenticated;
GRANT SELECT ON public.subscriptions TO authenticated;
