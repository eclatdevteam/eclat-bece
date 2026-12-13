# Éclat BECE — Security Fixes: Implementation Plan

**Written for:** an AI coding agent with no prior context on this repo.
**Date:** 2026-12-13 · **Repo:** `eclatdevteam/eclat-bece` · **Local path:** `~/Documents/repos/eclat-bece`
**Procedures not repeated here:** §0–§1 of `docs/REMAINING_PHASES_IMPLEMENTATION_PLAN.md` (the gates, branch and commit protocol, migration authoring rules, post-migration queries, live probe) apply unchanged.

This plan covers the findings of an independent audit done on 2026-12-12 and checked against the live database on 2026-12-13. It does not reopen phases 0–8 of the other plan.

---

## 0. Read first

### 0.1 Facts verified on the live project on 2026-12-13 — do not re-derive

| Fact | Value |
| --- | --- |
| Supabase projects | **One**: `mihobsoagioiknerlgae`, shared by staging (`www.eclatapp.xyz`) and production (`eclatapp.com.ng`). There is no second database to rehearse on. |
| Scale | 22 students, 16 parents, 4 schools, 5 admins, 68,083 questions. Small, but it is real user data. |
| How migrations are applied | By hand: `npx supabase db query --remote -f <file>`. When this was written the history table had 76 of the 89 files; the 13 missing ones are applied. On 2026-12-13 it has 79 of 93: S0's file is the 14th that is applied and not recorded (§10.5); S1 and S2 are recorded. |
| **Live is not the migration files** | Policies differ on 7 tables, 2 deployed functions differ, 4 triggers and 2 functions from `20260526090000` were never deployed. Details in phase S5. |
| Why that matters here | **Write every migration against the live database, not against the files.** When a policy has drifted, address both names (see 0.2). |
| Exploits | None were run. Every finding comes from reading policy text, privileges and function bodies. |

### 0.2 Rules specific to this plan

1. **Both names, every time.** Where a policy drifted, a `DROP POLICY IF EXISTS` must name the live policy *and* the one in the migration files, so the statement is correct on live and on a fresh build. Phase sections give both.
2. **Never `DROP` + `CREATE` a hardened function.** That resets its privileges to the Supabase defaults and hands `authenticated` EXECUTE again. Use `CREATE OR REPLACE`.
3. **`auth.jwt()` inside SQL is the caller's.** A `SECURITY DEFINER` function called by a signed-in student still sees that student's JWT. Internal calls between SQL functions run with the function owner's privileges, so revoking `EXECUTE` from `authenticated` does not break them.
4. **Rehearse in a rolled-back transaction** (§8). DDL is transactional in Postgres.
5. **An `UPDATE` that RLS filters out is not an error.** The client gets success with zero rows. Verify by reading the row back.
6. **Read the ACL before any `REVOKE EXECUTE`.** `SELECT proacl FROM pg_proc WHERE proname = '<fn>';` — an entry starting `=` is a grant to `PUBLIC`. It survives `REVOKE … FROM anon`, so revoke from `PUBLIC` too. Found on live for `expire_stale_arena_challenges` when S0 was applied.

### 0.3 Finding index

| ID | Sev | Finding | Fixed in |
| :-- | :-- | :-- | :-- |
| N1 | High | Live-only `students` insert policy: anyone signed in can create their own student row with premium, school and parent of their choice | S0 |
| N2 | High | Live-only `user_roles` insert policy: anyone signed in can give themselves the `admin` label | S0 |
| H1 | High | Password-reset email link host is taken from the request; the link carries the recovery token | S1 |
| H2 | High | `submit_quiz_answer` returns the correct answer and overwrites an earlier answer | S2 |
| H3 | High | `update_student_cohort_points` callable by any signed-in user, any amount for themselves | S0 |
| H4 | High | Duel rows editable by participants, any column | S2 |
| H5 | High | `question-images` bucket writable by every signed-in user | S4 |
| M2 | Med | Students can rewrite their assignment's score and the report their parents see | S2 |
| M3 | Med | `student_streaks` writable by students | S2 |
| N3 | Med | Weekly league reset and points reconcile callable by any signed-in user | S0 |
| M6 | Med | Admin invitation setup has not worked since 2026-10-03 | S3 |
| M9 | Med | `finalize_admin_creation` has no caller and no authorisation | S3 |
| M8 | Med | Admin permission flags are not enforced outside `subjects` | S3 |
| N6 | Med | Certificates are self-issued and world-readable | S3 |
| M4 | Med | Leaderboard readable anonymously | S4 |
| N5 | Low | `avatars` bucket: no size or file-type limit | S4 |
| N4 | Low | Trigger and helper functions callable through the API | S4 |
| N7 | Med | Live schema cannot be reproduced from the migration files | S5 |
| M10 | Low | `exceljs`: 8 advisories (2 high), 966 kB chunk | S6 |
| M11 | Med | Password-reset e-mail: the `role` field of the request was spliced into the link inside the mail, so any caller could add markup to a genuine reset e-mail. Found while building S1 | S1 |
| M1 | Med | Any user can self-grant the `school` role | §10 (decision) |
| M5 | Med | Premium self-granted with no payment | §10 (decision) |
| N8 | Info | Platform lint: leaked-password protection off, `pg_trgm` in `public`, performance warnings | S4, S6 |
| N9 | Med | Per-IP limit of `send-verification-email` can be bypassed: it trusts `x-forwarded-for`, which this platform passes through as the caller sent it. Found while building S1 | S4 |

### 0.4 Sequencing

| Phase | Scope | Effort | Needs a decision first? |
| --- | --- | --- | --- |
| **S0** | Close the live-only write paths | ~1 hour | No — do this first |
| **S1** | Password-reset link | ~0.5 day | No |
| **S2** | Scoring integrity | ~2 days | No |
| **S3** | Invitations, admin permissions, certificates | ~2 days | No |
| **S4** | Exposure and bucket limits | ~1 day | No |
| **S5** | Repair the drift | ~1 day | Yes (§10.5) |
| **S6** | Hygiene | ~1 day | No |

---

## 1. Phase S0 — Close the live-only write paths (do first)

**Status: applied to live on 2026-12-13 at 02:16 UTC** as `20261213021600_close_live_only_write_paths.sql`, and verified with the queries and the role probes below. It was applied by hand (not recorded in the migration history table). Of the regression checks in 1.4 that need a real sign-in: **a student completes a quiz passed** on 2026-12-13 at 03:31 UTC (practice quiz 5/5, 61 EP, open league week 394 → 455, which is the row `update_student_cohort_points` writes); **a parent creates a child has not been run**, it needs a parent login. The cron check passed: `expire-arena-challenges` succeeded at 02:30:00 UTC, the first run after the change. The other two jobs are not due until 02:15 UTC (reconcile) and Sunday 23:59 UTC (league reset).

**Findings:** N1, N2, N3, H3. **Branch:** `fix/audit-s0-close-live-only-write-paths`. **Deploy order:** migration only. No client or Edge Function change.

### 1.1 Why

Two policies that `supabase/migrations/20260526090000_parent_student_accounts_assignments.sql` drops (lines 61 and 62) are still live:

- `students` — "Students can insert own record", `WITH CHECK (auth.uid() = user_id)`. Signed-in users also hold the table `INSERT` privilege, so a new signup can insert a `students` row with `is_premium`, `school_id`, `class_id`, `parent_id` and `class_year` set as they like. `provision-user` then accepts them as a student.
- `user_roles` — "System can insert roles", same check. The `admin` label gives full access to every row of `flagged_questions` (its admin policy tests `user_roles`, not `admins`).

Three functions meant for cron or internal use are also callable by any signed-in user.

No sign of abuse on 2026-12-13: no `admin` label without an `admins` row, no user with two roles, no student without a parent and a school.

### 1.2 Why it is safe

- No client code inserts into `students` or `user_roles`. Only Edge Functions with the service key do (`create-student-account/index.ts:180-181` uses `adminClient`; `provision-user`). Bulk import calls `create-student-account` (`useBulkStudentImport.ts:52`).
- `update_student_cohort_points` is called only from inside other SQL functions (`20261130140000_scoring_integrity.sql:279` and the duel functions). `reset_weekly_league_cohorts`, `reconcile_student_points_ledger` and `expire_stale_arena_challenges` are called only by cron jobs.

### 1.3 Steps

1. Write `supabase/migrations/<ts>_close_live_only_write_paths.sql`:

```sql
-- Closes N1, N2, N3, H3 (docs/SECURITY_FIXES_IMPLEMENTATION_PLAN.md, phase S0).
-- The two policies were dropped on paper by 20260526090000 (lines 61-62) but are still live.
-- ROLLBACK (re-opens the holes — only knowingly):
--   CREATE POLICY "Students can insert own record" ON public.students
--     FOR INSERT WITH CHECK (auth.uid() = user_id);
--   CREATE POLICY "System can insert roles" ON public.user_roles
--     FOR INSERT WITH CHECK (auth.uid() = user_id);
--   GRANT EXECUTE ON FUNCTION public.update_student_cohort_points(uuid, integer) TO authenticated;
--   GRANT EXECUTE ON FUNCTION public.reset_weekly_league_cohorts() TO authenticated;
--   GRANT EXECUTE ON FUNCTION public.reconcile_student_points_ledger() TO authenticated;
--   GRANT EXECUTE ON FUNCTION public.expire_stale_arena_challenges() TO PUBLIC, anon;

-- N1, N2: the two live-only insert policies
DROP POLICY IF EXISTS "Students can insert own record" ON public.students;
DROP POLICY IF EXISTS "System can insert roles" ON public.user_roles;

-- N3, H3: cron-only and internal-only functions, closed to signed-in users
REVOKE EXECUTE ON FUNCTION public.update_student_cohort_points(uuid, integer) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.reset_weekly_league_cohorts() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.reconcile_student_points_ledger() FROM authenticated;

-- N4 (part): cron-only. This one also carries a grant to PUBLIC on live,
-- so revoking from anon alone would leave it open.
REVOKE EXECUTE ON FUNCTION public.expire_stale_arena_challenges() FROM PUBLIC, anon;
```

2. Rehearse it (§8), then apply: `npx supabase db query --remote -f supabase/migrations/<file>.sql`.
3. Run the verification in 1.4.
4. `npm run types:regen` is not needed (no type shape changes), but the revoked RPCs can be removed from `types.ts` by hand if you want the client to stop seeing them.

### 1.4 Verification

```sql
-- Expect 0 rows
SELECT tablename, policyname FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('students', 'user_roles') AND cmd = 'INSERT';

-- Expect authenticated = false for the first three, anon = false for the last
SELECT p.proname,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN (
  'update_student_cohort_points', 'reset_weekly_league_cohorts',
  'reconcile_student_points_ledger', 'expire_stale_arena_challenges');
```

With a throwaway **student** JWT (§1.5 of the other plan):

| Probe | Expected |
| --- | --- |
| `POST /rest/v1/students` with `{"user_id":"<own uid>","class_year":"year_6"}` | 403, code `42501` |
| `POST /rest/v1/user_roles` with `{"user_id":"<own uid>","role":"admin"}` | 403, code `42501` |
| `POST /rest/v1/rpc/update_student_cohort_points` with `{"p_student_id":"<own student id>","p_additional_ep":9999}` | 403, `permission denied for function` |
| `POST /rest/v1/rpc/reset_weekly_league_cohorts` with `{}` | 403, `permission denied for function` |

Regression checks (all must still work):

- A parent creates a child through the app.
- A student completes a quiz and `league_cohort_members.weekly_points` changes for them.
- After the next scheduled run: `SELECT jobname, status, return_message FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid ORDER BY d.start_time DESC LIMIT 5;` shows successes.

**Acceptance:** both queries as stated, four probes as stated, three regression checks pass.

### 1.5 The same probes without a test account

This is how S0 was verified on live. It runs each statement as a role (`set role`), records whether the database blocks it, and then raises on purpose so that everything is rolled back. Run it as one statement; the results come back in the error message. The first probe is a control and must **not** be blocked.

```sql
do $probe$
declare p record; msg text := ''; m text;
begin
  for p in select * from (values
    ('control', 'authenticated', 'select public.get_required_ep_for_level(1)'),
    ('insert into students', 'authenticated',
       'insert into public.students (user_id, class_year) values (''00000000-0000-4000-8000-000000000000'', ''year_6'')'),
    ('insert into user_roles', 'authenticated',
       'insert into public.user_roles (user_id, role) values (''00000000-0000-4000-8000-000000000000'', ''admin'')'),
    ('update_student_cohort_points', 'authenticated',
       'select public.update_student_cohort_points(''00000000-0000-4000-8000-000000000000'', 9999)'),
    ('reset_weekly_league_cohorts', 'authenticated', 'select public.reset_weekly_league_cohorts()'),
    ('reconcile_student_points_ledger', 'authenticated', 'select public.reconcile_student_points_ledger()'),
    ('expire_stale_arena_challenges', 'anon', 'select public.expire_stale_arena_challenges()')
  ) as t(label, as_role, stmt) loop
    execute format('set role %I', p.as_role);
    m := 'NOT BLOCKED';
    begin execute p.stmt; exception when others then m := 'BLOCKED [' || sqlstate || '] ' || sqlerrm; end;
    execute 'reset role';
    msg := msg || p.label || ' => ' || m || E'\n';
  end loop;
  raise exception using message = msg;   -- rolls the whole block back
end $probe$;
```

Result on 2026-12-13: control not blocked; the other six blocked with `42501`.

---

## 2. Phase S1 — Password-reset link

**Findings:** H1, M11. **Branch:** `fix/audit-s1-password-reset-link`. **Deploy order:** migration (additive) → Edge Function → client PR.

**Status (2026-12-13, 04:40 UTC): released.** Merged as PR #50 (`6680e57`). The migration is applied to live and the Edge Function is deployed as version 9. On live, without sending mail: every answer is the generic one, the staging Origin is echoed for CORS and a foreign Origin is not, and the function log shows no error. The staging site serves the client. **Still open: the mailbox checks in 2.3, because no real reset has gone through version 9 yet.** This section describes the change as it was built; where that differs from the first version of the plan, it says so.

### 2.1 Why

`supabase/functions/send-password-reset/index.ts` builds the emailed link's host from the request:

- `:39` reads `siteUrl` from the JSON body.
- `:50` resolves it as `payloadSiteUrl || headerOrigin || PUBLIC_SITE_URL || 'https://eclatapp.xyz'`.
- `:85` puts the recovery token in that link: `${targetRedirectBase}?token_hash=${hashed_token}&type=recovery`.

The function is deployed with `verify_jwt = false`, so anyone can call it for any email address.

**The dashboard Redirect URLs list does not protect this flow.** It has no wildcard and is scoped to your own origins, but in the Auth server's admin link endpoint an off-site `redirect_to` is not rejected: it silently falls back and the token is still returned (`internal/api/mail.go:67-71` of the public `supabase/auth` repository, read on 2026-12-13). The function then ignores the server's own link and builds one from `siteUrl`.

The function also has no throttle of its own, and the admin link endpoint does not apply Auth's built-in recovery-email limit (there is no frequency check on that path in the source read).

`send-admin-invitation/index.ts:104-114` already does this correctly: it only accepts an `Origin` that is on a fixed list. Copy that approach, with the shared list as well as a fixed one (2.2, step 2).

### 2.2 Steps

1. **Migration** `20261213034444_password_reset_throttle.sql`: a log the function checks before sending. The first version of this step relied on RLS alone; as built it also revokes the table from `PUBLIC`, `anon` and `authenticated` and grants it to `service_role`, which is what `20261207201000` does for `verification_request_log`:

```sql
-- Part of H1 (phase S1). Throttles the password-reset Edge Function.
-- ROLLBACK: DROP TABLE IF EXISTS public.password_reset_request_log;
CREATE TABLE IF NOT EXISTS public.password_reset_request_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL,
  request_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_reset_log_email_time
  ON public.password_reset_request_log (email_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_password_reset_log_ip_time
  ON public.password_reset_request_log (request_ip, created_at DESC);
ALTER TABLE public.password_reset_request_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.password_reset_request_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.password_reset_request_log TO service_role;
```

   Applied to live on 2026-12-13 at 03:47 UTC. It is recorded in the history table as `20261213034444` / `password_reset_throttle`.

2. **`supabase/functions/send-password-reset/index.ts`**

   - `:39`: stop reading `siteUrl` from the body.
   - `:50`: replace the resolution with `resolveAppUrl`, a pure function in the new `_shared/appUrl.ts`:

```ts
const siteUrl = resolveAppUrl(
  req.headers.get('origin'),
  [...KNOWN_APP_ORIGINS, ...allowedOrigins()],
  Deno.env.get('PUBLIC_SITE_URL') || DEFAULT_APP_URL
)
```

     The link host never comes from the request body. The allowed list is the `ALLOWED_ORIGINS` secret (`_shared/cors.ts:17`) **plus** `KNOWN_APP_ORIGINS`, a fixed list equal to the dashboard's Redirect URLs. The first version of this step used the secret alone. That is not enough: probed on 2026-12-13 with anonymous preflights, the live secret allows exactly three origins.

     | Origin | In the live secret | In `KNOWN_APP_ORIGINS` |
     | --- | --- | --- |
     | `https://www.eclatapp.xyz` (staging) | yes | yes |
     | `https://eclatapp.com.ng` (production) | yes | yes |
     | `http://localhost:8080` | yes | yes |
     | `https://www.eclatapp.com.ng` | **no** | yes |
     | `https://eclatapp.xyz` | no | yes |
     | `http://localhost:5173` | no | yes |

     With the secret alone, a reset asked for on `www.eclatapp.com.ng` would have got the fallback host. A request that shows none of these origins gets `PUBLIC_SITE_URL` when that is an http(s) URL, otherwise `https://eclatapp.xyz`. Whether `PUBLIC_SITE_URL` is set on the project could not be read; both cases were tested.

   - Before `generateLink` (`:60`): skip unless under the limits. Respond with the same generic "If an account exists…" message either way, so the response reveals nothing.
     - 3 requests per email address in 15 minutes.
     - 20 requests per IP in an hour.
     - `email_hash` is a SHA-256 of the lower-cased address; never store the address itself.
     - Insert the log row once Resend has accepted the mail.
     - Delete rows older than a day in the same request.
     - Take the IP from `x-real-ip`, then `cf-connecting-ip` (`clientIp` in `_shared/passwordReset.ts`). **Not from `x-forwarded-for`**, which is what the first version of this step said, copying `send-verification-email`: tested on 2026-12-13, this platform passes that header to the function exactly as the caller sent it, so the IP limit could be sidestepped by changing it on every request. Details in 5.7.
     - If the log cannot be read, the request is not blocked: the error is logged and the limit is not applied. Two parallel requests can both pass the check, so the limit is not exact.
   - `:64` and `:85` stay as they are; `targetRedirectBase` is now trusted.
   - Remove `siteUrl?: string` from `PasswordResetRequest` (`:16`).
   - **One answer for every request.** Not in the first version. The function answered `"Password reset link sent successfully", emailSent: true` when it had sent a mail, and the generic sentence when there was no such account. That told a caller whether an address is registered. Sent, skipped and no-account now all return `{ "success": true, "message": "If an account exists with this email, a reset link has been dispatched." }`. Neither page that calls the function reads `message` or `emailSent`.
   - **M11: `role` is checked.** Not in the first version. `role` came from the body and was spliced into the link (`&role=${role}`), which sits inside `href="…"` in the mail, so any caller could add markup to a genuine reset e-mail sent to any registered address. `parseResetRole` now returns the role only when it is one of `admin`, `student`, `parent`, `school`, `general`, and `general` for anything else. The address shown in the mail body goes through `escapeHtml`, as `_shared/email.ts` asks.

3. **Client:** delete `siteUrl: window.location.origin` from these two calls. The server ignores it after step 2, so this is cleanup only.

| File | Line |
| --- | --- |
| `src/pages/PasswordResetPage.tsx` | 172 |
| `src/pages/AdminPasswordResetPage.tsx` | 153 |

   The first version of this step also listed `src/pages/AdminUsersPage.tsx:302`. That call goes to `send-admin-invitation`, not to the reset function, and that function already ignores `siteUrl`. It and `src/components/admin/AddAdminDialog.tsx:208` are cleaned up with S3.

4. **Tests.** `resolveAppUrl(origin: string | null, allowed: readonly string[], fallback: string): string` is in `supabase/functions/_shared/appUrl.ts` with no Deno APIs, tested from `src/__tests__/appUrl.test.ts`. Importing from outside `src/` works with the current config. The limits, the hash, the client IP and the role check are pure functions in `_shared/passwordReset.ts`, tested from `src/__tests__/passwordReset.test.ts`. 25 tests.

5. **Types.** `password_reset_request_log` is declared by hand in `src/integrations/supabase/types.ts`, in the form `npm run types:regen` writes. The next regen replaces it.

### 2.3 What has been verified

On 2026-12-13, with nothing deployed:

- **The table on live.** RLS enabled, no policies, ACL identical to `verification_request_log` (`postgres` and `service_role` only). Anonymous and signed-in callers get `42501` on `SELECT` and `INSERT`; the service role can insert, count, update and delete. Rehearsed in a block that rolls back, then applied at 03:47 UTC.
- **The history table** has the row `20261213034444` / `password_reset_throttle`.
- **The function behaves as intended, run offline.** The function file was run in Deno against stand-ins for Auth, the database and Resend: nothing was sent and the live project was not contacted. 35 checks, both with `PUBLIC_SITE_URL` unset and with it set. The same 35 against the deployed v8 fail 17: a `siteUrl` in the body wins even with a production Origin and the mailed link is on `https://attacker.example`, the fourth mail is sent, a hostile `role` adds markup, a missing account gets a different answer. The harness is in `~/.cache/eclat-audit/s1-function-harness/`.
- **`deno check`** is clean for the function and the two helpers (Deno 2.9.9 through `npx -y deno`; it is not installed). The first build had two type errors in code I added, which this caught.
- **The five gates:** type check clean, 196 tests, build OK, lint 0 errors, text check clean.
- **Drift check (§9):** 158 policies, the same count as after S0. Against the snapshot from before S0, only `students` and `user_roles` differ.

Not verified, because it needs the function deployed and a mailbox:

| Case | What must be seen |
| --- | --- |
| Request from `https://www.eclatapp.xyz` | The link in the mail is on `https://www.eclatapp.xyz` |
| Request from `https://eclatapp.com.ng` | The link is on `https://eclatapp.com.ng` |
| Allowed Origin, body `{"siteUrl":"https://attacker.example"}` | The link is on the allowed origin |
| Four requests for the same address within 15 minutes | Three mails; the fourth sends nothing; all four responses identical |
| Complete a reset end to end on `https://www.eclatapp.xyz`, `general` and `admin` | `/password-reset` and `/admin/reset-password` both work |

### 2.4 To release

1. Push the branch, open the PR, merge as usual.
2. Deploy the function: `npx supabase functions deploy send-password-reset`. `verify_jwt` stays `false` (`supabase/config.toml:66`).
3. Do the mailbox checks in 2.3, then release the client.

After the deploy, this needs no mailbox. It must answer 200 with the generic message, and the headers must not contain `Access-Control-Allow-Origin`:

```bash
curl -s -D - -X POST "$SUPABASE_URL/functions/v1/send-password-reset" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -H "Origin: https://attacker.example" \
  -d '{"email":"nobody@example.invalid","siteUrl":"https://attacker.example","role":"admin"}'
```

**Rollback:** `git checkout staging -- supabase/functions/send-password-reset/index.ts`, redeploy, then `DROP TABLE public.password_reset_request_log;`. The client change can stay: with no `siteUrl` in the body the old function falls back to the `Origin` header, which browsers send.

**Acceptance:** the five rows as stated; both reset paths work; the gates green.

---

## 3. Phase S2 — Scoring integrity

**Findings:** H2, H4, M3, M2. **Branch:** `fix/audit-s2-scoring-integrity`. **Deploy order:** see each step; M2 needs three releases in order.

### 3.0 As built, 2026-12-13

**Status.** Steps 3.1, 3.2 and 3.3 are applied to live (05:06 UTC) and verified. Step 3.4 is at release 2: its function is on live (05:10 UTC) and its client change is on the branch. Release 3 waits until that client is released on both sites (3.4).

| What | Where |
| --- | --- |
| 3.1, 3.2, 3.3 | `supabase/migrations/20261213050039_first_answer_final_rpc_only_writes.sql`, applied and recorded |
| 3.4, release 1 | `supabase/migrations/20261213050759_save_assignment_snapshot.sql`, applied and recorded |
| 3.1, client | `SubmitAnswerResult` in `src/services/quizSession.ts`; `src/components/quiz/useQuizAnswers.ts` |
| 3.4, client, release 2 | `saveAssignmentReport` in `quizSession.ts`, called from `src/components/quiz/useQuizSession.ts` |
| Tests | `src/components/quiz/__tests__/useQuizAnswers.test.tsx` (new), `quizSession.test.ts`, `QuizPage.test.tsx` |

Where the build differs from the steps below:

1. **3.3 has one more statement.** The step drops the two streak policies and the table grants, but leaves `update_student_streak(uuid)` executable by `authenticated`. It was granted on purpose in `20261003180000_rpc_surface_hardening.sql:61`, with a guard that only lets a student act on their own record. The function goes by the last activity date alone, so a student could call it once a day and keep or grow a streak without practising. Nothing in the client calls it. Its one caller is the trigger `on_quiz_result_created`, through `handle_quiz_completion`, which is `SECURITY DEFINER` and runs as its owner. The migration also revokes it from `authenticated` and keeps `service_role`.
2. **3.4 does not refuse an unanswered question.** A quiz that ran out of time can have questions without a graded answer. The sketch raised an error for those, and the whole report would have been lost. They are stored as not answered: `userResponse` null, `isCorrect` false.
3. **3.4 takes three more values from the database.** `totalQuestions` is the number of questions in the attempt, so the client cannot shrink it. `correctAnswer` is found the way `submit_quiz_answer` grades, so the report cannot show another right answer next to `isCorrect`. `completedAt` is the assignment's own `completed_at`, the date the parent pages show.
4. **3.4 checks the payload.** `questions` must be an array of objects, each with the `id` of a question of the attempt. Anything else is refused with `Malformed snapshot`, and nothing is stored.

Verified on 2026-12-13:

- **Rehearsal, rolled back, before and after.** Against live as it was: a second submit overwrote the answer and counted as correct; a participant set `challenger_score`; a student set their streak to 999 and could call the streak function. After the migration: a second submit returns the first answer with `replayed: true`; a participant's update changes nothing, insert and delete are refused, and the opponent can still accept through the RPC; the streak table and the function are refused, and a quiz result still moves the streak through the trigger.
- **The report function, rolled back, on a real completed assignment.** A payload claiming every answer was right and a score of 100 was stored with the real score, 10 questions, and every result equal to the graded answer. A question without an answer was stored as not answered. Another user, a foreign question, five malformed payloads and a never-completed assignment were all refused, and stored nothing.
- **On live, through the public API, as the test student.** Three questions answered twice each kept the first answer, including right-then-wrong and wrong-then-right. The stored answers are the first ones. Editing the streak, calling the streak function and calling the report function for an unknown assignment are refused. The report function, given the student's own completed report with every result replaced by a lie, stored the real score, count and results with the text unchanged.
- The body of each function on live has the same fingerprint as its migration file.
- **Drift check (§9):** 155 policies. Against the snapshot from before S0, only `students`, `user_roles`, `arena_challenges` and `student_streaks` differ.
- **Five gates:** type check clean, 202 tests, build OK, lint 0 errors, text check clean.

Not verified:

- A duel played end to end by two students. It needs a second student login.
- A parent's view of a freshly completed assignment, and the student's review of it. The test student has no pending assignment; it needs a parent login.
- The streak going up on a new day. The test student had already practised today. The trigger path was checked in the rehearsal.

Side effects on the test student: one more completed practice quiz (1 of 3 right, 23 EP).

### 3.1 H2 — the first answer is final

The deployed `submit_quiz_answer` ends with `ON CONFLICT (session_id, question_id) DO UPDATE SET selected_index = EXCLUDED.selected_index …` and returns `correct_index` (`20261130140000_scoring_integrity.sql:154-166`). A student can submit anything, read the correct answer, and submit again.

Immediate feedback after answering is a designed feature (`useQuizAnswers.ts:52-70`, `quizSession.ts:6-7`), so keep the feedback and stop the overwrite.

