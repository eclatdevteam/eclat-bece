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
| How migrations are applied | By hand: `npx supabase db query --remote -f <file>`. When this was written the history table had 76 of the 89 files; the 13 missing ones are applied. On 2026-12-13 it has 82 of 96: S0's file is the 14th that is applied and not recorded (§10.5); S1, S2 and the three files of that day (3.5, the parents' read rule, S3) are recorded. Each of the three was applied through the Supabase MCP, and its history row was corrected to the file's version and name. On 2026-12-13 it has 84 of 98: S4's two files are recorded too, by another route: the MCP's apply tool timed out three times without reaching the database, so each file was applied through the linked command line's connection by one block that carries the file as hex, checks its md5, applies it and writes its history row in the same transaction (§8, step 7). On 2026-12-19 it has 85 of 99: the leaderboard's file is recorded too, by the same route (5.3); and, later that day, 86 of 100: release 3 is recorded (3.4). In the evening of 2026-12-19 the history was repaired (S5, 6.5): every file in the folder has a row of its own version. The table has 103 rows for 101 files. Two of the rows are older entries under other version strings, for two files that are now recorded under their own as well. S6 adds three files, each applied by that route and recorded: `20261219221000`, `20261219225000` (2026-12-19) and `20261220065238` (2026-12-20). On 2026-12-20 the table has 106 rows for 104 files. |
| **Live is not the migration files** | Policies differ on 7 tables, 2 deployed functions differ, 4 triggers and 2 functions from `20260526090000` were never deployed. Details in phase S5. One more was found on 2026-12-13: on `quiz_results` the parent's read rule has the same name on live and in the files, but an older expression (N10). The same name does not mean the same rule, so S5 must compare expressions. Found the same day: the school's read rule on `quiz_results` has the same wrong comparison (N14), and `generate_invitation_token` has failed on live since its search path was pinned (4.0), while the file reads as sound. **Closed on 2026-12-19 by S5** (`20261219195800`, 6.5): after it, the folder's final state and live agree on every rule, every function body and every trigger, bar two rules on tables that the files drop and the functions of `pg_trgm` (S6). |
| Why that matters here | **Write every migration against the live database, not against the files.** When a policy has drifted, address both names (see 0.2). |
| Exploits | None were run. Every finding of the audit comes from reading policy text, privileges and function bodies. M12 and M13 were shown in a rehearsal on live that rolled back (3.5), and so was every defect of S3 (4.0). |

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
| H5 | High | `question-images` bucket writable by every signed-in user | S4 (applied 2026-12-13) |
| M2 | Med | Students can rewrite their assignment's score and the report their parents see | S2; closed by release 3 on 2026-12-19 (3.4) |
| M3 | Med | `student_streaks` writable by students | S2 |
| N3 | Med | Weekly league reset and points reconcile callable by any signed-in user | S0 |
| M6 | Med | Admin invitation setup has not worked since 2026-10-03 | S3 |
| M9 | Med | `finalize_admin_creation` has no caller and no authorisation | S3 |
| M8 | Med | Admin permission flags are not enforced outside `subjects` | S3 |
| N6 | Med | Certificates are self-issued and world-readable | S3 |
| M4 | Med | Leaderboard readable anonymously, with every student's full name, id and photo link | S4 (applied 2026-12-19: the name is shortened in the database, and a visitor gets no id and no photo link, 5.3) |
| N5 | Low | `avatars` bucket: no size or file-type limit | S4 (applied 2026-12-13) |
| N4 | Low | Trigger and helper functions callable through the API | S4 (applied 2026-12-13) |
| N7 | Med | Live schema cannot be reproduced from the migration files | S5 (applied 2026-12-19: `20261219195800`, 6.5) |
| M10 | Low | `exceljs`: 8 advisories (2 high), 966 kB chunk | S6 |
| M11 | Med | Password-reset e-mail: the `role` field of the request was spliced into the link inside the mail, so any caller could add markup to a genuine reset e-mail. Found while building S1 | S1 |
| M1 | Med | Any user can self-grant the `school` role | §10 (decision) |
| M5 | Med | Premium self-granted with no payment | §10 (decision) |
| N8 | Info | Platform lint: leaked-password protection off, `pg_trgm` in `public`, performance warnings | S4, S6; `pg_trgm` moved on 2027-01-01 (7.4) |
| N9 | Med | Per-IP limit of `send-verification-email` can be bypassed: it trusts `x-forwarded-for`, which this platform passes through as the caller sent it. Found while building S1 | S4 (deployed 2026-12-19, version 84) |
| M12 | Med | An assignment can be attempted again after it is completed, and by another student who has its id. The score, the completion time and the report are replaced. Found on 2026-12-13 while checking S2 | 3.5 (applied 2026-12-13) |
| M13 | Med | What an assignment contains is the client's choice: which questions, how many, and the time limit. Found with M12 | 3.5 (the database picks the questions since 2026-12-13); the time taken is recorded since `20261213084330` (2026-12-13), see 5.8 |
| N10 | Med | Parents cannot read any of their children's quiz results: the live rule compares the child's `parent_id` with the parent's user id. It fails closed. Found on 2026-12-13 | `20261213070538` (applied 2026-12-13) |
| N11 | Low | No read rule for parents on `student_streaks`. The report page falls back to the profile's streak. Found on 2026-12-13 | S5 (applied 2026-12-19, 6.5) |
| N12 | Low | `send-password-reset`: how long it takes says whether a mail was sent. Found on 2026-12-13 | 2.5 (not built) |
| N13 | Low | Any admin can write an audit entry under another admin's id, with any action text. Found on 2026-12-13 while checking S3 | S3 (applied 2026-12-13) |
| N14 | Med | Schools cannot read their students' quiz results: the same wrong comparison as N10, in the rule next to it. Found on 2026-12-13 while building the fix for N10 | `20261213070538` (applied 2026-12-13) |
| N15 | Low | `generate_invitation_token` fails on live: its search path was pinned to `public`, and `gen_random_bytes` lives in `extensions`. Inviting an admin stopped at the dialog's third step. Part of M6. Found on 2026-12-13 while building S3 | S3 (applied 2026-12-13) |
| N16 | Low | A student can write any column of their own assignments through the table: the status, with no quiz session and so no score, report or time, and also the score, the completion time, the minutes taken and the report. The second part was seen on 2026-12-19. Nothing in the client writes to that table after creating an assignment. Found on 2026-12-13 while rehearsing S4 | closed 2026-12-19 by release 3 of M2 (`20261219174500`, 3.4). §10.14 |
| N17 | Info | The platform's lints 0026 and 0027 list 40 tables as visible to a visitor and 42 to any signed-in user through the GraphQL endpoint, because those roles hold `SELECT` on them. Row-level security still hides the rows. Nothing in the client or in the Edge Functions uses GraphQL. Seen on 2026-12-13 after S4; checked against the endpoint on 2026-12-19 (§10.15) | §10.15 (decision) |
| N18 | Info | Nine indexes of `20260526090000` are not on live. Two are unique ones: one active subscription per student, and no two usernames that differ only in case. Also found then: the files give a duel at least thirty seconds and live does not. Found on 2026-12-19 while building S5. **A correction of the same day:** the first report said live held one pair of usernames that differ only in case; it does not (the count had grouped the profiles without a username) | fixed 2026-12-19, `20261219221000` (7.7) |
| N19 | Low | Premium could not be bought: `upgrade-premium` writes `subscriptions.metadata`, a column that live did not have, and a plan value that a live-only check refused. Read on 2026-12-19 while planning S6. The state that M5 was in | fixed 2026-12-19, `20261219221000` (7.9, 7.7) |

### 0.4 Sequencing