**Migration** `<ts>_submit_answer_first_answer_final.sql`. Keep `CREATE OR REPLACE`. Copy the function as it stands and change only the end:

```sql
  INSERT INTO public.quiz_session_answers (session_id, question_id, selected_index, is_correct, graded, time_spent_ms, answered_at)
  VALUES (p_session_id, p_question_id, p_selected_index, v_is_correct, true, v_server_time_ms, now())
  ON CONFLICT (session_id, question_id) DO NOTHING;

  IF NOT FOUND THEN
    -- a retried request gets the first answer back; it cannot be changed
    SELECT selected_index, is_correct INTO v_selected_index, v_is_correct
    FROM public.quiz_session_answers
    WHERE session_id = p_session_id AND question_id = p_question_id;
    RETURN jsonb_build_object('is_correct', v_is_correct, 'correct_index', v_correct_index,
      'explanation', v_question.explanation, 'selected_index', v_selected_index, 'replayed', true);
  END IF;

  RETURN jsonb_build_object('is_correct', v_is_correct, 'correct_index', v_correct_index,
    'explanation', v_question.explanation, 'selected_index', p_selected_index, 'replayed', false);
```

Add `v_selected_index integer;` to the declarations. Take the rest of the body unchanged from the deployed definition (`SELECT pg_get_functiondef('public.submit_quiz_answer'::regproc);`), which matches the file. `-- ROLLBACK:` recreate the function from that definition.

**Client:** add `selected_index: number` and `replayed: boolean` to the return type (`src/services/quizSession.ts:43-55`). In `useQuizAnswers.ts:52-70`, push `result.selected_index` (not the local selection) to `userResponses`, and when `replayed` is true show a toast: "Your first answer was kept."

**Tests:** `src/services/__tests__/quizSession.test.ts:130` (shape) and `src/pages/__tests__/QuizPage.test.tsx:69-74` (fixture) need the two new fields. Add a replay case.

**Verify:** answer a question, then call the RPC again for the same question with a different index. The row in `quiz_session_answers` is unchanged and the response has `replayed: true`.

### 3.2 H4 — duels are changed only through RPCs

The policy `20261002230000_server_authoritative_scoring_phase_b_rls_lockdown.sql:58-79` lets a participant change any column of a pending or accepted duel. The client never updates `arena_challenges` directly: it only subscribes (`src/pages/DuelOfMindsPage.tsx:106`) and reads (`src/components/quiz/useQuizSession.ts:268`). Every transition goes through a `SECURITY DEFINER` RPC.

```sql
DROP POLICY IF EXISTS "Participants can update status only" ON public.arena_challenges;
DROP POLICY IF EXISTS "Participants can update challenges" ON public.arena_challenges;
```

`-- ROLLBACK:` recreate the policy from the lines above.

**Verify:** in the Arena, challenge, accept, play and finish a duel. Then, as a participant JWT, `PATCH /rest/v1/arena_challenges?id=eq.<id>` with `{"challenger_score":99}` changes nothing.

### 3.3 M3 — streaks are written only by the database

The client only reads `student_streaks` (`StudentDashboard.tsx:130`, `StudentLayout.tsx:75`, `StudentProgressPage.tsx:77`, `StudentDashboardOverview.tsx:162`, `StudentReportDialog.tsx:67`, `ParentReportsPage.tsx:147`). Nothing calls `update_student_streak`.

```sql
DROP POLICY IF EXISTS "Students can insert own streak" ON public.student_streaks;
DROP POLICY IF EXISTS "Students can update own streak" ON public.student_streaks;
REVOKE INSERT, UPDATE, DELETE ON public.student_streaks FROM authenticated;
```

As built, the migration also revokes `update_student_streak(uuid)` from `authenticated`: see 3.0, point 1.

**Verify:** the test child completes a quiz on a new day and their streak changes. A direct `PATCH /rest/v1/student_streaks` changes nothing.

### 3.4 M2 — assignment reports come from the graded answers

**As built, the function on live differs from the sketch below in three ways: see 3.0, points 2 to 4. The sketch is kept as the first design.**

Today the student's client writes the assignment's `questions_snapshot` after completion (`src/components/quiz/useQuizSession.ts:577-585`), and the student's update policy allows every column. So a student can set `score`, `status`, `completed_at`, or write any report for their parents. The guard trigger only protects six configuration columns and the two status values.

Assignments are created without a snapshot (`AssignPracticeDialog.tsx:193-202`) and the quiz gets its questions from the sanitized `get_practice_bank`, so there is no answer key to read ahead of time. The server already stores the true result (`practice_assignments.score`, set in `finalize_quiz_session`, `20261130140000_scoring_integrity.sql:282-287`).

Release in this order, because the old client's write has no error handling and would fail silently:

**Release 1 — migration A (additive).** A function that accepts the client's presentation fields but takes every result from the database.

```sql
CREATE OR REPLACE FUNCTION public.save_assignment_snapshot(p_assignment_id uuid, p_snapshot jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_session   public.quiz_sessions;
  v_owner     uuid;
  v_question  jsonb;
  v_answer    record;
  v_questions jsonb := '[]'::jsonb;
  v_answers   jsonb := '[]'::jsonb;
  v_responses jsonb := '[]'::jsonb;
BEGIN
  SELECT s.user_id INTO v_owner
  FROM public.practice_assignments a JOIN public.students s ON s.id = a.student_id
  WHERE a.id = p_assignment_id;
  IF v_owner IS NULL OR v_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Not permitted';
  END IF;

  SELECT * INTO v_session FROM public.quiz_sessions
  WHERE assignment_id = p_assignment_id AND status = 'completed'
  ORDER BY completed_at DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment is not completed'; END IF;
  IF jsonb_typeof(p_snapshot -> 'questions') <> 'array' THEN RAISE EXCEPTION 'Malformed snapshot'; END IF;

  FOR v_question IN SELECT * FROM jsonb_array_elements(p_snapshot -> 'questions') LOOP
    SELECT is_correct, selected_index INTO v_answer FROM public.quiz_session_answers
    WHERE session_id = v_session.id AND question_id = (v_question ->> 'id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Question % is not part of this attempt', v_question ->> 'id'; END IF;
    v_questions := v_questions || jsonb_set(jsonb_set(v_question,
                    '{isCorrect}', to_jsonb(v_answer.is_correct)),
                    '{userResponse}', to_jsonb(v_answer.selected_index));
    v_answers   := v_answers   || to_jsonb(v_answer.is_correct);
    v_responses := v_responses || to_jsonb(v_answer.selected_index);
  END LOOP;

  UPDATE public.practice_assignments
  SET questions_snapshot = p_snapshot || jsonb_build_object(
        'questions', v_questions, 'answers', v_answers, 'userResponses', v_responses,
        'score', score, 'totalQuestions', jsonb_array_length(v_questions), 'completedAt', completed_at)
  WHERE id = p_assignment_id;
END; $$;
REVOKE EXECUTE ON FUNCTION public.save_assignment_snapshot(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_assignment_snapshot(uuid, jsonb) TO authenticated;
```

Before writing it, confirm the snapshot keys in `useQuizSession.ts:215-232` and `:560-575` (`id`, `question_number`, `isCorrect`, `userResponse`). The field names above are taken from those lines.

**Release 2 — client.** Replace the direct update at `useQuizSession.ts:577-585` with `supabase.rpc("save_assignment_snapshot", { p_assignment_id: assignmentId, p_snapshot: questionsSnapshot })`, and surface errors with a toast. Regenerate `types.ts`.

**Release 3 — migration B.** Only after the release-2 client is live on **both** sites, `https://www.eclatapp.xyz` and `https://eclatapp.com.ng`. Production is served from `main` and keeps the old client until the next release from `staging`. The old client's write has no error handling, so once the policy is gone it fails silently and an assignment completed there has no report. To see which client a site serves, look for `save_assignment_snapshot` in the assignment quiz's bundle: `~/.cache/eclat-audit/s1-client-check.mjs` does this for the reset pages and takes the same approach.

```sql
-- live name, then the name used in the migration files
DROP POLICY IF EXISTS "Students can update assignments assigned to them" ON public.practice_assignments;
DROP POLICY IF EXISTS "Students can update own assignments" ON public.practice_assignments;
```

**Verify:** the test child completes an assignment. The parent's report (`ParentAssignmentsPage.tsx`, `MyChildren.tsx`, `ParentDashboard.tsx`) shows the questions and the server score. Calling the RPC with `score: 100` in the payload stores the real score. A direct `PATCH` on `score` changes nothing.

---

## 4. Phase S3 — Invitations, admin permissions, certificates

**Findings:** M6, M9, M8, N6. **Branch:** `fix/audit-s3-accounts-and-admin`. **Deploy order:** migration → Edge Functions (`complete-quiz-session` only, for certificates) → client.

### 4.1 M6 — admin invitations have not worked since 2026-10-03

The setup page is used by people who have no account yet, so its lookup has to be anonymous:

- `src/pages/AdminPasswordSetupPage.tsx:75` calls `get_invitation_details` with the anonymous client.
- `supabase/functions/create-admin-user/index.ts:198-199` calls it with the anonymous client too (`:33-36`).

`20261003180000_rpc_surface_hardening.sql:38` revoked the function from `anon`. Live data agrees: the last invitation was accepted on 2026-09-01, none since the revoke, and the newest admin (2026-10-12) was created some other way.

The deployed body is not the one in the files, and the deployed one is the right shape: it returns `permissions`, which the page reads (`AdminPasswordSetupPage.tsx:87`). So codify the **live** body, tighten it, and restore the grant.

**Migration** `<ts>_restore_invitation_lookup.sql`:

```sql
CREATE OR REPLACE FUNCTION public.get_invitation_details(_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE inv_record RECORD;
BEGIN
  IF _token IS NULL OR length(_token) < 20 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid invitation link');
  END IF;
  SELECT id, target_email, full_name, is_super_admin, permissions, expires_at INTO inv_record
  FROM public.admin_invitations
  WHERE token = _token AND status = 'pending' AND expires_at > now();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid or expired invitation');
  END IF;
  RETURN jsonb_build_object('success', true, 'invitation', jsonb_build_object(
    'id', inv_record.id, 'target_email', inv_record.target_email, 'full_name', inv_record.full_name,
    'is_super_admin', inv_record.is_super_admin, 'permissions', inv_record.permissions,
    'expires_at', inv_record.expires_at));
END; $$;
GRANT EXECUTE ON FUNCTION public.get_invitation_details(text) TO anon, authenticated;
```

The live body also returned `status` and gave different errors for accepted and expired invitations. Before applying, grep which fields `create-admin-user` reads from the result and keep any it needs. The token is random and long, so the anonymous lookup is safe; one error message for every failure reveals nothing about a token.

**Verify:** invite a mailbox you control, open the link, set a password, sign in to the admin area. `admin_invitations.status` is `accepted`.

### 4.2 M9 — `finalize_admin_creation`

It has no caller and no check that `_user_id` is the caller. Revoke it; Edge Functions use the service key.

```sql
REVOKE EXECUTE ON FUNCTION public.finalize_admin_creation(uuid, uuid) FROM authenticated;
```

### 4.3 M8 — enforce the permission flags in the database

`subjects` already enforces `canManageQuestions` in its policies. Competitions, flagged questions, the question tables and system settings do not. One helper, then the policies:

```sql
CREATE OR REPLACE FUNCTION public.has_permission(_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.admins
    WHERE user_id = auth.uid() AND is_active
      AND (is_super_admin OR (permissions ->> _permission)::boolean = true));
$$;
REVOKE EXECUTE ON FUNCTION public.has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(text) TO authenticated;
```

| Table | Policies to replace | Required permission |
| --- | --- | --- |
| `competitions` | insert, update, delete | `canManageCompetitions` |
| `flagged_questions` | "Admins can view and manage flags" | `canManageFlags` |
| `quiz_questions_year6`, `quiz_questions_year9`, `quiz_options_year6`, `quiz_options_year9`, `comprehension_passages_year6`, `comprehension_passages_year9` | insert, update, delete | `canManageQuestions` |
| `system_settings` | "Admins can update settings" | super admin only |

Each new policy uses `USING ((SELECT public.has_permission('<key>')))` and, for insert, the same as `WITH CHECK`. The `SELECT` policies stay as they are.

- The helper is `SECURITY DEFINER`, so it does not re-enter RLS on `admins` (the recursion trap in §0.5 of the other plan).
- Rewriting the `flagged_questions` policy also removes the last thing a self-issued `admin` label was good for.
- Do the one for `flagged_questions` first; it has the only non-`admins`-based admin policy in the schema.
- `canManageUsers` is left alone — see §10.

**Verify:** with an admin whose `canManageCompetitions` is false, insert into `competitions` fails with `42501`; with it true, it succeeds. Undo the test row.

### 4.4 N6 — certificates

Today a student's browser inserts the certificate (`src/services/gamification/certificateService.ts:76-79`), and the read policy is `USING (true)` for everyone, anonymous included (`20260926160000_phase3_ecosystem_and_parent_digests.sql:96`). The table is empty, so there is no data to migrate.

1. **Migration.** Drop "Students can insert own certificates" and "Public / authenticated users can view certificates". Add `SELECT` for the student, their parents and admins, copying the shape of the `student_badges` policies. Add two functions:
   - `issue_certificate(p_student_id uuid, p_certificate_type text, p_title text, p_description text, p_metadata jsonb) RETURNS uuid`, `SECURITY DEFINER`, `service_role` only. It generates the verification code and refuses a duplicate title for the same student.
   - `verify_certificate(p_code text) RETURNS jsonb`, `SECURITY DEFINER`, executable by `anon`. It returns only what the certificate shows (title, student name, school, issue date), never the row.
2. **`complete-quiz-session/index.ts`.** It already runs the gamification engines. After `finalize_quiz_session` succeeds, issue the certificates the engine awarded through the new RPC with the service client.
3. **Client.** `issueCertificate` (`certificateService.ts:40-91`) calls the Edge Function; `verifyCertificateByCode` (`:97-122`) calls `verify_certificate`; `fetchStudentCertificates` (`:127-139`) is unchanged.

**Verify:** earning a certificate creates the row server-side; the public verification page works signed out; a direct insert into `student_certificates` fails with `42501`.

---

## 5. Phase S4 — Exposure and bucket limits

**Findings:** H5, N5, M4, N4, part of N8. **Branch:** `fix/audit-s4-exposure`. **Deploy order:** migration → client PR (if a revoked RPC is still referenced).