| Phase | Scope | Effort | Needs a decision first? |
| --- | --- | --- | --- |
| **S0** | Close the live-only write paths | ~1 hour | No — do this first |
| **S1** | Password-reset link | ~0.5 day | No |
| **S2** | Scoring integrity | ~2 days | No |
| **S3** | Invitations, admin permissions, certificates | ~2 days | No |
| **S4** | Exposure and bucket limits | ~1 day | No |
| **S5** | Repair the drift | ~1 day | Decided 2026-12-19. Applied (6.5) |
| **S6** | Hygiene | ~1 day for 7.1 to 7.6; about three more days with 7.7 to 7.11 | Decided 2026-12-19. **Built by 2026-12-20, committed on `refactor/audit-s6-hygiene` and merged as pull request #60:** two migrations are applied and recorded (7.7 and the first part of 7.10) and `complete-quiz-session` is deployed as version 7 (7.11); 7.1, 7.2, 7.3 and 7.6 are on the branch. The five rules of 7.10 followed on 2026-12-20 (`20261220065238`), applied and recorded once both sites served the new client. 7.4, 7.5 and the rest of 7.3 wait for the owner; the owner runs 7.12 |
| **12** | Question counts for admins only (section 12) | about a day | Decided by the owner on 2026-12-20: the teacher is included, and the data as well as the screens. **Done the same day.** The function is deployed (`quiz-utilities`, version 8); the client is merged (PR #63, released to production by PR #64); the file that closes the two count views is applied and recorded. Detail in section 12. |
| **Re-scan** | The findings of 2027-01-01 (section 10, items 23 and 25 to 31) | about a day | Decided by the owner on 2027-01-01: as recommended. **Done the same day for items 23, 25, 27, 28, 29 and 31:** one migration is applied and recorded (`20270101100000`) and `send-support-email` is deployed; the client is on the branch `fix/audit-rescan-rules-and-support-mail`. **Item 30 is done the same day**, with the hygiene the owner named: two more files are applied and recorded (`20270101110000`, the eight functions nothing calls; `20270101120000`, `pg_trgm` to `extensions`), `populate-quiz-data` is deleted from the project, and the type check of the Edge Functions is a gate of CI, on the branch `chore/audit-database-hygiene`, which sits on the first. **Item 26 and items 19, 20 and 22 are done the same day too**, on the branch `chore/audit-dependencies-and-small-fixes`, which sits on the second. Nothing of the re-scan is open. **Item 18, the tools of development, is done the same day** on `chore/audit-dev-tools-upgrade`, which sits on the third: `vite` 8, `vitest` 5, and `npm audit` is clean with the development tools included. |

---

## 1. Phase S0 — Close the live-only write paths (do first)

**Status: applied to live on 2026-12-13 at 02:16 UTC** as `20261213021600_close_live_only_write_paths.sql`, and verified with the queries and the role probes below. It was applied by hand (not recorded in the migration history table). Of the regression checks in 1.4 that need a real sign-in: **a student completes a quiz passed** on 2026-12-13 at 03:31 UTC (practice quiz 5/5, 61 EP, open league week 394 → 455, which is the row `update_student_cohort_points` writes); **a parent creates a child passed** later that day, with the owner's test parent: the app's Edge Function created the account, the child could sign in and fetch questions, the probes below were refused for that child with a real sign-in, and the parent removed the child again through the app's own call (`s0-parent-check.mjs`). The cron check passed: `expire-arena-challenges` succeeded at 02:30:00 UTC, the first run after the change. The other two jobs are not due until 02:15 UTC (reconcile) and Sunday 23:59 UTC (league reset).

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

**Status (2026-12-13, 04:40 UTC): released.** Merged as PR #50 (`6680e57`). The migration is applied to live and the Edge Function is deployed as version 9. On live, without sending mail: every answer is the generic one, the staging Origin is echoed for CORS and a foreign Origin is not, and the function log shows no error. The staging site serves the client. **Three real reset mails went through version 9 on 2026-12-13, and a fourth request sent none (2.3). Still open: the inbox itself, and a reset completed end to end.** This section describes the change as it was built; where that differs from the first version of the plan, it says so.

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

**On 2026-12-13 at 06:14 UTC, through the deployed version 9, with the owner's test parent address** (role `parent`, Origin `https://www.eclatapp.xyz`, a hostile `siteUrl` in every body; `s1-mailbox-check.mjs`). Four requests in four seconds. All four answers were identical and generic, with the Origin echoed for CORS. The function's table has exactly three rows for that address, three seconds apart, each with an IP. The function log shows four calls on version 9, no error, and one line on the fourth: `Password reset request skipped: over the limit`. The first three calls took 0.8 to 1.9 seconds and sent a mail; the fourth took 152 ms.

So the rows "Allowed Origin, hostile `siteUrl`" and "Four requests" hold on the server. Still to be seen in the inbox: the three mails and no more, the link on `https://www.eclatapp.xyz/password-reset?token_hash=` in each, no `attacker.example`, and a reset completed end to end for `parent`, `general` and `admin`. No request has been sent from the production Origin.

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

### 2.5 N12 — the time the function takes says whether a mail was sent

Found on 2026-12-13, in the timings of the check in 2.3. The body of the answer is now the same for everyone, but the time is not. A request that sends a mail takes 0.8 to 1.9 seconds: the link, the mail, the log row. A request that sends nothing returns at once. The fourth request above, over the limit, took 152 ms. From the code, a request for an address without an account takes the same short path, because the link step fails and nothing is sent; that was not timed. A caller can use this to tell which addresses have an account.

**Fix, not built:** answer every request no earlier than a fixed delay after it began, whatever happened on the way. The limits per address and per IP (2.2) already make probing slow. It is one change where the generic answer is returned, and belongs with the next deploy of the function.

---

## 3. Phase S2 — Scoring integrity

**Findings:** H2, H4, M3, M2. **Branch:** `fix/audit-s2-scoring-integrity`. **Deploy order:** see each step; M2 needs three releases in order.

### 3.0 As built, 2026-12-13

**Status.** Steps 3.1, 3.2 and 3.3 are applied to live (05:06 UTC) and verified. Step 3.4 went out in its three releases: the function on 2026-12-13 (05:10 UTC), the client as PR #51 (`c462f4a`), and **release 3 on 2026-12-19** (`20261219174500`, 3.4). Release 3 waited until staging had been released to `main` as PR #55 and both sites served the new client: checked at 18:47 UTC, applied about 18:50 UTC. **M2 is closed, and so is N16 (§10.14).** Release 3 alone would not have closed M2: an assignment could still be attempted again, and by another student who had its id, until `20261213065245` (3.5).

| What | Where |
| --- | --- |
| 3.1, 3.2, 3.3 | `supabase/migrations/20261213050039_first_answer_final_rpc_only_writes.sql`, applied and recorded |
| 3.4, release 1 | `supabase/migrations/20261213050759_save_assignment_snapshot.sql`, applied and recorded |
| 3.1, client | `SubmitAnswerResult` in `src/services/quizSession.ts`; `src/components/quiz/useQuizAnswers.ts` |
| 3.4, client, release 2 | `saveAssignmentReport` in `quizSession.ts`, called from `src/components/quiz/useQuizSession.ts` |
| 3.4, release 3 | `supabase/migrations/20261219174500_assignment_report_release3.sql`, applied and recorded on 2026-12-19 |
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
- **Release 3, 2026-12-19 (3.4):** a rehearsal on live that rolled back, twice (21 of 21 each), then the file applied and recorded. Through the public API with the test accounts: a child's write of status, score, completion time, minutes and report to their own completed assignment answers 200 with no row and leaves the row as it was (both children); the parent's write changes nothing; the parent still assigns, the child still completes and the parent still reads the report, with the database's score (`s2-assignment-check.mjs`, 37 checks); S4's regression passes too (`s4-api-check.mjs`, 15 checks), and the completion of that run recorded its one minute.

With the owner's test parent and two test children, after 05:50 UTC, through the public API and with the calls the app makes (`s2-assignment-check.mjs`, `s2-duel-check.mjs`):

- **A duel from challenge to result.** Child 1 issued the challenge and child 2 saw it, pending. Only child 2 could accept it. Child 1 played and scored 3 of 5; one question was answered twice and the first answer was kept. Child 2 played and scored 1 of 5. The duel's scores are those two counts. The winner and the EP follow the rule of `submit_duel_turn`: 80 and 5, with the 30 EP bonus for a third win in a row. Each child was notified and paid once. The same turn sent again changed nothing, and a completed duel takes no further turn. Neither child can change or delete the duel by writing the table, and creating one that way is refused.
- **An assignment, given and completed.** The parent created it. Child 2 completed it with the calls of the new client and left the last question unanswered, as when a quiz runs out of time. The report went through `save_assignment_snapshot`. The parent's page builds its review from it. What is stored: the graded results, the unanswered question as not answered with its real right answer, and the score of the assignment (67). The client had computed 50, over all four questions.
- **The streak on a new day.** Child 2 had last practised on 12 October. The assignment quiz moved the streak row to today. The count stayed at 1 because the streak had been broken, which is the rule of the function.
- **S0's probes with a real sign-in.** A child account created by the test parent could not insert a student row or a role, and could not call the points function or the streak function.

Not verified:

- The streak rising by one. It needs a quiz on the day after a day with practice, and both children practised today. The rise was shown in the rehearsal only.
- The pages in a browser. The parent's review and the student's review were checked by repeating what those pages read and compute, not by opening them.
- The inbox for S1 (2.3).

Side effects on the test accounts: child 1, one more completed practice quiz (1 of 3 right, 23 EP) and one duel won (110 EP); child 2, two completed assignments (0 and 67) and one duel lost (44 EP in all); the test parent, two assignments given and three reset mails in its inbox. One child account was created for the S0 check and removed again.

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

**Release 3 — migration B.** Only after the release-2 client is live on **both** sites, `https://www.eclatapp.xyz` and `https://eclatapp.com.ng`. Production is served from `main` and keeps the old client until the next release from `staging`. The old client's write has no error handling, so once the policy is gone it fails silently and an assignment completed there has no report. To see which client a site serves: `~/.cache/eclat-audit/s2-client-check.mjs https://www.eclatapp.xyz`. It reads the quiz page's bundle without signing in. On 2026-12-13 at 06:31 UTC the answer was yes for `https://www.eclatapp.xyz` and no for `https://eclatapp.com.ng`.

```sql
-- live name, then the name used in the migration files
DROP POLICY IF EXISTS "Students can update assignments assigned to them" ON public.practice_assignments;
DROP POLICY IF EXISTS "Students can update own assignments" ON public.practice_assignments;
```

**As built on 2026-12-19: `supabase/migrations/20261219174500_assignment_report_release3.sql`, applied and recorded.** The two statements above, with the rule as it was on live in its ROLLBACK block.

It was written and rehearsed first, and kept outside `supabase/migrations/` for three hours: until 18:47 UTC production still served the old client, so nobody could apply it from the folder by mistake. When staging had been released to `main` as PR #55 and `s2-client-check.mjs` said yes for both sites, the file was brought in, its rehearsal was run again, and it was applied at about 18:50 UTC by the route of §8, step 7.

Its rehearsal on live (`rehearsal-r3.tpl.sql`, 21 of 21 both times, rolled back) showed, before the file, that the child marked an assignment completed with no quiz session, and so with no score, report or time (N16), and that the child wrote a score of 100, one minute, the completion time and a report (the part of M2 that release 1 left). After the file, in the same block: every write by a student changes nothing and is not an error; the other child and the parent are refused as before; the child and the parent still read; the parent still creates; an assignment still completes through `finalize_quiz_session`, with its score and its one minute, and its report still goes in through `save_assignment_snapshot` with the real score; the trigger still refuses an assignment without topics; and the old client's direct write changes nothing, which is why the file waited. The table keeps its nine other rules and its grants.

**Verified after applying:** the history row holds the file byte for byte (md5 `91d29378…`). The table has nine rules and one update rule, the schools'. Rules on live: 154 (§9). Through the public API (`~/.cache/eclat-audit/r3-api-check.mjs`, both test children): the child's filter finds the row, the child's write of status, score, completion time, minutes and report answers 200 with no row, and the row is as it was; the parent's write changes nothing. Then the whole flow as the app makes it (`s2-assignment-check.mjs`, 37 checks): the parent assigns, the child completes, the report goes in through `save_assignment_snapshot` with the database's score, the parent reads it, a second attempt is refused, and the other child can neither see nor start it. `s4-api-check.mjs` passes (15 checks).

**Not seen on live:** the old client's write after completion. No site serves that client any more; it was shown in the rehearsal only. **ROLLBACK:** the rule as it was is in the comment block at the end of the file; `CREATE POLICY` with it puts everything back, on both sites at once.

**Verify:** the test child completes an assignment. The parent's report (`ParentAssignmentsPage.tsx`, `MyChildren.tsx`, `ParentDashboard.tsx`) shows the questions and the server score. Calling the RPC with `score: 100` in the payload stores the real score. A direct `PATCH` on `score` changes nothing.

### 3.5 M12 — an assignment can be attempted again, and by another student

Found on 2026-12-13 while running the checks in 3.0. **Applied on 2026-12-13** as `20261213065245_assignment_once_server_picked_questions.sql`, together with the first half of M13. Release 3 does not close it, because nothing here goes through the student's write on the table.

`start_quiz_session` stores whatever `p_assignment_id` it is given, without looking at the assignment. `finalize_quiz_session`, which runs as its owner, then runs `UPDATE practice_assignments SET status = 'completed', score = …, completed_at = now() WHERE id = v_session.assignment_id`. The completion function checks that the session belongs to the caller. Nothing checks that the assignment does, or that it is still open.

Rehearsed on live, rolled back, as the second test child (`~/.cache/eclat-audit/`):

- **A second session on the child's own completed assignment was allowed.** One question, answered right. The assignment went from 67 to 100 and its completion time was replaced. `save_assignment_snapshot` then built the report from the new session: one question, score 100.
- **A session on the other child's completed assignment was allowed.** Its id was all that was needed. That assignment went from 90 to 100 with today's time, still assigned to the same child.

No crafted request is needed for the first. The quiz page starts a session whenever it is opened with an `assignmentId` and without `review=true` (`useQuizSession.ts:215`). The report shows the right answers, so a student can read them and take the assignment again.

No sign of use on 2026-12-13: of 23 completed assignments, 0 have a quiz by another student and 0 have a one-question quiz. One has two completed quizzes, a minute apart on 2026-10-09, which looks like a page opened twice.

**The fix.** Two small changes, both `CREATE OR REPLACE` so the privileges stay as they are (0.2). The file was built from the live definitions and rehearsed on its exact text, checked by fingerprint before it ran:

1. `start_quiz_session`: a session may name an assignment only if that assignment was given to the caller and is not completed. Otherwise it answers `This assignment is not open for you`.
2. `finalize_quiz_session`: an assignment is marked completed only if it was given to the session's student and is not completed.

With the change, in the same rehearsal, a second session on a completed assignment, a session on another child's completed assignment and a session on another child's open assignment were all refused. A first attempt on the child's own open assignment worked from start to finish, and so did a practice quiz without an assignment. A session inserted behind the check, on a completed assignment, counted as a quiz and left the assignment as it was.

**Verified on live after applying, with the test accounts** (`~/.cache/eclat-audit/s2-assignment-check.mjs`). The parent assigned 3 questions. The child's client sent 1 question of its own and a subject that does not exist, and got the assignment's 3 questions, on its subject and its topics. The assignment completed once, at 50. A second attempt and the other child were refused, and the score and the completion time were unchanged. The report was stored and the parent read it.

**What changes for users.** An assignment has one attempt. To let a child try again, the parent assigns a new one. The client sends a completed assignment to its report, however it was opened, and offers no "Try Again" and no "Practice New Questions" on the result of an assignment (branch `fix/audit-s3-accounts-and-admin`, the same pull request as S3). Before that, a completed assignment opened without `review=true` started a second attempt.

**14 of the 23 completed assignments on live have no report.** They were completed before reports were kept, and opening one of them used to start a second attempt. Now the page says the assignment has no report to review and returns to the assignments, and the card on the dashboard shows no button for them.

**Decided by the owner on 2026-12-13** (§10, item 9): apply. It did not depend on the client, so it went before release 3.

**Related, and a design decision: M13.** The same rehearsal shows that the student's client decides what an assignment contains. `start_quiz_session` takes any question ids of the student's class year, in any number: an open assignment that asked for 5 questions on Algebra was completed with a one-question session. The time limit is kept by the client alone (`useQuizSession.ts:212`). **The first half is applied in the same file:** the database picks the questions when an assignment starts, `num_questions` of them from the assignment's subject and topics for the student's class year, and the ids the client sends are not used. **The time limit is still the client's alone.** Options in §10, item 10.

---

## 4. Phase S3 — Invitations, admin permissions, certificates

**Findings:** M6, M9, M8, N6, N13. **Branch:** `fix/audit-s3-accounts-and-admin`. **Deploy order:** migration → Edge Functions (`complete-quiz-session` only, for certificates, and only under option B in 4.0) → client.

### 4.0 As built on 2026-12-13

**Status.** Applied. `20261213072137_admin_invitations_permissions_certificates.sql` is on live and recorded in the history. Its client half is on branch `fix/audit-s3-accounts-and-admin`, with the client half of 3.5. No Edge Function was deployed: certificates went with option A. Option B, the Tier 8 rule alone, was built and deployed on 2026-12-19 in S6 (7.11).

**One file, five parts, each with its own piece of the ROLLBACK block:** 1a the token generator (N15), 1b the invitation lookup (M6), 2 `finalize_admin_creation` (M9), 3 `has_permission` and 23 rules (M8), 4 certificates (N6), 5 the audit entry (N13). Functions and rules were taken from the live definitions and changed by exact text replacement. It was built after the check below, and the check is kept because it says why the file differs from the steps.

What was checked:

- **Invitations.** 6 on the table, all accepted, the newest from 2026-09-01, none pending. `get_invitation_details(text)` can be run by `postgres`, `authenticated` and `service_role` only. So 4.1 stands.
- **`finalize_admin_creation(uuid, uuid)`.** `SECURITY DEFINER`, runnable by `authenticated`. It has no caller in the repo, and the deployed `create-admin-user` (version 30) writes the role and the admin row itself. Given the id of a pending invitation, it makes any user an admin, super if the invitation says so. So 4.2 stands. The revoke cannot break an Edge Function: one that uses the service key keeps the right to call it.
- **The permission flags.** The rules on the ten tables are the ones 4.3 lists, under the same names as in the migration files. No other rule lets anyone but admins write there, so schools and teachers are not affected. Of the five admins, four are super and the fifth has every flag on, so the change costs none of them anything. The admin area already hides each page behind the same flag (`src/components/AdminLayout.tsx:50-110`), and only super admins get the settings form (`src/pages/AdminSettingsPage.tsx:569`). No function called `has_permission` exists.
- **Certificates.** 0 rows. Nothing issues one: `issueCertificate` and `checkAndAwardMilestoneCertificates` in `src/services/gamification/certificateService.ts` have no caller, and `complete-quiz-session` has no certificate logic. One student is in league tier 8 today.

What to change in the steps:

1. **4.1 returns `json`, not `jsonb`.** That is the type on live, and `CREATE OR REPLACE` cannot change it. The body uses `json_build_object`.
2. **4.1 should return `invited_by` too.** The deployed `create-admin-user` reads `invitation.invited_by` twice: as the `created_by` of the new admin, and as the admin of the audit entry. Neither the live body nor the sketch returns it. The audit column takes a null, so the flow works without it, but the new admin has no `created_by` and the entry no admin.
3. **4.4 has no engine to move.** Step 2 assumes the completion function awards certificates. It does not. Doing step 2 would launch the feature, not move it: the student in tier 8 would get a certificate on their next quiz. This is the owner's decision (§10, item 12). Option A closes the hole with the migration and the client and deploys no Edge Function. Option B also awards the three certificates from the completion function, and needs its deploy.
4. **4.4: longer verification codes.** The client makes `ECLAT-CERT-2026-` plus 4 characters out of 31, about 900,000 a year. `verify_certificate` is open to anonymous callers, so anyone could go through them and collect the names of certificate holders. The table is empty, so the format can change now: 8 characters. The examples on the verification page change with it (`src/pages/CertificateVerificationPage.tsx:92` and `:108`).
5. **4.4: what the public lookup returns.** The page shows the code, the student's name, the school, the academic year, the title, the description and the date (`src/pages/CertificateVerificationPage.tsx:138-168`). The function returns those as plain fields, and nothing else: no `student_id`, no `metadata`.

**New, low: N13, `log_admin_action`.** Any admin can write an audit entry under another admin's id, with any action text. The wrapper checks that the caller is an admin, not which one. Fix it in the same migration: unless the caller is the service role, the entry's admin is the caller's own admin row.

**Three more things found while building.**

6. **The token generator fails on live (N15).** `AddAdminDialog.tsx:163` calls `generate_invitation_token` for its third step, and on live that answers `function gen_random_bytes(integer) does not exist`. `20261129120000_function_hardening.sql` pinned the function's search path to `public`, and `gen_random_bytes` lives in `extensions`. The file qualifies that one call. Every other function with a pinned search path was searched for the same mistake; there is none.
7. **The flags rule has one condition.** "Admins can view and manage flags" is `FOR ALL` with `USING` only on live. The file keeps that.
8. **The rules keep who they apply to.** The competitions rules and the question-table rules name no role on live, so the new ones name none.

**Verify.** No admin has a flag turned off, so the flags were checked with role probes in a block that rolls back (1.5): a flag was turned off inside the block, each write was tried, and the block rolled back.

**Verified.**

- **Rehearsal on live, rolled back, on the file's exact text:** 81 checks, all passed. Before the migration each defect was shown: the generator fails, a visitor cannot run the lookup, the lookup says why a link is bad, `finalize_admin_creation` is open to every signed-in user, a role label alone reads all 27 flags, a visitor lists certificates, a student inserts one, an admin writes an audit entry under another admin. After it: the generator runs; a visitor with a valid link gets exactly the seven fields, and an expired, an accepted, an unknown and a short link get one answer; `finalize_admin_creation` is closed to signed-in users and open to the service role; `has_permission` is true for a super admin and for an admin whose row holds the flag, and false for a missing key, null, the word `"true"`, an unknown key, a signed-in user without an admin row, a role label, and a visitor; each of the nine tables passes with its flag and not without; settings pass for a super admin and not for another admin; insert, update and delete hold that one condition, the rules for reading are the same as before, and so is their number; a student still can flag a question; a certificate is read by its student, their parent and admins, and by nobody else; a student cannot insert, change or delete one, nor another student; the public lookup answers with exactly the eight shown fields, typed in small letters with spaces and without the word ECLAT, and gives one answer to a wrong code, the old format and nothing; `issue_certificate` is for the service role only, makes a code of the new shape, and issues a title once; a second row with the same title is refused by an index; an admin's audit entry carries their own row, a non-admin is refused, and the service role still names the admin.
- **Against the catalog after applying:** the fingerprints of the six functions equal the file's; 23 rules stand under their old names (18 through `canManageQuestions`, 3 through `canManageCompetitions`, 1 through `canManageFlags`, the settings rule for a super admin only); no rule goes through the role label; the certificates table is closed to visitors and read-only for signed-in users; the number of rules on every table is what it was.
- **Through the public API** (`~/.cache/eclat-audit/s3-api-check.mjs`), 22 checks, as a visitor, a student and the test parent.
- **The five client gates:** type check, 209 tests, build, lint with no error, text check.

**The first attempt to apply timed out and did not reach the database.** Nothing had changed: no history row, no new function, no lock held, nothing in the log. The second attempt went through at once.

**Not verified.**

- **An invitation from the dialog to the first sign-in.** It needs a super admin and a mailbox (§10, item 13).
- **The admin pages in a browser.** No admin has a flag off, so the flags were tried inside the rehearsal only.
- **The verification page with a real certificate.** None exists.

**Deploy order.** Option A: migration, then the client. The old client keeps working against the new rules, because there is no certificate to show. Option B: migration, then `complete-quiz-session`, then the client.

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

**As checked (4.0):** the function returns `json` on live, so the sketch above must say `RETURNS json` and use `json_build_object`. It must also return `invited_by`, which `create-admin-user` reads.

**As built (4.0):** the file does both, and repairs `generate_invitation_token` first (N15). Without that, the dialog never reaches this lookup.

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
- `canManageUsers` is left alone in this step (section 10, item 8). It has been enforced in the database since 7.10, on 2026-12-20.

**As built (4.0):** `has_permission` is true only for a super admin, or for an active admin whose row holds the flag as the boolean `true`. The rules of `subjects` were not touched: they hold the same test written out in full.

**Verify:** with an admin whose `canManageCompetitions` is false, insert into `competitions` fails with `42501`; with it true, it succeeds. Undo the test row.

### 4.4 N6 — certificates

Today a student's browser inserts the certificate (`src/services/gamification/certificateService.ts:76-79`), and the read policy is `USING (true)` for everyone, anonymous included (`20260926160000_phase3_ecosystem_and_parent_digests.sql:96`). The table is empty, so there is no data to migrate.

1. **Migration.** Drop "Students can insert own certificates" and "Public / authenticated users can view certificates". Add `SELECT` for the student, their parents and admins, copying the shape of the `student_badges` policies. Add two functions:
   - `issue_certificate(p_student_id uuid, p_certificate_type text, p_title text, p_description text, p_metadata jsonb) RETURNS uuid`, `SECURITY DEFINER`, `service_role` only. It generates the verification code and refuses a duplicate title for the same student.
   - `verify_certificate(p_code text) RETURNS jsonb`, `SECURITY DEFINER`, executable by `anon`. It returns only what the certificate shows (title, student name, school, issue date), never the row.
2. **`complete-quiz-session/index.ts`.** It already runs the gamification engines. After `finalize_quiz_session` succeeds, issue the certificates the engine awarded through the new RPC with the service client.
3. **Client.** `issueCertificate` (`certificateService.ts:40-91`) calls the Edge Function; `verifyCertificateByCode` (`:97-122`) calls `verify_certificate`; `fetchStudentCertificates` (`:127-139`) is unchanged.

**Verify:** earning a certificate creates the row server-side; the public verification page works signed out; a direct insert into `student_certificates` fails with `42501`.

**As checked (4.0):** nothing issues certificates today, so step 2 would launch the feature. Whether to do it is §10, item 12. The verification code gets 8 characters, and the public lookup returns only what the page shows.

**As built (4.0), option A.** Step 1 is applied. The code is `ECLAT-XXXX-XXXX`: eight characters out of 31, found also by the eight alone, in any case, without spaces or dashes. The lookup answers `{valid: false}` to everything that is not a certificate. In the client, `verifyCertificateByCode` calls `verify_certificate`, and the code that issued certificates from the browser is gone (`generateVerificationCode`, `issueCertificate`, `checkAndAwardMilestoneCertificates`; they had no caller). Step 2 is not done. **On 2026-12-19 step 2 followed for the Tier 8 rule alone, on the server (S6, 7.11).**

---

## 5. Phase S4 — Exposure and bucket limits

**Findings:** H5, N5, M4, N4, N9, the second half of M13, part of N8. **Branch:** `fix/audit-s4-exposure`. **Deploy order:** migration → client PR (if a revoked RPC is still referenced).

**As built:** two migrations applied and recorded on 2026-12-13, `20261213081822_exposure_and_bucket_limits.sql` and `20261213084330_assignment_minutes_taken.sql` (5.8); the client change on the same branch; 5.7 built and tested offline on 2026-12-13 and deployed on 2026-12-19 as version 84; **5.3 applied and recorded on 2026-12-19** as `20261219173305_leaderboard_short_names.sql`; 5.6 is still the owner's to switch on.

### 5.0 As built on 2026-12-13

| Part | State |
| --- | --- |
| 5.1 H5 question images | Applied. Only an admin with `canManageQuestions`, or a super admin, can add, change or delete. Reading is as it was. |
| 5.2 N5 `avatars` | Applied. 2 MB; JPEG, PNG, WebP, GIF. |
| 5.3 M4 leaderboard | **Applied and recorded on 2026-12-19**, as `20261219173305_leaderboard_short_names.sql`: the name is shortened in the database, and a visitor gets no id and no photo link. The plan's first premise was wrong; see 5.3 and §10.1. |
| 5.4 League tables | Applied. A visitor is refused. |
| 5.5 N4 functions | Applied, fifteen functions. Three of the plan's list stay open, each for a reason (5.5). |
| 5.6 Leaked password protection | Not done. It is a switch in the dashboard; it was still off on 2026-12-19 at 17:45 UTC. |
| 5.7 N9 caller's address | **Deployed on 2026-12-19 as version 84**, at the owner's go-ahead. The files on live equal the commit's byte for byte. |
| 5.8 Minutes taken (M13) | Applied. The owner's decision of 2026-12-13. |

**What the plan had wrong.** Each was found while building, and the built file follows live.

- 5.3 says the leaderboard's only caller is signed in. It is not: the public home page shows it to visitors (`LeaderboardSection`, `src/pages/Index.tsx`), and so does `/leaderboard`. Revoking it would blank the home page until a client change is released. Found on 2026-12-19, while building 5.3: only the home page shortened the name, in the browser. `/leaderboard` and the student's and the school's pages printed the name as the function gave it (`src/components/CompetitionLeaderboards.tsx:215-216,243`), so full names were on a public page. And the home page showed a child's photo to a visitor wherever that child had one (`LeaderboardSection.tsx:256,299,344`): 15 of the 92 rows carried a photo link.
- 5.5 counts eleven trigger functions. There are twelve. `generate_invitation_token` must stay open to signed-in users: `AddAdminDialog` calls it, and S3 repaired it for that. `expire_stale_arena_challenges` is not on the plan's list and is closed: only a cron job calls it, as postgres.
- 5.4 says "replace with the same policy `TO authenticated`". Done, and the result for a visitor is a refusal (42501), not an empty list: the admin rules on both tables are open to every role and call `is_admin`, which a visitor may not run. That is how every other table a visitor may not read already answers.
- A `DELETE` rule on `storage.objects` cannot be run anywhere by hand: storage's own trigger refuses every direct delete. In the rehearsal the delete rule was checked by reading its expression from the catalog and evaluating it as each user.

**Verified**

- On live, in rehearsals that rolled back: 26 of 26 checks for the first file, 15 of 15 for the second, the second again after the first was applied.
- After applying, from the catalog: `storage.objects` keeps its 8 rules, three under their new names with the `has_permission('canManageQuestions')` expression; `avatars` is at 2,097,152 bytes and four types, `question-images` is as it was; the two league reading rules are `TO authenticated` and their admin rules are untouched; the fifteen functions are closed to `anon` and to `authenticated` and open to `service_role`; the 22 triggers that use the twelve functions are enabled. Both history rows hold their file byte for byte (md5 `1d6215ce…` and `79e751f3…`), and the live body of `finalize_quiz_session` has the fingerprint of the file's (`2aa645a4…`).
- Through the API with the owner's test accounts (`~/.cache/eclat-audit/s4-api-check.mjs`, all 15 checks): a visitor is refused both league tables and two closed functions (401, 42501) while `subjects` still answers (the control), and the leaderboard still answers; a signed-in child reads the league tables, cannot call a closed function (403), cannot add a question image ("new row violates row-level security policy"), can add a small image as an avatar, and is refused an avatar of 3 MB ("The object exceeded the maximum allowed size") and one that is not an image ("mime type text/plain is not supported"); the test file was removed again. The assignment the test child then completed for real shows 1 minute taken against 20.
- The regression of the earlier phases (`s2-assignment-check.mjs`, all 35 checks) passes after both migrations, and so does S3's own check (`s3-api-check.mjs`: the invitation lookup, the certificates, the permission helper and the token generator).
- Platform lints: 0028 lists 3 functions (`get_invitation_details`, `get_public_leaderboard`, `verify_certificate`; each is deliberate or parked), 0029 lists 43 (was 54).
- Drift check (§9): 155 rules, 147 in `public` and 8 on `storage.objects`; the count per table is as it was after S3.
- 5.7 offline (`~/.cache/eclat-audit/s4-function-harness/`): the new file passes 15 of 15; the file that was deployed then, version 83, fails the 4 that describe the finding.
- 5.7 on live, on 2026-12-19 after the deploy, with no mail sent: version 84, and the gateway's JWT check still off; the three files read back from the project equal the commit's byte for byte; the function answers 401 to no token and to a bad token, so the new module loads and the handler runs; CORS is as before. In the edge log of a request that carried a forged `x-forwarded-for`, the header arrived exactly as sent, and `x-real-ip` and `cf-connecting-ip` were both present and equal, for that request and for the four others.
- Client: type check, 228 tests in 34 files, build, lint (0 errors, 188 warnings, as before) and the text check pass. The first run on CI, on 2026-12-19, failed on one of the new tests: `QuizResultSummary.test.tsx` loaded the real Supabase client, which needs the project's address from `.env`, and CI has no `.env`. The test now replaces the client, as every other component test does, and all five gates pass without a `.env` file too. On the leaderboard branch of 2026-12-19 the same five pass, with 229 tests in 34 files.
- 5.3 on 2026-12-19, in a rehearsal on live that rolled back (18 of 18): before the file a visitor got 92 rows over the six boards, with all 21 students on them, the id on every row, a photo link on 15 rows and a full name of two or more words on 57. After it a visitor gets the same 92 rows in the same boards, with 57 shortened names and 35 names of one word, and no id and no photo link; a signed-in student gets the old rows apart from the name, id and photo link included; the parent and the service role as well; the function keeps its definition, its settings and who may call it; the name rule gives the intended answer on nine literal cases, run on the expression taken from the file. The body on live has the fingerprint of the file (`d65743d1…`) and the history row holds the file byte for byte (`81ad3a54…`).
- 5.3 through the public API (`~/.cache/eclat-audit/lb-api-check.mjs`, every check): the same as a visitor and as the signed-in test child, who gets the id of every row and finds their own six rows by it, as the client marks "(You)". Drift check (§9): no rule changed. Platform lints: 0028 at 3 and 0029 at 43, as before. Both public pages, `/` and `/leaderboard`, opened in a browser as a visitor on staging and on production: each renders with shortened names and no error, and the home page's leaderboard shows no photo.

**Not verified**

- No real admin uploaded a question image in a browser after the change. It was tried inside the rehearsal only.
- 5.7 with a real request on live: every request that carries a valid sign-in mails a code, so the limit per address was not exercised on live. It was exercised offline, on the file that is now deployed.
- The client is not released. Until both sites serve it, a child who picks an avatar over 2 MB or of another type gets the server's refusal rather than a message that says why, and nobody sees the time taken.
- 5.3: the pages were read by a script in a browser, as counts. Nobody has looked at them, and no signed-in user has opened them since the change.

### 5.1 H5 — question images

`20260628_add_question_images.sql:31-44` lets every signed-in user upload, update and delete in `question-images`. Only the admin dialogs upload (`src/components/admin/AddQuestionDialog.tsx:230-234`, `EditQuestionDialog.tsx:164-168`). Drop the three write policies and recreate them:

```sql
CREATE POLICY "Admins can upload question images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'question-images' AND (SELECT public.has_permission('canManageQuestions')));
-- same body for UPDATE (USING) and DELETE (USING)
```

Keep "Authenticated users can view question images". `-- ROLLBACK:` recreate from the lines above. Depends on `has_permission` from phase S3.

**As built:** as written. The three rules keep the expression they had and only add `has_permission`; the names are as above. The reading rule is untouched.

### 5.2 N5 — `avatars` bucket

```sql
UPDATE storage.buckets
SET file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','image/gif']::text[]
WHERE id = 'avatars';
```

The limit applies to new uploads only. `-- ROLLBACK: UPDATE storage.buckets SET file_size_limit = NULL, allowed_mime_types = NULL WHERE id = 'avatars';`

**As built:** as written. The two places that upload an avatar (`StudentProfileSettings.tsx`, `ParentSettingsPage.tsx`) checked 5 MB and "any image" and said so on screen; they now check the same limits as the bucket before sending (`src/utils/avatarUpload.ts`), and their file picker offers the four types only. The server's own refusals, for a client that is not yet updated, are "The object exceeded the maximum allowed size" and "mime type … is not supported".

### 5.3 M4 — leaderboard

The only caller is signed-in (`src/utils/leaderboard.ts:94`).

```sql
REVOKE EXECUTE ON FUNCTION public.get_public_leaderboard() FROM anon;
```

Update `src/utils/__tests__/leaderboard.test.ts:13` if it assumes anonymous access. What signed-in users see is §10.1.

**As built: not done on 2026-12-13, done on 2026-12-19.** The first sentence above is wrong. `LeaderboardSection` is rendered by the public home page (`src/pages/Index.tsx`) and `/leaderboard` serves visitors too, and both call `get_public_leaderboard` without a session. The test did not assume anonymous access and was left as it is.

**As built on 2026-12-19, at the owner's decision: `supabase/migrations/20261219173305_leaderboard_short_names.sql`, applied and recorded.** The leaderboard stays readable by visitors. The function was built from the live text by three exact replacements, each in the six boards:

1. `name` is the first word and the initial of the last word: "Chiamaka O.". A name of one word stays as it is, as the home page already showed it, and nothing gives "Learner". The same for every caller, signed in or not. So `/leaderboard` and the student's and the school's pages, which print the name as it comes, show the shortened name too.
2. `student_id` and `avatar_url` are filled only for a signed-in caller (`auth.uid() is not null`). A visitor gets null in both, with the keys still there, so no id and no photo link. Where the home page showed a child's photo to a visitor it now shows the initials, which is what it shows for a child without a photo.

Nothing else changes: the same boards, the same rows in the same order, the same points, schools and levels. `school_id` is sent to a visitor as before. **The client needed no change:** it already reads a missing id and a missing photo, and it shows the name it is given. Only the fixture of `src/utils/__tests__/leaderboard.test.ts` was changed to the names the function now sends, with one more test for a visitor's answer.

**Not changed, for the owner (§10.1):** a signed-in user still receives the id and the photo link of every student on the boards, and anybody can sign up.

**ROLLBACK:** the previous definition is in the comment block at the end of the file; `CREATE OR REPLACE` with it puts everything back, on both sites at once.

### 5.4 Anonymous reads of league tables

`league_cohorts` and `league_cohort_members` are readable by anyone. Replace both "Public/authenticated can view …" policies with the same policy `TO authenticated`.

**As built:** done as written (22 and 25 rows were readable before). The client never reads these tables directly: it goes through `get_student_league_cohort`, which is closed to visitors already. A visitor who asks for them now gets a refusal, not an empty list (5.0).

### 5.5 N4 — functions callable through the API

Revoke `EXECUTE` from `anon` and `authenticated` on:

- every trigger function: `handle_*`, `set_*`, `enforce_*`, `validate_*` (11 functions);
- `lookup_school_by_code`, `expire_old_invitations`, `generate_invitation_token`.

**For each one, grep first:** `grep -rn '<name>' src supabase/functions --include=*.ts --include=*.tsx | grep -v types.ts`. A trigger function needs no grant for its trigger to fire. Keep the grant where the client calls it: `count_duplicate_question_clusters`, `get_admin_subjects_with_counts` and `get_user_unique_id` may be used by the admin dedupe screens.

**As built:** fifteen functions are closed: the twelve trigger functions, `lookup_school_by_code`, `expire_old_invitations` and `expire_stale_arena_challenges`. `generate_invitation_token` stays open to signed-in users, because `AddAdminDialog` calls it. `count_duplicate_question_clusters` and `get_admin_subjects_with_counts` are called by the client and were not touched; `get_user_unique_id` was not on the list. That a trigger still fires for a caller who may no longer run its function was checked in the rehearsal three ways: a student's attempt to unlink from their parent is still refused, `handle_updated_at` still refreshes a student's own profile, and a parent's new assignment still passes `enforce_practice_assignment_rules`. After the revokes the API was told to reload its function list (`NOTIFY pgrst, 'reload schema'`).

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

**Verify:** in the edge logs for a request that sent a forged `x-forwarded-for`, `request.headers.x_real_ip` equals `request.headers.cf_connecting_ip`. The two were equal for every request seen during the test. Checked again on 2026-12-19, after the deploy: equal for all five requests, and the forged header arrived as sent.

**As built on 2026-12-13:** step 1 is done, as written: the six lines are replaced by `clientIp((name) => req.headers.get(name))`, imported from `../_shared/passwordReset.ts`. The file type-checks under Deno. Offline, against stand-ins for Auth, the database API and the mail sender, the new file passes 15 of 15 checks and the file that is deployed (version 83) fails the 4 that are the finding: it looks the forged address up and logs it, it believes a forged header when that is the only one, and twelve users on one address are all served where the new file serves ten and refuses two. The per-user cooldown, the fallback sender and the address check are unchanged. **Step 2 was done on 2026-12-19**, at the owner's go-ahead: `npx supabase functions deploy send-verification-email --no-verify-jwt --use-api --yes`, run from the repository. The function is version 84. To undo it, deploy the previous file again (`git show f3a5c5f:supabase/functions/send-verification-email/index.ts`), or restore version 83 in the dashboard. A copy of version 83 as it was on live is kept in `~/.cache/eclat-audit/out/edge-fn-send-verification-email-v83/`. The command line tool can also read a deployed function back, `npx supabase functions download <name> --use-api --workdir <a scratch folder>`, which is how the files on live were compared with the repository.

### 5.8 Minutes taken on an assignment (M13)

The owner decided on 2026-12-13: option B of §10, item 10, record the time taken and refuse nothing. `20261213084330_assignment_minutes_taken.sql`:

```sql
ALTER TABLE public.practice_assignments
  ADD COLUMN minutes_taken integer,
  ADD CONSTRAINT practice_assignments_minutes_taken_check
    CHECK (minutes_taken IS NULL OR minutes_taken >= 1);
```

and in `finalize_quiz_session`, step 5, the update that completes an assignment also sets:

```sql
minutes_taken = GREATEST(1, CEIL(EXTRACT(EPOCH FROM (now() - v_session.started_at)) / 60)::int)
```

The number is whole minutes from the start of the attempt (`quiz_sessions.started_at`, the database's own clock) to the moment the work was handed in, rounded up and never fewer than one. It is wall-clock time: a child who starts, closes the app and hands in the next day has that day counted. It is empty for an assignment that is not completed, that was completed before this file, or that was marked completed without a quiz session (N16). The function keeps its arguments, its answer and who may call it, so no Edge Function changes with it. The function was built from the live body by one exact replacement; the ROLLBACK block holds the previous definition and the two undo statements.

**Client (same branch):** the result of an assignment shows "Took 18 min of 20 min allowed", or, in amber, "Took 26 min, 6 min over the 20 allowed" (`QuizResultSummary`, `src/utils/timeTaken.ts`); the parent's assignment details show the same sentence as "Time Taken" (`ParentAssignmentsPage`). Hours and days are used for very long attempts.

**Verified:** in the rehearsal (15 of 15): 25 min 10 s against 20 allowed gives 26; 40 seconds gives 1; 19 min 59 s gives 20, within the limit; 20 min 1 s gives 21; a practice session changes no assignment; a second hand-in is refused as before and leaves the time; a zero does not go in. On live, the assignment the test child completed for real through the Edge Function shows 1 minute.

**N16 is closed since release 3 of M2** (3.4, `20261219174500`, 2026-12-19): a student can no longer write to `practice_assignments` at all, so not the status without a session either. A change to `enforce_practice_assignment_rules` would have left the score, the time and the report writable (§10.14).

---

## 6. Phase S5 — Repair the drift

**Finding:** N7. **Branch:** `fix/audit-s5-reconcile-migrations`. **After:** S2 and S3. One migration, `<ts>_reconcile_live_schema.sql`.

**As built on 2026-12-19: 6.5.** It says where the file differs from 6.1 to 6.3, and why.

### 6.1 Finish `20260526090000`

These were never deployed: four triggers (`:215-216`, `:361-362`, `:417-418`, `:460-461`) and the functions `notify_practice_assignment_created` and `notify_practice_assignment_completed`. One visible result: **students are not told when a parent, teacher or school assigns them practice.** The client removed its own notification on the assumption that the trigger exists (`src/components/AssignPracticeDialog.tsx:206-207`).

1. Copy the two functions and four triggers into the new migration.
2. Rehearse. The functions were written in May; confirm they compile against today's schema (`questions_snapshot`, `created_by_teacher_id`) and that the notification rate-limit trigger accepts them.
3. Create the parent assignment policies under the names the files use ("Parents can view their children's assignments", "Parents can update their children's assignments", "Parents can create assignments for their children") and drop the four live-only names: "Parents can create assignments", "Parents can view assignments they created", "Students can view assignments assigned to them", "Students can update assignments assigned to them". Recreate the student read policy as "Students can view own assignments".
4. **N10, `quiz_results`. Done on 2026-12-13** in `20261213070538_parent_and_school_read_quiz_results.sql`, with the school's rule too (N14), which had the same wrong comparison. What was wrong: the rule "Parents can view their children's quiz results" has the same name on live and in the files, but live still has the expression of `20251107085341_….sql:51`, which compares `students.parent_id` with `auth.uid()`. No parent's row id equals their user id (0 of 16 on 2026-12-13), so no parent can read a child's quiz result. The expression in `20260526090000_parent_student_accounts_assignments.sql:163-170`, through `parents.user_id`, is right and was never applied. Drop the policy and recreate it with that expression. It can go earlier, on its own: it only gives parents a read they are meant to have (§10, item 11).
5. **N11, `student_streaks`:** there is no read rule for parents. `ParentReportsPage.tsx:147` reads the table, gets nothing, and falls back to the profile's `streak_count`. If parents should read it, add "Parents can view their children's streaks" with the expression of the rule on `student_topic_mastery`.
6. **Compare expressions, not only names.** The rule in step 4 has the same name on live and in the files, which is why the first comparison (§9) missed it. Before writing this migration, compare the expression of every policy that exists under the same name in both.

### 6.2 Make a fresh build match live

`DROP POLICY IF EXISTS` for policies that exist only in the files:

| Table | Policy |
| --- | --- |
| `schools` | "Parents can view their children's schools", "Schools can view own record (existing)", "Students can view own school" |
| `subscriptions` | "Parents can view subscriptions for their children", "Students can view own subscriptions" |
| `admin_invitations` | "Users can view their own invitations" |
| `school_classes` | "Schools can create their classes" |

### 6.3 Codify what exists only live

- `admin_invitations` — "Super admins can delete invitations": create with explicit `TO authenticated`. (As built: to every role, as it is on live. 6.5.)
- `get_invitation_details`: done in S3.
- `create_arena_challenge`: redeploy the file's latest version (`20261012090100_quick_duel_and_matchmaking.sql:30`). The deployed one differs only in notification wording. **Not done as written, on 2026-12-19: that sentence is wrong.** The two differ in four more things, and the file's version is not the safer one. The live body is written down instead (6.5).

### 6.4 Correct the record

- `docs/RLS_POLICY_AUDIT.md:362` and `:401` list the two live-only insert policies with no flag. Mark them, and add a note: a "last touched migration" that is a `DROP` means the policy must not exist.
- §10.5 decides how the history table is repaired. Done on 2026-12-19, before the file (6.5).

### 6.5 As built, 2026-12-19

The owner took the six decisions on 2026-12-19 ("go with the recommendations"). One file, `20261219195800_reconcile_live_schema.sql`, applied the same day at 19:52 UTC after a rehearsal that rolled back. Nothing in the client changed, so neither site needs a release for it.

**The decisions, and what was built.**

| Decision | Built |
| --- | --- |
| The migration history | Repaired first and outside the file. 16 rows were added to `supabase_migrations.schema_migrations`, version and name only: the text of a file that was applied by hand is the file. 14 files had no row. Two more, `20261012100000` and `20261017190000`, were recorded under other version strings (`20261012175744`, `20261017172745`) and are now recorded under their own as well, so that the folder and the table agree. Before each row was written, what its file creates by name was checked against live: all of it is there, or a later file drops it. |
| "Parents can update their children's assignments" | Not created. It would let a parent write any column of an assignment, the score included, and no screen offers it. Dropped from the end of the chain. |
| The notification triggers | Only `on_practice_assignment_created` is deployed: a student is told when practice is assigned to them, by a parent, a teacher or a school. `on_practice_assignment_completed` is not: `complete-quiz-session` already writes that notification (`supabase/functions/complete-quiz-session/index.ts:404-432`), so the trigger would have doubled it. The trigger and its function are dropped from the end of the chain. |
| The two `updated_at` triggers | Neither. Dropped from the end of the chain, with the column `practice_assignments.updated_at` that one of them needs. |
| The column drift | The files follow live: the five columns and the type of `subscriptions.amount` are dropped or changed at the end of the chain by statements that are no-ops on live. |
| N11 | "Parents can view their children's streaks" is on `student_streaks`, with the expression of the rule on `student_topic_mastery`. The report page already reads the table (`src/pages/parent/ParentReportsPage.tsx:147`); it used to get nothing. |

Also in the file: the three rules on `practice_assignments` under the names the files use, with the files' text; the seven rules of 6.2 dropped from the end of the chain; `admin_invitations.permissions`, the foreign key `students.user_id → profiles.id` and the body of `create_arena_challenge` written down.

**Where the file differs from 6.1 to 6.3.**

- **The notification is not the May text.** Two changes. Its type is `parent_assignment`, the type the client already opens the assignments page for (`src/components/NotificationItem.tsx:113`); with the May type, `practice_assignment`, a tap would only mark it read. And the insert is wrapped so that a notification that fails never stops the assignment: the rate limit on notifications raises after fifty of one type for one user in an hour. The function keeps `SECURITY DEFINER` and pins `search_path`, because teachers and schools assign too and their insert rule on `notifications` covers only a user's own row and their links. `EXECUTE` on it is revoked from `PUBLIC`, `anon` and `authenticated`, as for the other trigger functions. One result of the type: a task set by a teacher or a school is stored under a type whose name says "parent". Nothing in the client tells them apart.
- **`create_arena_challenge` is written down as it is on live, not redeployed from the files.** The version in the files (`20261012090100`) would also: give every duel at least thirty seconds; change the default name to "Head-to-Head Duel"; take the challenger's name from `p_challenger_id`, an argument the caller sends, where live uses the signed-in user; and drop the guard that skips the notification when the opponent has no sign-in. The live body is in the file as it is (md5 of the body `1d271ada29c4b9d541fc529da415fcc0`), so the chain ends as live is. The minimum of thirty seconds is the owner's decision (§10.17).
- **"Super admins can delete invitations" is written as on live**, to every role like its three sibling rules, and not with `TO authenticated` as 6.3 says. It makes no difference: a visitor holds no `DELETE` on the table, and the expression needs `auth.uid()`.
- 6.1, step 3, still drops "Students can update assignments assigned to them". Release 3 did that on 2026-12-19.
- 6.2 and the rest of "only in the files" are done with `DROP … IF EXISTS` at the end of the chain. No old file was edited.

**What the day's inventory found, beyond the plan.**

- **Indexes had never been compared.** Nine of `20260526090000` are not on live: seven plain ones, on `profiles`, `students`, `practice_assignments` and `subscriptions`, and two unique ones. They are dropped from the end of the chain, as live has them. The two unique ones are a decision for the owner (§10.16).
- Every rule that exists under the same name on both sides was weighed by the database, both texts against every user and every row: 2,238,190 pairs, none where the two disagree. There is no second N10.
- Three functions that the first comparison showed as "not pinned" are pinned inside a `DO` block (`20261129120000`). The index cannot read it. False positive.

**Verified.**

- Rehearsal (`~/.cache/eclat-audit/rehearsal-s5.tpl.sql`), rolled back, 37 of 37 checks three times. The catalog before and after differs in nine lines and no other: three rule lines gone, six added. The three renamed rules weigh the same on every user and every row (1,696 pairs). The parent's assignment writes the student exactly one notification, with the type, the title, the text and the link the client expects. Over the rate limit the assignment is still created and writes none. The parent reads their children's streak rows, of the whole table, and nobody else's. Every statement that only a fresh build needs left live as it was; the foreign key is the same object.
- After the file, the folder was compared with live again: no rule on one side only, bar two on tables that the files drop; no function body that differs; the same 22 triggers; rule counts per table equal.
- Through the public API (`s5-api-check.mjs`, 24 of 24): the parent creates an assignment (HTTP 201) and it is refused under a parent id that is not theirs; the parent reads the streak rows of their three children and of nobody else, and cannot write one; the child's bell lists "New Practice Task", unread, once, as the newest, a tap marks it read and the assignments page lists the assignment; the parent and the other child see neither; the trigger function is not in the API (404 for a visitor and for a child); the duel function answers as before.
- The checks of the earlier phases pass: `s2-assignment-check.mjs`, `s4-api-check.mjs`, `r3-api-check.mjs` for both children, `s3-api-check.mjs`, `n10-parent-check.mjs`, `lb-api-check.mjs`.
- Platform lints 0026 to 0029 as before: 40, 42, 3 and 43. Drift check in §9.
- Side effects on the test accounts: child 2 has one more pending assignment and one read notification; child 1 has one more completed assignment (the S2 check); the parent has two more assignments given.

**Not verified.** A fresh build from the folder was not run: there is no local Supabase stack on this machine. That the chain now ends as live is was read from the files, by script and by hand. The first real proof is the next preview branch or the next fresh environment.

**Corrected on 2026-12-19, while building S6 (7.9).** Two things on `subscriptions` were missed here. The column `metadata` is written by the Edge Function `manage-student-account`, so "nothing uses those columns" was true of the client only; and live held a check that no file writes, `subscriptions_plan_check`, which the comparison listed and which was dismissed as a tool artefact. Both are written down by `20261219221000`. What this section says about rules, function bodies and triggers stands.

---

## 7. Phase S6 — Hygiene

**Findings:** M10, N8, the low items of the audit. **Branch:** `refactor/audit-s6-hygiene`, or one PR per item. Behaviour-neutral apart from 7.1.

**Scope on 2026-12-19.** The owner added seven items to this phase: the two unique indexes and the duel minimum (7.7), and five decisions that were parked in section 10: school accounts (7.8), premium (7.9), `canManageUsers` (7.10), awarding certificates (7.11) and one invitation run end to end (7.12). Each of 7.8 to 7.12 states what is true today, the options, a recommendation and what is needed from the owner. The options are not chosen yet.

### 7.1 M10 — replace `exceljs`

`package.json:58` pins `exceljs ^4.4.0`. It replaced `xlsx` in phase 6, but `npm audit` now reports 8 advisories (2 high) through it, and it builds a 966 kB chunk (`SchoolBulkStudentDialog`).

Consumers: `src/components/school/SchoolBulkStudentDialog.tsx` (template download and upload parsing) and `src/components/school/__tests__/bulkStudentIngestion.test.ts` (round-trips fixtures).

1. Evaluate the smallest candidates first: `read-excel-file` with `write-excel-file`. They were **not** evaluated for this plan — check their audit output and browser build size before choosing.
2. Swap only the parsing and template layer. Keep the validation and its error messages exactly; the test asserts them.
3. The CSV path (`papaparse`) is untouched.

**Acceptance:** `npm audit --omit=dev` reports 0 critical and 0 high; the bulk dialog chunk is under 300 kB; `bulkStudentIngestion.test.ts` passes unchanged; a real `.xlsx` and `.csv` upload succeed on staging.

**As built (2026-12-19) and committed.**

1. **Chosen: `read-excel-file` 9.3.30 and `write-excel-file` 4.1.21**, both under the MIT licence, 45 packages between them. `npm audit --omit=dev` now reports **0 advisories of any kind**; on the committed lockfile it reported 8, 2 of them high, through `exceljs` and `unzipper`. The lockfile changed by the swap only: 168 entries went, 28 came, and 11 moved to the version the new libraries need.
2. **The layer, `src/components/school/bulkRosterExcel.ts`, keeps its three names.** The reader gives plain values, so `excelCellToString` is four lines: nothing, a date, `String`. The writer puts the headers in the first row and one record in each row after it, with the same column widths. Two messages are new and plain, because the dialog shows whatever this layer throws and the reader's own errors are not for a school: "This file is not an Excel (.xlsx) workbook. Save it as .xlsx or .csv, then try again." and "The Excel workbook could not be read. Save it as .xlsx or .csv, then try again." A corrupt file used to show `exceljs`'s "Can't find end of central directory : is this a zip file ?".
3. **Three differences from `exceljs`, known and kept.** A cell of spaces only reads as empty; it read as spaces, and the validation trims either way. A workbook with no worksheet makes this reader fail inside itself, so it gets the second message and not "The Excel workbook contains no worksheets."; that branch stays in the code, but this reader does not reach it. A formula without a saved result and a formula in error read as empty, as before.
4. **Tests: `bulkStudentIngestion.test.ts`, 12 cases, was 8.** The validation cases are unchanged, byte for byte. **One case is not unchanged, against the acceptance above:** it fed `exceljs`'s cell objects to `excelCellToString`, which no longer takes them; it now feeds what this reader gives. Four cases were added. Two of them read real files kept in `__tests__/fixtures/` (made-up students; the `README.md` there says how they were made): the template as `exceljs` wrote it, with a row of every kind of cell after the sample rows, and the same table saved by LibreOffice Calc. The last gives the reader bytes that are not a workbook.
5. **Build:** the `SchoolBulkStudentDialog` chunk is 154 kB, 43 kB gzipped, from 966 kB.
6. **In a real browser, before the merge.** The in-app browser on a local server of this branch, signed in as the school test account; the step that creates accounts was not taken. The template built in the browser by the new writer is a valid workbook: `exceljs` opens it to one sheet with the right name and widths. Given back to the dialog, it parses to 4 rows, all ready. The `exceljs` file parses to 7: 6 ready, the date row refused for a short password, the empty row skipped. The LibreOffice file parses to 6, all ready. The same rows pasted as CSV parse to 6. CSV bytes named `.xlsx` give the plain sentence, and the dialog stays on the upload step. The account was signed out afterwards.

**Done on 2026-12-20: the last clause of the acceptance, on staging, after the merge.** `www.eclatapp.xyz` served `SchoolBulkStudentDialog-C7RrU3u7.js`, 153,616 bytes, with the new reader's sentence in it and no `exceljs`. In the in-app browser, signed in as the school test account. The browser tool cannot use a file picker, so each file was handed to the dialog's file input as a `File`; the dialog did the rest.

- **The `.xlsx`**, 5,765 bytes, saved by LibreOffice Calc, one made-up row: the preview showed 1 row, ready; the import ended with "Import Complete!", 1 created and 0 failed.
- **The `.csv`**, 109 bytes, one made-up row, with the dialog's default class set to one of the school's: the preview showed 1 row, ready, with that class; the import created it, 0 failed.
- **After it.** The school's list went from 3 students to 5. The workbook that the result step offers for download (2,977 bytes, one sheet, "Student Credentials") was caught before the download and read back with the repository's reader: the row, with "Success". The student of the Excel row signed in once and reached the dashboard under "Year 9". Both accounts were signed out through the app's own button, and the dashboard sends to the sign-in page afterwards.
- **On live** (`q/upload-state.sql`): two accounts, each with a profile, a role row, a student row in the demo school and a gamification profile, and nothing else.

**Left on live: two made-up students under the demo school**, `tst-upload-xlsx` and `tst-upload-csv`. A school cannot delete a student through the app, because `delete-student-account` is for parents only. Removing them is one statement on `auth.users`, by their two addresses; the profile, the role row, the student row and the gamification profile follow by cascade (`q/upload-fk-rules.sql`). **The owner decided on 2026-12-20 to keep them, for now.** If they are to go later, it is one statement on `auth.users`, by their two addresses; the profile, the role row, the student row and the gamification profile follow by cascade (`q/upload-fk-rules.sql`), and it would be rehearsed first.

### 7.2 Images

| File | Size |
| --- | --- |
| `public/og-image.png` | 1.5 MB |
| `src/assets/pic7.png` | 2.2 MB |
| `src/assets/pic6.png` | 1.3 MB |
| `src/assets/logo-light-0.png` | 1.5 MB |
| `src/assets/pic5.png` | 2.1 MB |

Resize each to the largest size it is displayed at and export WebP. `public/og-image.png` is fetched by link previews: keep it under 300 kB, at the same URL and dimensions.

**As built (2026-12-20) and committed.**

1. **Five photographs are WebP now, at quality 80: the three above and `pic8.png` and `pic9.png`,** which sit in the same feature cards and were 316 kB and 942 kB. Together they went from 7,077 kB to 388 kB. Against the originals the mean difference is about 1 level in 255. The imports in `Hero.tsx` and `Features.tsx` name the `.webp` files; the five PNGs are removed.
2. **None was made smaller in pixels.** The largest each is shown is on a tablet, where its column spans most of the page's 1,280-pixel container: about 700 to 950 CSS pixels, 1,400 to 1,900 at a two-fold density. The sources are 1,280 to 1,536 wide.
3. **`src/assets/logo-light-0.png` is removed.** It was `public/og-image.png` byte for byte, and nothing imported it.
4. **`public/og-image.png` is 250 kB, at the same URL and 1,344 by 768.** It stays a PNG, because link-preview crawlers do not all read WebP. Its alpha channel was opaque everywhere, and the picture holds 16,511 colours: a soft shading over the background. It is saved now as a PNG with a palette of 32 colours and no dithering (Pillow: `quantize(colors=32, method=MEDIANCUT, dither=NONE)`, then `optimize=True`); 256 colours still gave 662 kB. 1.8 per cent of its channel values moved by more than 8 levels, on the logo's edges. Seen beside the original, it is the same picture. The file as it was is in git, and a copy is in `~/.cache/eclat-audit/out/og-image-original.png`.
5. **Looked at.** The built site, served locally: all five WebP files decode at their full size, and the preview image is served as `image/png`, 256,388 bytes.

**Found here, parked in section 10 (items 20 and 21):** the preview image has a transparency checkerboard drawn into its pixels, and the two meta tags that name it use a relative address.

### 7.3 Dead code

- SQL functions with no caller in `src` or `supabase/functions` — the grep in 5.5 gives the list. Drop them in one migration, with each definition pasted into `-- ROLLBACK:`. **Done on 2027-01-01:** `20270101110000_drop_eight_unused_functions.sql` drops the eight; its rollback block holds each definition as it was on live, with its privileges (the project's default privileges give every new function to `anon`, so the rollback takes that off again). Read before the file, on live: no function body, view, rule, trigger, default, constraint, scheduled job or dependent object named one of the eight, and no deployed Edge Function called one. The eight are `calculate_level_from_ep`, `create_admin_from_invitation`, `expire_old_invitations`, `finalize_admin_creation`, `get_user_unique_id`, `ignore_duplicate_question_pair`, `lookup_school_by_code` and `unlink_student_from_school`. The types were regenerated.
- 16 unused shadcn components under `src/components/ui`. Confirm each with `grep -rn "components/ui/<Name>" src` before deleting it.
- The route table in `README.md` is stale.

**As built (2026-12-20) and committed.**

- **Thirteen unused components under `src/components/ui` are removed, not sixteen:** `aspect-ratio`, `breadcrumb`, `carousel`, `collapsible`, `command`, `context-menu`, `drawer`, `hover-card`, `input-otp`, `menubar`, `navigation-menu`, `resizable` and `toggle-group`. Each was searched for by name in every source file of `src` and `supabase`, by every import style, before it was deleted. Type check, lint (two warnings fewer) and the text check are clean after it. Thirty-six files remain in the folder.
- **The route table in `README.md` now says what `src/App.tsx` does.** It named `/auth` as the way in for students and parents (that page is a sign-up that sends them on), `/dashboard` and `/parent` as their portals (they are `/dashboard/student` and `/dashboard/parent`), and `/school/login` (it is `/school-login`). One sentence under the table names the role-selection page and the two sign-up pages.
- **The SQL functions with no caller are not touched.** Dropping them is the owner's decision (section 10, put on 2026-12-19).

### 7.4 Platform lint (N8)

- `pg_trgm` is installed in `public`, which puts 31 of its functions in the API schema (lint 0014). Moving it to `extensions` means updating the `search_path` of the two dedupe functions that call `set_limit` and `similarity`. Rehearse, and do it last. **Done on 2027-01-01:** `20270101120000_pg_trgm_to_extensions.sql`. On live one function of the application called the extension, not two: `find_duplicate_question_clusters`, whose path is `public, extensions` now and whose body did not change. The two trigram indexes did not move: they hold the operator class by its identity. Through the public API a visitor no longer gets `show_limit`, the one function of the extension the API had offered (the others have arguments without names, which the API does not expose). As the admin test account, the dedupe function answered for its three paths.
- 146 policies re-evaluate `auth.uid()` for every row (lint 0003), and 207 role and action pairs carry several permissive policies (lint 0006). Both are performance warnings. Wrap calls as `(SELECT auth.uid())` when you already touch a policy; no dedicated pass.

### 7.5 CI

Add a job that type-checks the Edge Functions (`deno check supabase/functions/*/index.ts`). They have no CI today. `send-password-reset` and its two helpers pass it (Deno 2.9.9). `npx -y deno` runs it without installing Deno. Only `send-password-reset` was checked; the others were not. **Done on 2027-01-01:** the job `functions` runs `npm run check:functions` (`npx -y deno@2.5.7 check --config supabase/functions/deno.json supabase/functions/*/index.ts`) on every pull request, as a gate; `CONTRIBUTING.md` names it as the sixth gate, and `supabase/functions/deno.lock` is committed with it, so that what the functions import is pinned. All thirteen functions pass it. Three had real type errors, fixed in a way that changes nothing at run time: `complete-quiz-session` (the rows of the ledger took the type of the first rows), `create-admin-user` (the message of an error of unknown type) and `create-student-account` (a record that the code above had made sure was there). **Those three are not deployed:** the files on the project are the ones of before, and a deploy waits for the owner's word.

### 7.6 Duplicate notification

The audit noted a duplicate notification on quiz completion. Reproduce it first and change nothing if it does not reproduce.

**Result (2026-12-20): not reproduced, and nothing changed.**

- **Where a second one could come from.** Completing a quiz writes one notification: "Practice Completed" to the parent, for an assignment, and only from `complete-quiz-session`. No trigger on live writes one for a completed quiz. The client can ask for the completion twice: `QuizPage.tsx` saves the results when the last answer is graded, and again when the timer runs out, and nothing on the page stops the second. And a duel's turn is sent in by `submit_duel_turn`, which notifies both players when it resolves the duel.
- **What the server does with a second ask.** `finalize_quiz_session` (S4) claims the session, so the second ask is refused with `SESSION_ALREADY_COMPLETED` and the Edge Function stops before its notification. `submit_duel_turn` returns the stored state when the caller's turn is already recorded, without awarding or notifying again.
- **On live, `s6-notif-check.mjs`, 5 of 5.** The test parent's open assignment for test child 2 was answered, and the completion was asked for three times at once and once more after: one HTTP 200, three HTTP 409; one result row; the assignment completed; and exactly one new "Practice Completed" for the parent (8 before, 9 after).
- **One thing seen while reading, parked in section 10 (item 23).** The guard in `submit_duel_turn` reads the challenge and updates it in two steps, so two calls in the same instant could both pass it. The client does not send two in the same instant, as far as its code shows.

### 7.7 The S6 migration: two additions the owner approved on 2026-12-19

Both go into the S6 migration, with the functions of 7.3 and before the step of 7.4. Each is rehearsed on live in a block that rolls back before it is applied.

**1. Two unique indexes (N18, section 10.16).** The May file meant to create them, live never got them, and S5 made the files follow live. Now they go on live, with the May text:

```sql
CREATE UNIQUE INDEX idx_subscriptions_one_active_per_student
  ON public.subscriptions (student_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX idx_profiles_username_lower_unique
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL;
```

- The first: one active subscription per student. `subscriptions` has no rows. Its only writer is `upgrade-premium` in `manage-student-account` (`index.ts:209-271`), which looks for an active subscription and updates that one or inserts a new one, so it agrees with the rule. Two upgrades at the same moment would make the second fail instead of giving a second active row.
- The second: no two usernames that differ only in case. `edit-username` in the same function lower-cases the name and looks for an exact match (`index.ts:166-184`), so the app already works this way. The index closes the gap between the check and the write.

**A correction.** The S5 report, section 10.16 and the N18 row below said that live holds one pair of profiles whose usernames differ only in case. That was wrong. The query that produced it grouped the 28 profiles without a username into one. Counted again on 2026-12-19 with `username IS NOT NULL`: no pair. Nothing has to be settled first.

**Verify:** both indexes exist and are valid; in the rehearsal, a second active subscription for one student and a second username equal to another ignoring case are refused with `23505`. **Rollback:** `DROP INDEX` for each.

**2. A duel lasts at least thirty seconds (section 10.17).** One line in `create_arena_challenge`: `COALESCE(p_max_time_seconds, 120)` becomes `GREATEST(30, COALESCE(p_max_time_seconds, 120))`, as the files had it. The function is rebuilt from the live body by that one replacement, with `CREATE OR REPLACE` (rule 2 of section 0.2) and the old text in the ROLLBACK block. One place covers every path: the client offers 2, 3 or 5 minutes (`src/components/duel/QuickDuelDialog.tsx:37-41`), `start_instant_duel` hands its own `p_max_time_seconds` to this function, and a rematch copies the old value.

**Verify:** in the rehearsal, the test child asks for a duel of 5 seconds and the row holds 30; 120 stays 120. The grants of the function are as before.

**As built, 2026-12-19.** `20261219221000_unique_indexes_duel_minimum_premium_column.sql`, applied at 22:14 UTC by the route of section 8, step 7, and recorded. It holds both indexes, the one line in `create_arena_challenge`, and the two things on `subscriptions` that 7.9 needed. No client change.

- **Rehearsal** (`rehearsal-s6a.tpl.sql`), rolled back: 22 of 22, twice. Before the file: two active subscriptions for one student are accepted, and so is a username equal to another's ignoring case; a duel of 5 seconds is stored with 5. After: all three are refused or corrected; the premium row the Edge Function writes is accepted; a second active subscription for a student is refused with `23505`; a duel of 5 seconds is stored with 30, 120 stays 120, no time given is 120, and the instant duel with 10 seconds is stored with 30. The catalog differs in seven lines and no other: the old function line and the old plan check gone, the new function line, two indexes, one column and the new check added. The function's grants, setting, owner and kind are as they were.
- **Through the public API** (`s6a-api-check.mjs`): the test parent calls `upgrade-premium` for a child as the dialog does: HTTP 200, the child is premium, one active subscription with the plan and the note the function writes; a second call extends the same row. A duel asked with 5 seconds through the API is stored with 30.
- **The test accounts are as they were:** the subscription, the premium flag, the duel and its notification were removed afterwards by one statement.
- ROLLBACK is in the file: drop the two indexes, drop the column, the check with two values, the old function.

### 7.8 School accounts: who may become a school (M1)

**Today.** Anybody who signs up as a school gets the `school` role and a `schools` row at once, and nobody checks (`supabase/functions/provision-user/index.ts:103-141`, called from `src/pages/auth/SchoolSignUpPage.tsx:65`). A school can then link any student who is not linked yet, by the student's link code (`link_student_to_school`: "Only schools can link students"), and from then on reads that student's results and profile. The link is the school's act. Live has 2 schools and no column that says whether a school was checked.

**Options.**

- **A. Keep** it as it is.
- **B. A new school waits for an admin.** `provision-user` creates the row unapproved. The school's dashboard says so and offers nothing else until an admin approves. `link_student_to_school` refuses an unapproved school, and so does every rule that lets a school read its students. Admins with `canManageUsers` get a list of schools waiting, with approve and refuse. The 2 schools on live are approved in the migration.

**Recommendation: B.** It is the fix for the finding. The cost is that a real school waits until somebody looks. It touches a migration (a column, rules, two functions), `provision-user` (a deploy), the school dashboard, the page after sign-up, one admin screen and tests. About a day and a half.

**Decided by the owner on 2026-12-19: A, keep.** Nothing is built. The finding stays as it is, by choice: anybody can become a school, and can then link a student who is not linked yet, by that student's link code.

### 7.9 Premium without payment (M5)

**Today, as read on 2026-12-19 (N19).** The parent's "payment" is a button that waits 1.5 seconds and calls `upgrade-premium` (`src/components/parent/DummyPaymentModal.tsx:36-46`; it opens from `MyChildren.tsx:331`, `ParentDashboard.tsx:582` and `SubscriptionsPage.tsx:324`). That action looks for an active subscription and writes one (`supabase/functions/manage-student-account/index.ts:209-271`). **It writes `subscriptions.metadata`, and live has no such column.** The files have it; live never did, and S5 made the files follow live. The deployed function equals the repository's (md5 `197ac084…`). So, by reading, the write must fail and the parent sees "Payment failed. Please try again." **It was not run**, because a run that succeeded would make a child premium. `subscriptions` has no rows, which fits.

So today nobody can get premium, by accident. There are 0 subscriptions on live.

**Options.**

- **A. Switch the dummy payment off until a real one exists.** The three places that open the dialog offer nothing, or "Coming soon". `upgrade-premium` stays in the Edge Function but refuses unless a secret, `PREMIUM_SALES_ENABLED`, is `true`.
- **B. Keep it and repair it**, so that a parent can make a child premium without paying, on purpose.

**Recommendation: A.** The safer of the two states is the one live is in; A makes it deliberate and stops showing a button that cannot work. It touches three client files and their tests, one check in the Edge Function (a deploy) and one secret. Half a day.

**Decided by the owner on 2026-12-19: B.** "For now, we want all parents to enjoy premium benefits until we choose to end the offer." To end the offer later is option A, built then.

**As built (2026-12-19, `20261219221000`).** No new version of the function: two things were missing on live, and both are in the migration.

- `subscriptions.metadata`, `jsonb NOT NULL DEFAULT '{}'`, as `20260526090000` defined it. The Edge Function writes it. S5 had dropped the column from the end of the chain because "nothing uses it"; that check had covered the client and not the Edge Functions.
- **The check on `plan`.** Live allowed `standard` and `premium` only. It was made outside the files and is in none of them, and S5's comparison listed it ("subscriptions: checks, files 1; live 2") and it was dismissed as a tool artefact without being looked at. The Edge Function writes `premium_annual`. The check now allows all three, and is written down. Nothing reads the value: the client types it as a string and shows it.

The rehearsal found the second one: with the column alone the row was still refused. **Verified through the public API:** the test parent's `upgrade-premium` answers 200 and the child is premium (7.7). So a parent can now make a child premium without paying, on purpose, until the owner ends the offer. To end it: option A, a secret that makes `upgrade-premium` refuse, plus the three places that open the dialog.

**Lesson for the drift check:** compare the columns the Edge Functions write, and look at every line the tool lists before calling it an artefact.

**Needed from the owner:** A or B.

### 7.10 `canManageUsers` in the database

**Today.** The flag hides one menu item, "Platform Users" (`src/components/AdminLayout.tsx:88-92`, `src/App.tsx:228-231`). The page behind it reads `profiles`, `students`, `parents` and `schools` and writes nothing (`src/pages/PlatformUsersPage.tsx:73-202`). In the database, every active admin can read all four tables whatever flags they hold: "Admins can view all profiles", "… students", "… parents", "… schools" and "… user_roles" check only that the caller is an active admin. So an admin whose only flag is `canManageQuestions` can read every profile's e-mail and every school's contact address through the API.

**Why it is not one line.** The same tables feed the other admin screens: analytics, reports, the dashboard, settings, the admin list and the flag dialog (`AdminAnalyticsPage`, `AdminReportsPage`, `AdminDashboard`, `AdminSettingsPage`, `AdminUsersPage`, `QuizFlagDialog` all read them). A rule that asks for `canManageUsers` would blank those screens for every admin who holds another flag and not this one.

**Options.**

- **A. Enforce it, and give the other screens what they need another way.** The five admin read rules ask for `has_permission('canManageUsers')`. The screens that need counts get them from one function that checks `canViewAnalytics`. The flag dialog gets its names from `get_admin_display_names`, which then checks `canManageQuestions`. The admin list is for super admins already. About two days: a migration, two functions, about five client pages, tests, and a client release. No Edge Function changes.
- **B. Accept it and write it down.** The flag stays a menu guard, and every active admin may read the four tables.

**Recommendation: A**, in this phase, if an admin account is available to try it with. Otherwise B, recorded here.

**Decided by the owner on 2026-12-19: A, enforce it.** An admin test account was given for it. Its flags may be switched for the test, and it is to be put back exactly as it was afterwards. The address is in the handoff file, not here.

**As built (2026-12-19), in three parts, because the client and the rules depend on each other.**

1. **Four functions, applied: `20261219225000_admin_people_data_functions.sql`.** `get_admin_people_counts()` for any active admin; `get_admin_students_export()` and `get_admin_quiz_results_export()` for `canViewAnalytics`; `get_admin_flag_people(p_flag_ids uuid[])` for `canManageFlags`. Each returns only the columns its screen showed before, is `SECURITY DEFINER` with a pinned search path, raises `42501` without its flag, and is closed to visitors. Rehearsal `rehearsal-s6b.tpl.sql`, 12 of 12 twice: the data equals what the pages' queries held, row for row (21 students, the newest 1000 results, one row per flag), and each flag opens only its own function. `s6b-api-check.mjs`: as the admin test account all four answer 200 (counts 21, 16, 2; 132 results; 5 rows for 5 flags); a parent and a visitor get 403 and 401.
2. **The client, committed.** `src/services/adminPeople.ts` calls the functions; 9 tests. The dashboard and the analytics page read their counts through it; the reports page reads both exports through it; the flag reports page reads who flagged and who resolved through it. `types.ts` regenerated. Type check clean.
3. **The five rules, applied on 2026-12-20: `20261220065238_admin_people_rules_need_can_manage_users.sql`.** "Admins can view all profiles", "… students", "… parents", "… schools" and "… user_roles" ask for `has_permission('canManageUsers')`, `TO authenticated` (a visitor may not run `has_permission`, and never passed the old rule). The file waited outside the folder from 2026-12-19, because the old client reads the tables. It was copied in and applied once both sites were seen to serve the new one: on `www.eclatapp.xyz` and `eclatapp.com.ng` the entry script names the shared chunk that calls the four functions, and the four admin pages import it (`s6-client-served.mjs`). Rehearsal `rehearsal-s6c.tpl.sql`, 8 of 8: twice on 2026-12-19 with the waiting text, and twice more with the file's final text before applying. The catalog moves in the five rule lines and nowhere else; with other flags and not this one an admin reads nobody but themselves, and the four functions still answer; with the flag all five tables answer; a super admin, a parent, a child and a visitor are where they were. Applied at 06:55 UTC by the route of section 8, step 7, and recorded with the file's md5 (`20441951…`). The history holds 106 rows for 104 files.

**On live, with the admin test account: `s6c-api-check.mjs`.** Its address is in the handoff file, not here.

- **As it is, a super admin:** the five tables answer (53 profiles, 21 students, 16 parents, 2 schools, 51 role rows) and the four functions answer (200).
- **Switched for the test for 59 seconds, from 06:57:03 to 06:58:02 UTC.** Not a super admin, this flag off, the other flags on: through the tables it reads its own profile and its own role row and nothing else, and the four functions answer (200). Not a super admin, this flag on, the other flags off: the five tables answer with as many rows as the super admin saw; of the functions only the counts answer (200), and the two exports and the flag people are refused (403).
- **Put back exactly.** Super, active, the four flags, and the update time too. That last one needed the table's own stamping trigger to be off for the one restoring statement, inside one transaction; the trigger is on again. The row read back equal to what was saved before the switch, in every column. As the account is, the five tables and the four functions answer again.
- **Everybody else.** The test parent reads its own profile and its children, and nobody else in bulk; a child reads its own two rows and no school; a visitor gets no row and no function. `s6b-api-check.mjs` passes again.
- **The other admins on live.** Six accounts are active. Five are super admins: `has_permission` passes for them on every key, so the tables and the four functions answer as before. The sixth is not a super admin, holds `canManageUsers` off and the other four flags on, which is the middle case above: its own two rows through the tables, and the four functions.

From this file on, `canManageUsers` is enforced in the database, and the other admin screens get what they need from the four functions of part 1.

### 7.11 Awarding certificates (N6, option B)

**Today.** Nothing issues a certificate (4.4, option A). `issue_certificate(uuid, text, text, text, jsonb)` is on live, for the service role only, and nothing calls it. The gamification engines hold no rule for a certificate. The rule that existed sat in the browser and was removed in S3. It had three distinctions (`src/services/gamification/certificateService.ts`, before `20261213072137`): Tier 8, "Certificate of National League Championship"; "Distinction in Core Mathematical & English Mastery"; "Order of Éclat: Platform Legend".

**What it takes.** A rule on the server, then the call. After `finalize_quiz_session` succeeds, `complete-quiz-session` checks the rule for the student who finished and calls `issue_certificate` with the service client. The function keeps the first certificate per student and title. Then the deploy of `complete-quiz-session`.

**Recommendation:** start with one rule, Tier 8. It is exact, the league tier after the quiz, and one student is there already: that student would receive the certificate at their next quiz. The other two need a definition of "mastery" and of "legend" that the code does not hold; they can follow later.

**Decided by the owner on 2026-12-19: proceed with the Tier 8 rule**, the deploy of `complete-quiz-session` included. Half a day, tests included.

**As built (2026-12-19), and deployed.**

1. **The rule: `supabase/functions/_shared/gamification/certificateEngine.ts`.** `evaluateCertificatesToAward({ leagueTier })` returns the championship certificate for tier 8, and nothing below tier 8 or for a tier it cannot read. The type, the title, the description and the honorary rank are the old browser rule's, word for word. It reads nothing and writes nothing. The client re-exports it as `src/services/gamification/certificateEngine.ts`, with 5 tests.
2. **The call: `complete-quiz-session/index.ts`.** After the transaction and the notification, in a block of its own: the tier is the one on the gamification row the function read at the start (a session never moves a tier; the Sunday job `weekly-league-reset` does), the certificates the student holds under those titles are read, then `issue_certificate` is called with the service client for each. The outcome gains `certificatesAwarded`: the ones this call issued, not a certificate held already. A failure is logged and the quiz stays complete, and the student gets the certificate at the next session. The metadata carries the name, the school ("National Scholar" for a student without one), the year and the rank, because a certificate is a snapshot. The client needed no change for this.
3. **Tests.** Offline, in `s6-certificate-harness/`: the real function file run in Deno against a stand-in for Auth and PostgREST. 19 of 19 on the new file; 15 fail on the committed one. Covered with it: a refused `issue_certificate`, a failed read, a certificate held already, tiers 1, 5 and 7, no tier at all, and the refusals that must not change. `deno check`: the same 6 errors before and after, all older and all in the ledger entries (7.5), none in the new block.
4. **Deployed as version 7 at 22:57 UTC**, `npx supabase functions deploy complete-quiz-session --use-api --yes`, without `--no-verify-jwt` because the function's entry in `supabase/config.toml` says `verify_jwt = true`. The gateway refused a call without a token before the deploy and after it. The eleven files read back equal the working tree. Version 6 as it was on live is kept in `out/edge-fn-complete-quiz-session-before/`; to undo, deploy its `index.ts` again (it is the committed file). A certificate already issued stays.
5. **On live, `s6-cert-check.mjs`, 23 of 23.** The only student in tier 8 is one of the test children. A session finished as the tier 5 child: nothing awarded, no row. A session finished as the tier 8 child: the certificate is in the outcome and in the child's own list, type `league_champion`, the title as the rule says, a code of the shape `ECLAT-XXXX-XXXX`, the four metadata fields and no other; the parent reads it; a visitor can neither list nor issue; the public lookup answers with the eight fields, for the code in small letters too; another child reads nothing; a second session awards nothing and leaves one row. Neither child's streak moved. The row the check created was deleted afterwards: the table holds 0 rows again, and that child receives the certificate at the next session it finishes.

**Not covered.** The road into tier 8: the Sunday job moves students by their rank, and no student was moved for this check. The two other rules, double subject mastery and the platform legend, are not built; the student's progress page still names them.

### 7.12 One invitation, from the dialog to the first sign-in (M6)

**Today.** Every step of the invitation is verified on its own (4.0, 4.1). The whole path has never been run, because it needs a super admin and a mailbox that can be opened.

**What it takes.** A super admin creates an invitation in `AddAdminDialog`. The invited address gets the mail. The link is opened signed out. The new admin sets a name and a password and signs in. Their flags are what the invitation said.

**Decided by the owner on 2026-12-19: they run it themselves.** What to look for: the mail arrives; the link opens signed out; the first sign-in works; the new admin's flags are what the invitation said.

---

## 8. Rehearsal procedure (one shared project)

1. **Before any phase that changes a function or policy**, export what you would need to undo it: `SELECT policyname, cmd, roles, qual, with_check FROM pg_policies WHERE tablename = '<t>';` and `SELECT pg_get_functiondef('<fn>'::regproc);`.
2. **Rehearse.** In the SQL editor run one script: `BEGIN;` then the migration file's contents, then that phase's verification queries, then `ROLLBACK;`. Nothing is kept. `CREATE INDEX CONCURRENTLY` cannot run inside a transaction.
3. **Apply for real:** `npx supabase db query --remote -f supabase/migrations/<file>.sql`.
4. **Verify** with the phase's queries and probes.
5. Check Database → Backups for a recent backup before S2 and later.
6. **Through the MCP instead.** Rehearse with one `DO` block that ends in `raise exception`, so that it always rolls back (the form in 1.5). `apply_migration` timed out twice on S0 and worked on S1. It writes the history row the other way round from the CLI: `version` is the time it ran and `name` is the string passed to it. Pass the file's timestamp as the name, then put the row into the CLI's form, `version = '<timestamp>'` and `name = '<slug>'`, as was done for S1.
7. **When the apply tool does not answer.** On S4 `apply_migration` timed out three times and never reached the database each time (checked: no history row, nothing changed, no lock held). Before each retry, read the history table and the catalog: a retry of a file that did land would fail, and a file that half-landed must not be run again as a whole. The route that then applied both files is the one the rehearsals use: `~/.cache/eclat-audit/build-apply.mjs` writes one `DO` block that holds the file as hex, refuses to run if its md5 is not the file's or the version is already recorded, gives up after five seconds on a lock, runs the file and writes its history row (`version`, `name`, `statements`) in the same transaction. It is run with `npx supabase db query --remote --yes --file <block>` from inside the repository. Afterwards compare `md5(statements[1])` with the file's.
8. **Storage refuses every direct delete.** `storage.objects` has a trigger that raises on any `DELETE` a person runs, so a rehearsal must not try to clean up rows there (the rollback does it), and a delete rule on that table can only be checked by evaluating its expression as each user.
9. **After a `REVOKE EXECUTE`**, tell the API to drop the function from its list: `NOTIFY pgrst, 'reload schema';`. Until then the database still refuses the call, with a less tidy answer.
10. **A migration that must wait is kept outside `supabase/migrations/`** until the day it is applied (release 3, 3.4, is the first). A file in the folder looks applied-or-due to the next person, and the folder is applied by hand here. The rehearsal block runs from anywhere: it takes the file's path.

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

**After S4, 2026-12-13:** 155 rules, 147 in `public` and 8 on `storage.objects`, the count per table as it was after S3 (`drift-check.mjs`). The same differences from before S0 remain, each from a phase that chose it: `arena_challenges` 3 → 2, `student_streaks` 4 → 2, `students` 9 → 8, `user_roles` 4 → 3.

**After the leaderboard file, 2026-12-19:** the same 147 in `public` and 8 on `storage.objects`. A bare `count(*)` on `pg_policies` gives 157, because it also counts the two rules that pg_cron ships on its own tables (`cron.job` and `cron.job_run_details`: `cron_job_policy` and `cron_job_run_details_policy`, each `username = CURRENT_USER`). The check counts `public` and `storage.objects` only.

**After release 3, 2026-12-19:** 154 rules, 146 in `public` and 8 on `storage.objects`. Against the snapshot from before S0 one more table differs, as intended: `practice_assignments` 10 → 9.

**After S5, 2026-12-19:** 155 rules, 147 in `public` and 8 on `storage.objects`. Against the snapshot from before S0: `student_streaks` 4 → 3 (S2 took the write rule, S5 gave parents a read rule); the other five differences are as they were, and 34 of 40 tables are unchanged. Per table, the files and live now carry the same number of rules on every table (`sqlindex.mjs` against the live extract). `practice_assignments` keeps nine rules, three of them under new names.

**After the rules of 7.10, 2026-12-20:** still 155 rules, 147 in `public` and 8 on `storage.objects`. The five "Admins can view all …" rules of 7.10 were replaced under their names: now `TO authenticated`, asking for `has_permission('canManageUsers')`. No count per table moved. The file itself has no history of counts to compare: its five `DROP POLICY` and five `CREATE POLICY` keep every table at the number it had.

**After the file of section 12, 2026-12-20:** still 155 rules, 147 in `public` and 8 on `storage.objects`. The file changes no rule, function, trigger, index, constraint or column: its rehearsal compared the whole catalog before and after it, line by line, and nothing moved. What it changes is privileges. Of the 44 relations in `public`, 38 now hold a privilege for a visitor and 40 for a signed-in user (40 and 42 before): the two count views are closed to both. The four named functions are still closed to signed-in users.

**After the file of the re-scan, 2027-01-01:** still 155 rules, 147 in `public` and 8 on `storage.objects`. Three rules were replaced under their names: the insert rule of `notifications`, the insert rule of `flagged_questions` and the update rule of `parent_child_link_requests`. No count per table moved. Functions in `public`: 110 (107 before). The three new ones, `respond_to_link_request`, `remove_admin` and `may_send_linked_notification`, are closed to a visitor, and no other function's privileges moved (the rehearsal compared every line of the catalog before and after). Relations in `public`: 45 (44 before). The new table `support_message_log` is for the service role only, so 38 hold a privilege for a visitor and 40 for a signed-in user, as after section 12. The four named functions are still closed to signed-in users.

**After the two hygiene files, 2027-01-01:** still 155 rules, 147 in `public` and 8 on `storage.objects`; neither file touches a rule. Functions in `public`: 71 (110 before the two files): the eight that nothing called are gone (`20270101110000`), and the 31 of `pg_trgm` left with their extension for `extensions` (`20270101120000`). A visitor may call 5 functions in `public` (36 before). Relations and their privileges: 45, 38 and 40, as after the file of the re-scan. Of the four named functions, three are still closed to signed-in users and `finalize_admin_creation` no longer exists. The rollback of each file was run in its rehearsal, and each gave the catalog back as it was.

---

## 10. Parked decisions — surface, do not act

1. **Leaderboard (M4). Decided on 2026-12-19 and applied:** the leaderboard stays public, the name is shortened in the database, and a visitor gets no id and no photo link (5.3, `20261219173305`). The plan had `get_public_leaderboard` closed to visitors in S4. That was not done: the public home page and `/leaderboard` show the leaderboard to visitors, so closing it blanks the home page until a client change is released. Signing in first would protect little, since anybody can sign up as a parent or a school. **Still open, for the owner:** a signed-in user receives the id and the photo link of every student on the boards, and 3 students have a photo. Dropping both for every caller needs a small client change: the function would say which row is the signed-in student's, and the client would mark "(You)" from that flag instead of from the id. Recommended. Say if it should be built.
2. **Self-service school accounts (M1).** `provision-user` (deployed v75) gives any user the `school` role and a `schools` row. Options: keep; or mark new schools pending until an admin approves, and hide pending schools from students. **Moved into S6 on 2026-12-19 (7.8). Decided the same day: keep (A). Nothing built.**
3. **Premium without payment (M5).** `src/components/parent/DummyPaymentModal.tsx:44` calls `upgrade-premium` (`manage-student-account/index.ts:209`). Options: disable behind a secret that defaults to off; or keep until payments exist. **Moved into S6 on 2026-12-19 (7.9). Decided the same day: repair it (B), so that every parent can make a child premium without paying until the owner ends the offer.** Found that day: on live the call cannot succeed, it writes a column that is not there (N19).
4. **Immediate feedback in daily challenge and duels.** After S2 the feedback can no longer be used to change an answer. If product also wants the correct answer withheld until the end, the key is already returned at completion (`complete-quiz-session/index.ts:438-459`); it is a small change to `submit_quiz_answer`.
5. **Migration history.** Record the 13 hand-applied files with `npx supabase migration repair --status applied <version>`, and apply future migrations with `npx supabase db push` so the history stays true. `repair` writes to the history table; confirm the list before running it. State on 2026-12-13: `20261213021600` (S0) is applied and not recorded; `20261213034444` (S1) is applied and recorded. State on 2026-12-19, after release 3: 86 of 100 files are recorded; the 13 old ones and S0's are applied and not recorded. **Done on 2026-12-19, before the S5 file (6.5):** 16 rows added, by one `INSERT … ON CONFLICT DO NOTHING` and not by `migration repair`, so that each row could carry the file's name. Every file in the folder now has a row of its own version; 103 rows for 101 files. Two rows are left under other version strings, `20261012175744` and `20261017172745`: they record the same two files, applied once under another stamp. `npx supabase migration repair --status reverted 20261012175744 20261017172745` would remove them. They were left, because deleting a history row was not part of the decision. Future migrations: the apply route of §8, step 7, writes the row in the same transaction as the file.
6. **Audit tooling in the repo.** Commit the index and diff scripts under `scripts/audit/` and run the drift check from CI, or keep them as a local tool.
7. **`http://localhost:5173/**` and `http://localhost:8080/**`** are in the shared project's redirect list. They are needed for local development against this project. Low risk; leave unless you can move development to a preview branch.
8. **`canManageUsers`** is not enforced in the database. Enforcing it touches user and role management; needs its own design. **Moved into S6 on 2026-12-19 (7.10), with the design and its two options. Decided the same day: enforce it (A).** **Done: applied on 2026-12-20 (`20261220065238`). Closed.**
9. **One attempt per assignment (M12, 3.5). Decided on 2026-12-13: applied.** An assignment is started only by the student it was given to and only while it is open.
10. **What an assignment contains (M13, 3.5). Decided on 2026-12-13, both halves.** The database picks the questions when an assignment starts (3.5). For the time limit the owner chose to keep the score and record the truth: `finalize_quiz_session` stores the whole minutes from the start of the attempt to the hand-in, rounded up and never fewer than one, and nothing is refused. Applied as `20261213084330` (5.8). The options were: leave it; record the truth (built); refuse what is late, which would have cost a child whose phone sleeps the rest of the attempt.
11. **Parents' view of results (N10, N11). N10 and N14 are applied** (2026-12-13, `20261213070538`). **N11 is applied too** (2026-12-19, `20261219195800`, 6.5): parents read the streak rows of their own children. **Closed.**
12. **Certificates (N6, 4.4). A was applied on 2026-12-13,** as the default, since nothing issues a certificate: a student can no longer issue one and the public can no longer list them. **Open: B**, awarding. It needs `complete-quiz-session` to call `issue_certificate` after `finalize_quiz_session`, which exists for the service role, and its deploy. One student is in league tier 8 and would receive a certificate at the next quiz. Say if A was not the choice. **B moved into S6 on 2026-12-19 (7.11). Decided the same day: start with the Tier 8 rule alone, the deploy of `complete-quiz-session` included. Done the same day: built, tested, deployed as version 7 and tried on live. The two other rules stay open.**
13. **An invitation from the dialog to the first sign-in (M6, 4.1).** Every step is verified on its own. The whole path has not been run: it needs a super admin and a mailbox you control. **Moved into S6 on 2026-12-19 (7.12). Decided the same day: the owner runs it.**
14. **A student can write to their own assignments by hand (N16). Decided on 2026-12-19: close it with release 3 of M2.** Through the table, a student can set their own assignment's status to `completed` with no quiz session. It then has no score, no report and no time, and it can no longer be attempted (3.5). Nothing in the client writes that status; the old flow did. **Wider than first written:** the same rule lets a student write the score, the completion time, the minutes taken and the report, which is the part of M2 that release 1 left open. This was seen on 2026-12-19, in the rehearsal of release 3. **The first recommendation here was to change `enforce_practice_assignment_rules` so that a student may only set `in_progress`. That is withdrawn:** it would leave every other column writable. The file that closes both is release 3 (3.4). It was applied on 2026-12-19, once both sites served the new client. **Closed.**
15. **GraphQL (N17).** The platform lists 40 tables as visible to a visitor and 42 to any signed-in user through the GraphQL endpoint, because those roles hold `SELECT` on them. Row-level security still hides the rows. Nothing in the client or in the Edge Functions uses GraphQL. **Checked against the endpoint on 2026-12-19, read-only:** a visitor can name 38 tables and their columns; rows come back from one table only, `subjects`, which is public by design; 27 tables are refused by the database and 10 answer with no rows. In the day of request logs the project keeps there was no call to GraphQL. **Recommended: switch the GraphQL API off** in the project's API settings, unless a tool outside this repository uses it. The owner's to do; it cannot be done from here. The other option, revoking `SELECT` from `anon` on those tables, changes grants on 40 tables for a name list.
16. **Two unique indexes of `20260526090000` are not on live (N18; found on 2026-12-19 while building S5).** The files would create `idx_subscriptions_one_active_per_student`, one active subscription per student, and `idx_profiles_username_lower_unique`, no two usernames that differ only in case. Live has neither, and nothing says whether they were left out on purpose. For now the files follow live (6.5), as for the columns. **Corrected later on 2026-12-19: live holds no such pair.** The first report said it held one, among 53 profiles. That count had grouped the 28 profiles without a username into one; counted with `username IS NOT NULL`, there is none. So both indexes can be created as things are. **Decided on 2026-12-19, and done the same day: `20261219221000` (7.7).** The seven plain indexes of the same file are of no weight at 32 assignments and 53 profiles; they can wait for the day the tables grow.
17. **A duel of any length (found on 2026-12-19 while building S5).** The `create_arena_challenge` of the files (`20261012090100`) gives every duel at least thirty seconds: `GREATEST(30, COALESCE(p_max_time_seconds, 120))`. The one on live takes whatever the caller sends. Live's body was written into the files as it is, because the file's version changes four other things (6.5). If the minimum is wanted it is one line in a new file. Recommended: yes, with the next migration that touches duels. **Decided on 2026-12-19, and done the same day: `20261219221000` (7.7).**
18. **The development tools (found on 2026-12-19, in 7.1).** `npm audit` with development dependencies lists 8 advisories, 3 critical: `vite` 5.4.21 (nine advisories; what each of them covers was not read for this plan), `vitest` 2.1.9 and `tinypool` 1.1.1, with `esbuild`, `vite-node`, `@vitest/mocker`, `@tailwindcss/typography` and `postcss-selector-parser` moderate. None of them is in what the site ships. The fixes npm names are major upgrades (`vite` 8, `vitest` 5), which is its own piece of work with its own tests. **Recommendation:** a separate branch after S6, starting with `vitest` and `tinypool`. **Done on 2027-01-01**, on the branch `chore/audit-dev-tools-upgrade`, which sits on the third: `vite` 8.4.6, `vitest` 5.1.2 and `@vitejs/plugin-react-swc` 4.3.3 (the major that supports `vite` 8); `npm audit` reports nothing at all now. `@tailwindcss/typography` is removed first, in a commit of its own: no config and no class used it, and its pinned `postcss-selector-parser` 6.0.10 was the one advisory that had no fix inside its range (the forced fix would have downgraded the plugin instead). The two config files use `import.meta.dirname` now, as `vite` 8 asks. **Checked:** all six gates, from a clean checkout installed with `npm ci`; the build takes about five seconds instead of seventeen and its output is about 3.5 per cent smaller; and the built site was opened in a browser on a port of its own: four pages as a visitor, a lazy route inside the app, a sign-in as the test child and the student dashboard, with no error; the child was signed out again.
19. **The bulk import dialog says `.xls` is accepted (2026-12-19).** Its description and its drop zone say "Excel (.xlsx, .xls)", and the file picker offers `.xls`, while `parseRosterFile.ts` refuses a `.xls` with "Legacy .xls files are not supported." A school that picks an old workbook gets that sentence, which tells them what to do, so nothing is broken. **Recommendation:** drop `.xls` from the three places. Not changed in S6, because 7.1 was to swap the layer and nothing else. **Done on 2027-01-01:** the two sentences and the file picker name `.xlsx` and CSV only. The picker no longer offers the old format's file type either, so a school cannot pick a file the reader refuses.
20. **The link-preview image has a checkerboard drawn into it (found on 2026-12-20, in 7.2).** `public/og-image.png` shows the logo on the grey and white squares that picture editors use to stand for transparency. Its alpha is opaque everywhere, so every link preview on WhatsApp, Facebook, X and LinkedIn shows those squares. It looks like an export of a transparent logo. **Recommendation:** the designer exports the logo on a plain background, white or the brand's navy, as a PNG of 1,200 by 630; that file would be about 20 kB. Not changed in S6: which background is the owner's and the designer's choice, so the picture was only made smaller, as it is. **Done on 2027-01-01:** `public/og-image.png` is new: 1,200 by 630, the wordmark (`logo-dark.png`) on the light theme's background, 75 kB, no transparency and no checkerboard. It is composed from the assets of the repository, not exported by the designer, who can replace it at any time. The copy of the old picture is kept locally.
21. **The preview tags use a relative address (found on 2026-12-20, in 7.2).** `index.html` has `<meta property="og:image" content="/og-image.png">` and the same for `twitter:image`, and no `og:url`. Some crawlers resolve a relative address, some do not, and the guidelines ask for an absolute one. The site has two names, `www.eclatapp.xyz` and `eclatapp.com.ng`, so one address in `index.html` fits only one of them. **Recommendation:** leave it until the previews are tested on both names; what each network makes of it was not tried.
22. **Packages that only the removed components used (2026-12-20, in 7.3).** With the thirteen components gone, nothing imports `cmdk`, `embla-carousel-react`, `input-otp`, `react-resizable-panels`, `vaul`, or the Radix packages for aspect-ratio, collapsible, context-menu, hover-card, menubar, navigation-menu and toggle-group. They are not in what the site ships, so they cost install time only. **Recommendation:** remove them in one commit of their own, so that a page that wants one of them back gets it from the component generator as before. **Done on 2027-01-01:** the twelve are removed, in a commit of their own, after a fresh search found no import of any of them and no other package that needs one.
23. **`submit_duel_turn` guards a turn in two steps (2026-12-20, in 7.6).** It reads the challenge, checks that the caller's score is empty, and later updates the row by id alone. Two calls in the same instant could both pass the check, and then both resolve the duel: points and notifications twice. The client sends one call per quiz, and a second is caught today because the first is through before it. **Recommendation:** make the update carry the condition (`AND challenger_score IS NULL`) and stop when it matches no row. One migration; rehearse it like the others. **Done on 2027-01-01:** in ``20270101100000``. The update carries the condition, and a turn that matched no row returns the stored state and awards nothing. A turn on a finished duel is still refused, as it always was. Rehearsed with a duel made for the rehearsal, in a block that rolled back; nothing changed for players.
24. **The demo school account's password is the sample password of the roster template (found on 2026-12-20, while closing section 12).** The blank roster template that the bulk dialog hands out carries three example rows, and their temporary password is one fixed string (`src/components/school/bulk-import/parseRosterFile.ts:131`; it is in the chunk `SchoolBulkStudentDialog` that both sites serve, and in the test fixtures under `src/components/school/__tests__/fixtures/`). The demo school test account of the audit uses that same string as its password, so anyone who downloads the template can sign in as that school, on staging and on production. The string is not written here. **For the owner:** change the password of the demo school account. The agent's recommendation: do that, and leave the template as it is, since an example row needs some password and a placeholder would read the same. **Decided by the owner on 2027-01-01: no change.** The account is a demo account and holds no real data; the password stays.
25. **The support mail is sent in whichever name the request names (found on 2027-01-01, in the re-scan).** `send-support-email` takes `user_id` from the request body and looks that profile up with the service role; it never reads who signed the request. So any signed-in account, a child's included, can send mail to the support desk in any other user's name, with any message of five characters or more, and nothing limits how often. The gateway's check (`verify_jwt = true`) is the only gate. The earlier phases read this function for its origin header and its mail content, not for this. **Recommendation:** read the caller from the token, as every other function does, and send in that caller's name; a limit of a few messages per account per hour, in the function or in a small log table. One deploy; it is tested offline first. **For the owner's go-ahead: it is a deploy.** **Decided by the owner on 2027-01-01: as recommended. Done the same day.** The function reads the caller from the token and sends in that caller's name and role; a message is 2,000 characters at most; an account sends three an hour, counted in the new table `support_message_log`, which only the service role may read or write (``20270101100000``). `send-support-email` is deployed, and the deployed file was read back equal to the repository's. The client sends the message and nothing else, and shows the function's sentence (branch `fix/audit-rescan-rules-and-support-mail`). Not verified: the count of the hour through the public API on live, because every valid request mails the support desk.

26. **The dependencies of what the site ships carry advisories again (read on 2027-01-01).** `npm audit --omit=dev`: 2 high and 2 moderate, where it was 0 on 2026-12-20. The advisories are new, not a change of the repository. `papaparse` below 5.7.1 (high, quadratic-time parsing of a quoted CSV) runs in the browser: it reads the roster a school uploads and the CSV an admin uploads. `ws` below 8.23.4 (high, four advisories), `minimatch` below 11.0.25 and `@isaacs/nonrecursive-glob-match` (moderate) are Node-only code that the bundler never puts in the page: they come with the Supabase client's Node transport and with the workbook writer. **Recommendation:** one branch of its own. `papaparse` first, a minor version; then `npm audit fix` without a major change, and read what the lockfile moved; then the tools of item 18. Gates and the two upload checks after each step. **Done on 2027-01-01, in part:** `npm audit fix` without a major change moved seven packages inside the ranges `package.json` already allowed, `papaparse` 5.5.3 to 5.7.2 among them; `npm audit --omit=dev` reports nothing now. The six gates pass, and the roster reader's ten tests pass with the new version. **Not done:** the two upload checks, which each create a student on live and need a site that serves the new client; and the tools of item 18, which are major upgrades and their own piece of work.

27. **A parent can write any notification to their own child, and the accept button acts on a request by its id (found on 2027-01-01, in the re-scan).** The rule "Users can insert notifications for themselves or their links" has no check on type, title or metadata, so a parent can write a row that reads like a system message or like a link request. `NotificationItem.tsx` then takes `metadata.request_id` from the row, marks that request accepted, and sets `students.parent_id` to the request's parent, in three writes that are not one transaction, with no check that the request is still open or was made for the child who clicks. **What stops it today:** the trigger `enforce_student_self_update_rules` lets a student set `parent_id` only from empty, and a request can only be read by the parent who made it and the student it is for. So a child with a parent cannot be moved, and a child without one is linked only to a parent who already asked for them. What is left is the weak shape. **Recommendation:** one database function, `respond_to_link_request(request_id, accept)`, that checks the caller is the request's student and the request is `pending`, and changes both rows in one transaction; the client calls it; the rule on notifications takes a check that ties the type to the caller (a parent may write only `link_request` and `parent_assignment`, with a `request_id` or an `assignment_id` that is their own). One migration, rehearsed; a client change. **Decided by the owner on 2027-01-01: as recommended. Done the same day** (``20270101100000``). `respond_to_link_request(request_id, accept)` answers a request in one transaction: for the request's student only, while the request is pending, and a student who has a parent is not linked to another. The rule on notifications ties each type to the caller, through `may_send_linked_notification`, a function with its owner's rights. **Found by the rehearsal:** a rule reads the tables it names as the caller does, and a parent cannot see the student row of a child who is not theirs yet, nor a student the parents table. So the old rule's two link arms could never be true, which is why live held no link request and no such notification, and a rule written the plain way would have refused the first request still. The bell calls the function from its Accept and Reject buttons; the rule for answering a request by hand stays, pending only, for the client that is live until the release.

28. **Any signed-in user can file a flag under any student's id (found on 2027-01-01, in the re-scan).** "Students can insert flags" has the check `true`. The trigger stamps who uploaded it, but `student_id` is the caller's to choose. Nothing is opened by it: the flag lands on an admin's list. **Recommendation:** the check becomes `student_id = (select id from students where user_id = auth.uid())`, and a limit of a few flags a day per student. One line in the next migration that touches rules. **Done on 2027-01-01:** in ``20270101100000``. The rule asks that the flag is the caller's own, and the trigger, now with its owner's rights so that it can count every row, limits a student to twenty flags a day.

29. **The bell's live subscription can never fire (found on 2027-01-01, in the re-scan).** `NotificationBell.tsx` subscribes to changes of `notifications`, and that table is not in the realtime publication; only `arena_challenges` is. The bell works because it also refetches on its own. Not a weakness, a dead subscription. **Recommendation:** either add `notifications` to the publication (the rules are applied to each listener, so a listener hears only their own rows) or remove the subscription. Choose with the owner; it is the natural base for the live quiz's scores. **Decided on 2027-01-01: the subscription is removed.** The table is not added to the publication. The bell refreshes as it did before, on focus and when its list is marked stale.

30. **`populate-quiz-data` is uncalled and would double the question bank (read on 2027-01-01).** Nothing in the client calls it. It is open to a super admin only, and it inserts a hard-coded set of questions with no check for ones already there. **Recommendation:** retire the function with the dead database functions of 7.3, at the owner's word. **Done on 2027-01-01:** removed from the repository with its entry in `supabase/config.toml`, and deleted from the project at 09:51 UTC; a call to it answers 404 from the gateway. The project has thirteen Edge Functions. The source is in the history of the repository and in the copy of the deployed file that is kept locally.

31. **Deleting an admin from the admin page leaves the sign-in account (read on 2027-01-01).** `AdminUsersPage.tsx` deletes the `admins` row and the `admin` role row from the browser; the person's sign-in and profile stay, so they can still sign in as an ordinary user, and the audit entry is a third write: if it fails, the deletion stands unaudited. By design, the page says the person is "removed as admin", not deleted. **Recommendation:** one function for it, in the database, with the audit entry in the same transaction; and a line in the dialog that says what stays. **Done on 2027-01-01:** in ``20270101100000``. `remove_admin(admin_id)` removes an administrator for an active super admin, never their own account and never the last active super admin, with the audit entry in the same transaction. The admin page calls it; the menu, the dialog and its button say "Remove Administrator", and the dialog says that the sign-in and the profile stay. On live the rule already let only a super admin delete an administrator, so who may do it did not change.


---

## 11. Not verified when this plan was written

- No exploit was executed against live. The two live-only policies and H1 are confirmed from policy text, privileges, the deployed function bodies and the Auth server source. H1 and M11 were reproduced offline, against the deployed `send-password-reset` source with stand-ins for Auth, the database and Resend (2.3).
- Three real reset mails went through the new `send-password-reset` on live on 2026-12-13, and the fourth request sent none (2.3). Nobody has read the mails yet. Whether `PUBLIC_SITE_URL` is set on the project could not be read; both cases were tested offline.
- M12, M13, N10 to N15 were found on 2026-12-13, after the audit. Applied that day: M12 and the first half of M13 (3.5), N10 and N14 (`20261213070538`), N13 and N15 (S3), the second half of M13 (`20261213084330`, 5.8). Not applied that day: N12 and N16. N16 closed with release 3 on 2026-12-19 (3.4) and N11 with S5 the same day (6.5). N12 is from four timings.
- S4 is applied, the leaderboard included since 2026-12-19 (5.3). Its two public pages were checked in a browser by a script, as counts, on staging and on production; nobody has looked at them, and no signed-in user has opened them since. The leaked-password switch (5.6) is the owner's and was still off on 2026-12-19.
- Release 3 of M2 (3.4) was applied on 2026-12-19 and checked through the public API with the test accounts. The old client's path, a direct write after completing an assignment, was shown in the rehearsal only: no site serves that client any more.
- N9 was reproduced offline against the source that was deployed at the time, with stand-ins for Auth, the database and the mail sender (5.7). The fix is deployed since 2026-12-19 (version 84). On live it was checked without mail only: the limit per address has not been exercised by a real request.
- S3 is applied (4.0). The permission flags were tried inside a rehearsal that rolled back, with an admin whose flag was turned off there. No real admin has a flag off, no admin page was opened in a browser, and no invitation was run from the dialog to the first sign-in.
- `supabase-js` 2.76.1 sends the redirect of `generateLink` on the wire as `redirectTo`. Whether the Auth server reads that key was not checked. It does not affect the mailed link, which the function builds itself.
- `save_assignment_snapshot` (3.4) is built and tested; see 3.0. `has_permission` (4.3) is built and applied.
- The two notification functions from `20260526090000` were compiled against today's schema in the rehearsal of S5 (6.5). One is deployed, changed; the other is not deployed, because `complete-quiz-session` writes that notification.
- S5 is applied (6.5). **A fresh build from the folder was not run:** there is no local Supabase stack on this machine. That the chain ends as live is was read from the files, by script and by hand; `sqlindex.mjs` cannot read `DO` blocks, `DROP COLUMN` or `ADD CONSTRAINT`, so what it lists there was checked by hand.
- The new notification was seen through the API, as the bell's list reads it. Nobody has tapped it in a browser. A teacher's and a school's assignment were not made: only a parent's assignment and the service role's insert were run.
- For the history repair, the two rows under other version strings were left in the table (§10.5).
- Alternatives to `exceljs` were not evaluated when the plan was written. **They were on 2026-12-19 (7.1)**: `read-excel-file` with `write-excel-file` was chosen, and the files it reads were tried from three writers (`exceljs`, itself, LibreOffice Calc), not from Microsoft Excel or Google Sheets.
- The development tools carry 8 advisories by `npm audit`, 3 of them critical (`vite` 5.4.21, `vitest` 2.1.9, `tinypool` 1.1.1). They were there before 7.1, they do not reach the shipped site, and they are parked in section 10, item 18.
- Deployed source was read for `send-password-reset` and `provision-user` only. The other 12 Edge Functions were checked by JWT flag only.
- Policy expressions were compared for the policies tied to findings; the rest were compared by name and command.
- **S6, as built by 2026-12-20.** Not verified: a workbook saved by Microsoft Excel or by Google Sheets in the new reader (the staging upload of 7.1 used one saved by LibreOffice Calc, and a CSV; a workbook with no worksheet was never given to the dialog); a roster with many rows at once (that upload had one row a file); what the link-preview networks make of the preview image and of its relative address (7.2); the admin pages in a browser (the rules of 7.10 were checked through the public API with the admin test account, not by opening the pages); the road into league tier 8, and a certificate on a student's screen (7.11); a duel's notifications by a real run (7.6 was read in the code of `submit_duel_turn` and run for an assignment only).
- **S6, learned on the way.** One count in the plan was wrong: 7.3 said sixteen unused components, and thirteen were found on 2026-12-20. And the acceptance for 7.1 said the test file would pass unchanged; one of its cases had to change, and 7.1 says which. **This section was restored from the committed file on 2026-12-20, after a scripted edit had removed it from the working copy three times;** the lines of 7.1 were added again. Every line of it agreed with the committed file as far as it had been read.
- **The re-scan of 2027-01-01.** Read from here: every rule, privilege, view and trigger on live; every function's gate, its search path and what it takes from the request; the rules on storage; the realtime publication; the bundle both sites serve (no secret in 149 chunks); the sign-in settings that answer from outside (anonymous sign-in off, GraphQL on). Not read, because they sit behind the project's dashboard: whether a recent backup exists; whether the leaked-password protection is on (item 15 of section 0.4 and 5.6); the auth settings beyond the public endpoint (the minimum password length, the mail cooldowns, the session length). The support mail of section 10, item 25, was read in its code and not exercised, since every request with a valid sign-in mails the support desk.
- **Section 12, as built by 2026-12-20.** Not verified: the school dialog and the teacher dialog in a browser (there is no teacher test account; both are covered by their tests). The API's own listing was not read (it answers 401 to every caller from here), so whether it still names the two count views is unseen; the database refuses them, which was checked through the public API. On a local server other than `http://localhost:8080` the topic lists are empty, because the Edge Functions answer allowed origins only since S1.
- **The fixes of the re-scan, as built on 2027-01-01 (section 10, items 23, 25, 27, 28, 29 and 31).** Not verified: the count of the hour in `send-support-email` through the public API, because every valid request mails the support desk (it was tested offline against a stand-in, and the API knows the table and closes it to a visitor and to a signed-in user); the removal of an administrator for real (the rehearsal removed a row made for it; on live the function was called with an id that exists nowhere); the acceptance of a link request in a browser (both children of the test parent are linked already; the rehearsal did it in a block that rolled back, and a component test covers the buttons); the support form and the admin dialog in a browser. On live, through the public API, 21 of 21 checks: every write that must be refused is refused, with the database's code, and the two new functions answer "not found" for an id that exists nowhere. **Worth knowing:** the API gives a `P0002` refusal the status 500, with the function's sentence; the client shows a sentence of its own.
- **The hygiene files, as built on 2027-01-01 (7.3, 7.4, 7.5 and section 10, item 30).** Not verified: that nobody outside the repository calls one of the eight (read on live: no function body, view, rule, trigger, default, constraint, scheduled job or dependent object, and the thirteen other deployed functions' source, read back from the project that day, names none). Whether the platform's advisors now report lint 0014 as gone: not read (no MCP tools in the session). The CI job has not run on GitHub yet; it ran here with the same command. The three type fixes of 7.5 are not deployed.
- **The dependency fixes and the small fixes, as built on 2027-01-01 (section 10, items 19, 20, 22 and 26).** Not verified: the two upload checks of 7.1 with the new `papaparse` (they create a student on live each, and need a site that serves the new client; the reader's tests pass); the roster dialog and its file picker in a browser; what each network makes of the new preview picture. With the development tools, `npm audit` still lists 8 advisories, 3 of them critical (`vite`, `vitest`, `tinypool`): item 18, not touched.
`vite`, `vitest`, `tinypool`): item 18. **Item 18 was done later the same day** (section 10, item 18); of these, what each network makes of the new preview picture and the two upload checks are still not verified.

---

## 12. Numbers of questions in the bank are for admins only

**Requested by the owner on 2026-12-20.** The student, parent and school dashboards listed how many questions each subject or topic holds. That is for the admin only. **Two decisions of the owner's the same day:** the teacher dashboard is included, and the work covers the data as well as the screens, so that the numbers stop arriving in the browser.

### 12.1 What the scan found

| Who | Where | What was shown | Where the number came from |
| --- | --- | --- | --- |
| Student | `StudentDashboardOverview.tsx`, the "Start Practice" card | nothing: the badge was never printed | a download of up to 500 questions on every dashboard load, to count them |
| Student | `StudentPractice.tsx`, "By Subject" | "N questions" under each subject, stopped at 500 | the same download, once per subject |
| Student | `StudentPractice.tsx`, "By Topic" | "Subject · N questions" under each topic | the count views |
| Parent | `AssignPracticeDialog.tsx`, the last step | "N Questions Max" | the count action of `quiz-utilities`, cut at the plan's limit |
| School | `SchoolAssignPracticeDialog.tsx` | "Max available for chosen topics: N" | the same action, exact |
| Teacher | `TeacherAssignPracticeDialog.tsx` | "Questions (x of y available)" | a download of up to 500 questions, to count them |
| Student | `StudentDashboard.tsx` | counts under subjects and topics, some made-up numbers written into the file | no route used the page, and nothing imported it |

One download without a display: `QuickDuelDialog.tsx` read the count views to list topics.

**Where the numbers lived.**

- The views `topic_question_counts_year6` and `topic_question_counts_year9` give the exact count of every subject and topic. On live, read on 2026-12-20 before the file in 12.2 step 5, they were open to visitors and to every signed-in user, with every privilege, which is what the project's default privileges give every new relation in `public`. A view runs with its owner's rights, so the rules on the question tables did not apply to it. Nothing else on live reads them: no function, no scheduled job, no other view.
- `quiz-utilities`, action `get-question-count`: any signed-in user got an exact count for any subject and topics. Only the parent and the school dialogs called it.
- `get_practice_bank` gives up to 500 sanitized questions a call to anyone signed in. That is how a student practises, and it stays. A count straight on a question table gives a visitor and a child zero rows, as the rehearsal showed.

**Three things found on the way.**

1. The dashboard's "Start Practice" card never printed its badge. The count was worked out, with the download above, and shown nowhere.
2. The teacher dialog asked for the topic list under the wrong names: it sent `class_year` where the function takes `classYear`, and read `subjects` where the function answers `metadata`. The call always failed, and the dialog always used its hard-coded list.
3. Since S1 the Edge Functions answer allowed origins only (`ALLOWED_ORIGINS`: the two sites and `http://localhost:8080`). A local server on another address gets no answer from them. The parent dialog hid that with a fallback to the view. The fallback is gone, since the client reads no view any more, so a local server has to run on `localhost:8080` to list topics.

### 12.2 As built (2026-12-20)

1. **The function.** `get-question-count` takes an optional `limit`, keeps it between 1 and 60 (the largest assignment the database accepts) and answers the smaller of the count and the limit. Without a limit, 60 applies. `get-metadata` is unchanged. Offline, in `quiz-utilities-harness/` (the real file in Deno against stand-ins for Auth and the database): 27 of 27 with the file as it was deployed, behaving as before, and 27 of 27 with the new file. Type-checked under Deno. **Deployed at 08:16 UTC as version 8.** The file read back equals the working tree, and the gateway still refuses a call without a token. On live, as the parent test account (`qc-count-check.mjs`): 11 of 11, the answer being at most 60 or the limit named.
2. **The client**, on `fix/hide-question-counts-from-non-admins`: merged as PR #63 and released to production by PR #64 on 2026-12-20; both sites served it from 09:29 UTC. `src/lib/cohortTables.ts` has two helpers and names no count view: `fetchCohortTopics` (the subjects and topics of a cohort, through `get-metadata`) and `fetchQuestionCount` (the capped count, with the limit named). The practice page and the quick duel dialog list topics through the first. The three assign dialogs count through the second and print their limit only: "10 Questions Max" or "60 Questions Max" for a parent, "Up to 50 questions" for a school, "Questions" for a teacher. The dashboard no longer downloads the bank. `StudentDashboard.tsx` is deleted. The teacher dialog's call for the topic list is fixed, and its slider now stops at 60, where it could go past that and the database refused the assignment.
3. **Tests.** Six new files, 24 tests: the two helpers; the practice page, which lists by name and never calls the bank; the three dialogs, each asking for the count with its limit and printing no available number; and a guard, `src/__tests__/questionCountsAdminOnly.test.ts`, which reads every screen outside the admin pages and fails on a count view, on a count printed, or on a count asked without a limit. On the code as it was, the guard's patterns find 32 places; on the new code, none. The whole suite the way CI runs it: 42 files, 271 tests (36 and 247 before). Type check clean, lint with 0 errors. The five gates the way CI runs them, in a clean checkout of the branch: all five exit 0, lint with 182 warnings (184 before).
4. **In a browser**, on the owner's own local server at `http://localhost:8080`. As the test child: the dashboard asks for neither the count views nor the practice bank, and its only numbers of questions are the child's own (questions evaluated, and the size of a finished quiz). The practice page asks `quiz-utilities` once for the list and shows 9 subjects and 552 topics by name. The quick duel dialog lists 85 Mathematics topics by name; nothing was sent. As the test parent: the last step of the dialog prints "10 Questions Max" and nothing about what is available; it was closed without an assignment. Both were signed out.
5. **The two views: closed.** `supabase/migrations/20261220085047_topic_count_views_service_role_only.sql` (md5 `32c958eb…`) takes every privilege from `anon` and `authenticated` on `topic_question_counts_year6` and `topic_question_counts_year9`, says the read of `service_role` again (which is what `get-metadata` reads with), and tells the API to reload its schema. Its rollback is in the file, and it is exact: it gives the two roles back every privilege, as the project's default privileges give a new view. Live was read first (`q/views-before.sql`, `q/views-readers.sql`): owner `postgres`, not security invoker, every privilege for `anon`, `authenticated` and `service_role`; no function, scheduled job or other view reads them. **The file waited outside the migrations folder until both sites served the client of this section**, because the old practice page, the old duel dialog and the old parent dialog read the views. Both sites did from 09:29 UTC on 2026-12-20 (`qc-client-served.mjs`: 149 chunks read on each, no mark of the old client, the new helper in the chunk `cohortTables`). Rehearsal `rehearsal-qc2.tpl.sql`, with the final text, 12 of 12, twice, rolled back: before, a visitor and a child read both views; after, both are refused and the service role still reads; in the privileges of the whole schema only the two view lines moved; no rule, function, trigger, index, constraint or column moved; the rollback, taken from the file itself, gives the read back and leaves the two views with exactly the privileges they had before; the file can run again after it. **Applied and recorded at 09:40 UTC by the route of section 8, step 7:** the history holds 107 rows for 105 files, and the recorded text has the file's md5. On live through the public API (`qc-views-closed.mjs`), 18 of 18: a visitor (401) and a signed-in child and the parent (403) are refused on both views, with the database's code 42501, the answer the API gives for a table that was never open to visitors; the topic list and the capped count still answer the child and the parent for both cohorts. Before the file the six checks on the views failed, the rows coming back. The drift check is in section 9.

### 12.3 Left as they are

- The number of questions in an assignment, an exam or a quiz.
- "Questions solved" and questions completed, which measure the student.
- "N topics available" in the school dialog, which counts topics.
- "Thousands of questions" on the public features page.
- The admin's question bank and passages pages.

### 12.4 Worth knowing

- A small topic can be read off the slider, and by practising it. With a test child in year 6, where the topic Algebra holds one question, the dialog's slider stopped at 1. That is the price of keeping the cap, so that an assignment never asks for more questions than exist.
- `get_practice_bank` still gives up to 500 questions a call to anyone signed in.