One migration, `<ts>_exposure_and_bucket_limits.sql`.

### 5.1 H5 — question images

`20260628_add_question_images.sql:31-44` lets every signed-in user upload, update and delete in `question-images`. Only the admin dialogs upload (`src/components/admin/AddQuestionDialog.tsx:230-234`, `EditQuestionDialog.tsx:164-168`). Drop the three write policies and recreate them:

```sql
CREATE POLICY "Admins can upload question images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'question-images' AND (SELECT public.has_permission('canManageQuestions')));
-- same body for UPDATE (USING) and DELETE (USING)
```

Keep "Authenticated users can view question images". `-- ROLLBACK:` recreate from the lines above. Depends on `has_permission` from phase S3.

### 5.2 N5 — `avatars` bucket

```sql
UPDATE storage.buckets
SET file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','image/gif']::text[]
WHERE id = 'avatars';
```

The limit applies to new uploads only. `-- ROLLBACK: UPDATE storage.buckets SET file_size_limit = NULL, allowed_mime_types = NULL WHERE id = 'avatars';`

### 5.3 M4 — leaderboard

The only caller is signed-in (`src/utils/leaderboard.ts:94`).

```sql
REVOKE EXECUTE ON FUNCTION public.get_public_leaderboard() FROM anon;
```

Update `src/utils/__tests__/leaderboard.test.ts:13` if it assumes anonymous access. What signed-in users see is §10.1.

### 5.4 Anonymous reads of league tables

`league_cohorts` and `league_cohort_members` are readable by anyone. Replace both "Public/authenticated can view …" policies with the same policy `TO authenticated`.

### 5.5 N4 — functions callable through the API

Revoke `EXECUTE` from `anon` and `authenticated` on:

- every trigger function: `handle_*`, `set_*`, `enforce_*`, `validate_*` (11 functions);
- `lookup_school_by_code`, `expire_old_invitations`, `generate_invitation_token`.

**For each one, grep first:** `grep -rn '<name>' src supabase/functions --include=*.ts --include=*.tsx | grep -v types.ts`. A trigger function needs no grant for its trigger to fire. Keep the grant where the client calls it: `count_duplicate_question_clusters`, `get_admin_subjects_with_counts` and `get_user_unique_id` may be used by the admin dedupe screens.

### 5.6 Manual, in the dashboard

Turn on **Leaked password protection** in the Authentication settings. It is off today (advisor `auth_leaked_password_protection`).

**Verify:** `get_advisors` lint 0028 and 0029 shrink to the functions you chose to keep. An admin can still upload a question image; a student JWT cannot. The leaderboard still loads signed in.

### 5.7 N9 — the client IP that Edge Functions trust

`send-verification-email/index.ts:92-97` takes the caller's IP from `x-forwarded-for` first. On this platform the caller chooses that header. Tested on 2026-12-13 with preflights to `send-password-reset` and the edge logs: a request carrying `x-forwarded-for: 1.2.3.4, 5.6.7.8` reached the function with exactly that value. No address was added.

| Header | On this platform |
| --- | --- |
| `x-forwarded-for` | Passed through as the caller sent it. Not trustworthy. |
| `x-real-ip` | Overwritten with the caller's address. |
| `cf-connecting-ip` | A forged value is refused with 403. |

So the limit of 10 mails per IP per hour in that function can be sidestepped by changing the header on every request. Its per-user cooldown still holds, and the function itself requires a valid JWT: the gateway's `verify_jwt` is off for it, but it calls `auth.getUser` at `:66` and answers 401 without one. It is the only other function that reads an IP header.

1. Replace lines 92-97 with `clientIp((name) => req.headers.get(name))` from `_shared/passwordReset.ts`. Move it to its own file under `_shared/` if you prefer.
2. Redeploy `send-verification-email`.

**Verify:** in the edge logs for a request that sent a forged `x-forwarded-for`, `request.headers.x_real_ip` equals `request.headers.cf_connecting_ip`. The two were equal for every request seen during the test.

---

## 6. Phase S5 — Repair the drift

**Finding:** N7. **Branch:** `fix/audit-s5-reconcile-migrations`. **After:** S2 and S3. One migration, `<ts>_reconcile_live_schema.sql`.

### 6.1 Finish `20260526090000`

These were never deployed: four triggers (`:215-216`, `:361-362`, `:417-418`, `:460-461`) and the functions `notify_practice_assignment_created` and `notify_practice_assignment_completed`. One visible result: **students are not told when a parent, teacher or school assigns them practice.** The client removed its own notification on the assumption that the trigger exists (`src/components/AssignPracticeDialog.tsx:206-207`).

1. Copy the two functions and four triggers into the new migration.
2. Rehearse. The functions were written in May; confirm they compile against today's schema (`questions_snapshot`, `created_by_teacher_id`) and that the notification rate-limit trigger accepts them.
3. Create the parent assignment policies under the names the files use ("Parents can view their children's assignments", "Parents can update their children's assignments", "Parents can create assignments for their children") and drop the four live-only names: "Parents can create assignments", "Parents can view assignments they created", "Students can view assignments assigned to them", "Students can update assignments assigned to them". Recreate the student read policy as "Students can view own assignments".

### 6.2 Make a fresh build match live

`DROP POLICY IF EXISTS` for policies that exist only in the files:

| Table | Policy |
| --- | --- |
| `schools` | "Parents can view their children's schools", "Schools can view own record (existing)", "Students can view own school" |
| `subscriptions` | "Parents can view subscriptions for their children", "Students can view own subscriptions" |
| `admin_invitations` | "Users can view their own invitations" |
| `school_classes` | "Schools can create their classes" |

### 6.3 Codify what exists only live

- `admin_invitations` — "Super admins can delete invitations": create with explicit `TO authenticated`.
- `get_invitation_details`: done in S3.
- `create_arena_challenge`: redeploy the file's latest version (`20261012090100_quick_duel_and_matchmaking.sql:30`). The deployed one differs only in notification wording.

### 6.4 Correct the record

- `docs/RLS_POLICY_AUDIT.md:362` and `:401` list the two live-only insert policies with no flag. Mark them, and add a note: a "last touched migration" that is a `DROP` means the policy must not exist.
- §10.5 decides how the history table is repaired.

---

## 7. Phase S6 — Hygiene

**Findings:** M10, N8, the low items of the audit. **Branch:** `refactor/audit-s6-hygiene`, or one PR per item. Behaviour-neutral apart from 7.1.

### 7.1 M10 — replace `exceljs`

`package.json:58` pins `exceljs ^4.4.0`. It replaced `xlsx` in phase 6, but `npm audit` now reports 8 advisories (2 high) through it, and it builds a 966 kB chunk (`SchoolBulkStudentDialog`).

Consumers: `src/components/school/SchoolBulkStudentDialog.tsx` (template download and upload parsing) and `src/components/school/__tests__/bulkStudentIngestion.test.ts` (round-trips fixtures).

1. Evaluate the smallest candidates first: `read-excel-file` with `write-excel-file`. They were **not** evaluated for this plan — check their audit output and browser build size before choosing.
2. Swap only the parsing and template layer. Keep the validation and its error messages exactly; the test asserts them.
3. The CSV path (`papaparse`) is untouched.

**Acceptance:** `npm audit --omit=dev` reports 0 critical and 0 high; the bulk dialog chunk is under 300 kB; `bulkStudentIngestion.test.ts` passes unchanged; a real `.xlsx` and `.csv` upload succeed on staging.

### 7.2 Images

| File | Size |
| --- | --- |
| `public/og-image.png` | 1.5 MB |
| `src/assets/pic7.png` | 2.2 MB |
| `src/assets/pic6.png` | 1.3 MB |
| `src/assets/logo-light-0.png` | 1.5 MB |
| `src/assets/pic5.png` | 2.1 MB |

Resize each to the largest size it is displayed at and export WebP. `public/og-image.png` is fetched by link previews: keep it under 300 kB, at the same URL and dimensions.

### 7.3 Dead code

- SQL functions with no caller in `src` or `supabase/functions` — the grep in 5.5 gives the list. Drop them in one migration, with each definition pasted into `-- ROLLBACK:`.
- 16 unused shadcn components under `src/components/ui`. Confirm each with `grep -rn "components/ui/<Name>" src` before deleting it.
- The route table in `README.md` is stale.

### 7.4 Platform lint (N8)

- `pg_trgm` is installed in `public`, which puts 31 of its functions in the API schema (lint 0014). Moving it to `extensions` means updating the `search_path` of the two dedupe functions that call `set_limit` and `similarity`. Rehearse, and do it last.
- 146 policies re-evaluate `auth.uid()` for every row (lint 0003), and 207 role and action pairs carry several permissive policies (lint 0006). Both are performance warnings. Wrap calls as `(SELECT auth.uid())` when you already touch a policy; no dedicated pass.

### 7.5 CI

Add a job that type-checks the Edge Functions (`deno check supabase/functions/*/index.ts`). They have no CI today. `send-password-reset` and its two helpers pass it (Deno 2.9.9). `npx -y deno` runs it without installing Deno. Only `send-password-reset` was checked; the others were not.

### 7.6 Duplicate notification

The audit noted a duplicate notification on quiz completion. Reproduce it first and change nothing if it does not reproduce.

---

## 8. Rehearsal procedure (one shared project)

1. **Before any phase that changes a function or policy**, export what you would need to undo it: `SELECT policyname, cmd, roles, qual, with_check FROM pg_policies WHERE tablename = '<t>';` and `SELECT pg_get_functiondef('<fn>'::regproc);`.
2. **Rehearse.** In the SQL editor run one script: `BEGIN;` then the migration file's contents, then that phase's verification queries, then `ROLLBACK;`. Nothing is kept. `CREATE INDEX CONCURRENTLY` cannot run inside a transaction.
3. **Apply for real:** `npx supabase db query --remote -f supabase/migrations/<file>.sql`.
4. **Verify** with the phase's queries and probes.
5. Check Database → Backups for a recent backup before S2 and later.
6. **Through the MCP instead.** Rehearse with one `DO` block that ends in `raise exception`, so that it always rolls back (the form in 1.5). `apply_migration` timed out twice on S0 and worked on S1. It writes the history row the other way round from the CLI: `version` is the time it ran and `name` is the string passed to it. Pass the file's timestamp as the name, then put the row into the CLI's form, `version = '<timestamp>'` and `name = '<slug>'`, as was done for S1.

**Timing:** low-traffic hour. Avoid Sunday 23:59 UTC (league reset) and 02:15 UTC (points reconcile).

---

## 9. Drift check — run after every migration

```sql
-- Policy names per table: compare with what the migrations should produce
SELECT tablename, string_agg(policyname || '/' || cmd, ' | ' ORDER BY policyname, cmd)
FROM pg_policies WHERE schemaname = 'public' GROUP BY tablename ORDER BY tablename;

-- Functions still open to anonymous callers (should be a short, intentional list)
SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND has_function_privilege('anon', p.oid, 'EXECUTE') ORDER BY 1;

-- Functions open to signed-in users that should not be
SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('update_student_cohort_points', 'reset_weekly_league_cohorts',
                    'reconcile_student_points_ledger', 'finalize_admin_creation')
  AND has_function_privilege('authenticated', p.oid, 'EXECUTE');   -- expect 0 rows
```

The scripts that produced the exact diff are in `~/.cache/eclat-audit/` (`sqlindex.mjs`, `diff-live.mjs`, notes in `HANDOFF.md`). §10.6 decides whether they move into the repo.

---

## 10. Parked decisions — surface, do not act

1. **Leaderboard for signed-in users (M4).** After S4 it is no longer anonymous, but every signed-in user still sees minors' full names and schools. Options: keep as a product feature; first name plus initials; students only.
2. **Self-service school accounts (M1).** `provision-user` (deployed v75) gives any user the `school` role and a `schools` row. Options: keep; or mark new schools pending until an admin approves, and hide pending schools from students.
3. **Premium without payment (M5).** `src/components/parent/DummyPaymentModal.tsx:44` calls `upgrade-premium` (`manage-student-account/index.ts:209`). Options: disable behind a secret that defaults to off; or keep until payments exist.
4. **Immediate feedback in daily challenge and duels.** After S2 the feedback can no longer be used to change an answer. If product also wants the correct answer withheld until the end, the key is already returned at completion (`complete-quiz-session/index.ts:438-459`); it is a small change to `submit_quiz_answer`.
5. **Migration history.** Record the 13 hand-applied files with `npx supabase migration repair --status applied <version>`, and apply future migrations with `npx supabase db push` so the history stays true. `repair` writes to the history table; confirm the list before running it. State on 2026-12-13: `20261213021600` (S0) is applied and not recorded; `20261213034444` (S1) is applied and recorded.
6. **Audit tooling in the repo.** Commit the index and diff scripts under `scripts/audit/` and run the drift check from CI, or keep them as a local tool.
7. **`http://localhost:5173/**` and `http://localhost:8080/**`** are in the shared project's redirect list. They are needed for local development against this project. Low risk; leave unless you can move development to a preview branch.
8. **`canManageUsers`** is not enforced in the database. Enforcing it touches user and role management; needs its own design.

---

## 11. Not verified when this plan was written

- No exploit was executed against live. The two live-only policies and H1 are confirmed from policy text, privileges, the deployed function bodies and the Auth server source. H1 and M11 were reproduced offline, against the deployed `send-password-reset` source with stand-ins for Auth, the database and Resend (2.3).
- No reset with a real mail has gone through the new `send-password-reset` on live. It is deployed as version 9 and was checked on live without sending mail (2.3). Whether `PUBLIC_SITE_URL` is set on the project could not be read; both cases were tested offline.
- `supabase-js` 2.76.1 sends the redirect of `generateLink` on the wire as `redirectTo`. Whether the Auth server reads that key was not checked. It does not affect the mailed link, which the function builds itself.
- `save_assignment_snapshot` (3.4) is built and tested; see 3.0. `has_permission` (4.3) is still a sketch and needs the category-check from §0.4 of the other plan.
- The two notification functions from `20260526090000` have not been compiled against today's schema.
- Alternatives to `exceljs` were not evaluated.
- Deployed source was read for `send-password-reset` and `provision-user` only. The other 12 Edge Functions were checked by JWT flag only.
- Policy expressions were compared for the policies tied to findings; the rest were compared by name and command.
