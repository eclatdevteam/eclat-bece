# Éclat BECE — Phased Remediation Plan

**Companion to:** `docs/AUDIT_2026-11-29.md` (all finding IDs below refer to that report)
**Date:** 2026-11-29 · **Branch strategy:** each phase = one `fix/audit-phase-N-*` branch off `staging`, one PR, QA on eclatapp.xyz, promoted to `main` in batches
**Total effort estimate:** ~8–11 working days across 9 phases

---

## Principles (apply to every phase)

1. **Order of operations for deploys:** migration first, then Edge Function deploy, then client (they ship together in one PR, but apply in that order). A function reading a not-yet-existing column fails hard; a migration whose consumer isn't deployed yet fails soft (policy/guard just isn't used yet).
2. **Gates before merge:** `npm run typecheck && npm test && npm run build && npm run lint && npm run check:text` — all exit 0 (CI added in Phase 0 enforces this).
3. **Migration naming:** `YYYYMMDDHHMMSS_brief_description.sql` (CONTRIBUTING convention). Apply with `npx supabase db query --linked -f <file>`. Run `npm run types:regen` after any schema change and commit the regenerated types.
4. **Edge Function deploys:** `npx supabase functions deploy <name>`. Every function touched gets a manual curl test on staging before the PR is marked ready.
5. **Rollback:** every migration in this plan ships with a written `-- ROLLBACK:` comment block (the inverse SQL). Edge Functions redeploy from the previous commit. We never write destructive migrations without an undo sketch.
6. **Re-run the audit runbook** (`AUDIT_2026-11-29.md` §7) SQL after each phase — findings should visibly disappear from those queries.

---

## Phase 0 — Foundation: CI + test harness *(0.5–1 day)*

**Findings fixed:** 4.3, 4.4, 4.5, 3.6 (harness part), 4.8 (start)

Nothing security-critical yet — this phase exists so the next eight are gated by machines instead of memory.

| # | Work item | Files |
| --- | --- | --- |
| 0.1 | GitHub Actions CI: on PR → `staging` and push → `staging`: `npm ci`, typecheck, test, build, lint, `check:text` | `.github/workflows/ci.yml` (new) |
| 0.2 | Vitest config with `@` alias + `jsdom` environment; add `jsdom`, `@testing-library/react`, `@testing-library/jest-dom` devDeps | `vitest.config.ts` (new), `package.json` |
| 0.3 | Smoke tests: `ProtectedRoute` renders gate + redirect; `QuizPage` answer submission happy path (mock supabase client) | `src/components/__tests__/ProtectedRoute.test.tsx`, `src/pages/__tests__/QuizPage.test.tsx` |
| 0.4 | `.gitignore`: add bare `env` and `*.env` (the near-miss from the setup session) | `.gitignore` |
| 0.5 | CONTRIBUTING PR checklist: add `npm run lint` + `npm run check:text` | `CONTRIBUTING.md` |

**Verification:** PR shows CI green on all six jobs; a deliberately broken commit (introduce a type error on a scratch branch) fails CI — proves the gate actually gates.
**Rollback:** delete workflow/config; nothing else touches.

---

## Phase 1 — Kill the verification bypass chain 🔴 *(1–2 days)*

**Findings fixed:** 1.1, 1.2, 1.3, 2.5, 2.8, 2.10, 4.1 (partial: logging)

This closes the complete unauthenticated self-verification chain identified in the audit. One migration + two Edge Function rewrites + one shared helper.

### Migration `20261129100000_verification_hardening.sql`
```sql
-- 2.5: only the Edge Function (service role) may write codes
DROP POLICY IF EXISTS "Users can insert own verification codes"
  ON public.email_verification_codes;

-- 2.10: store hashes, not plaintext codes
ALTER TABLE public.email_verification_codes
  ADD COLUMN IF NOT EXISTS code_hash text;
ALTER TABLE public.email_verification_codes
  DROP COLUMN IF EXISTS code;   -- hard cutover: in-flight codes invalidated

-- 1.2 / 2.8: users may no longer touch system-managed profile columns
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name) ON public.profiles TO authenticated;
-- RLS row policy "Users can update own profile" stays; column grants now scope it.
-- ROLLBACK: GRANT UPDATE ON public.profiles TO authenticated; (restore code column
-- requires re-adding + repopulating — accept: 10-min TTL makes this moot)
```
⚠️ Pre-check during implementation: grep `src/` for every `profiles` update call site — if any page updates a column other than `full_name` (e.g. email), route it through an Edge Function or add that column to the grant **only** if it's genuinely user-editable. Known call sites: `StudentProfileSettings.tsx`, `ParentSettingsPage.tsx`.

### Edge Functions
1. **`verify-email-code`** (fixes 1.1):
   - Require `Authorization: Bearer` header; resolve user via `auth.getUser(token)`; **ignore any `user_id` in the body** — the token's `sub` is the only identity.
   - Compare `sha256(code)` against `code_hash` (`crypto.subtle.digest`), never plaintext.
   - Keep the 5-attempt lockout and expiry; log lockout events with user id (audit finding 4.1).
2. **`send-verification-email`** (fixes 1.3):
   - Same JWT requirement; `user_id` from token only.
   - Code generation: `crypto.getRandomValues(new Uint32Array(1))` → 6 digits.
3. **`_shared/cos.ts`** (new, fixes 1.5 for these two now; Phase 2 rolls it out everywhere):
   ```ts
   export const corsHeaders = (origin: string | null) => {
     const allowed = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",");
     const ok = allowed.includes(origin ?? "");
     return { "Access-Control-Allow-Origin": ok ? origin! : allowed[0],
       "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
       Vary: "Origin" };
   };
   ```
   Set the secret: `npx supabase secrets set ALLOWED_ORIGINS=https://eclatapp.com.ng,https://www.eclatapp.xyz,http://localhost:8080`.

### Client
- `supabase.functions.invoke` already attaches the session JWT — verify call sites (`EmailVerificationPage`, signup flows) don't *depend* on body `user_id` (they may keep sending it; functions now ignore it). Remove dead params where trivial.

### Verification
- Unauthenticated curl to both functions → **401** (was: full access).
- As an authenticated student: `update profiles set email_verified=true` → **permission denied on column**.
- `insert into email_verification_codes` as authenticated → **RLS violation**.
- Full happy path on staging: signup → code email → verify → dashboard.
- Audit runbook §7 queries 2 & 3 show the new state.

---

## Phase 2 — Function security sweep 🔴 *(0.5 day)*

**Findings fixed:** 1.4, 1.5 (all remaining), 2.11, 3.9

### Migration `20261129110000_function_hardening.sql`
```sql
-- 1.4: search_path on the two definer functions missing it
CREATE OR REPLACE FUNCTION public.generate_invitation_token()
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = '' AS $$ ...existing body... $$;
-- same treatment for public.expire_old_invitations

-- 3.9: sweep every public function still executable by anon/public.
-- Generate the list first with audit runbook query 4, then emit:
REVOKE EXECUTE ON FUNCTION public.<fn>(<sig>) FROM PUBLIC, anon;  -- per function
```

### Edge Functions
- Replace every function's hardcoded `Access-Control-Allow-Origin: *` with the `_shared/cors.ts` helper from Phase 1 (12 remaining functions).
- Redeploy all functions.

**Verification:** runbook query 4 returns only intentionally-public functions (expected list: the `lookup_*_by_code` trio, `has_role`, `is_admin` — confirm each and document in the PR); OPTIONS request from a foreign origin gets no CORS grant; full app smoke on staging (every portal).
**Rollback:** revert commits; previous function versions redeploy from `main`.

---

## Phase 3 — Question bank lockdown 🟠 *(1–2 days, highest regression risk)*

**Findings fixed:** 2.1

The answer key stops being readable by students. The quiz/duel clients keep working by receiving options through server RPCs instead of table SELECTs.

### Migration `20261129120000_question_bank_lockdown.sql`
```sql
-- 2.1: drop the blanket read policies
DROP POLICY IF EXISTS "Authenticated users can view year 6 quiz questions" ON public.quiz_questions_year6;
DROP POLICY IF EXISTS "Authenticated users can view year 6 quiz options"   ON public.quiz_options_year6;
DROP POLICY IF EXISTS "Authenticated users can view year 9 quiz questions" ON public.quiz_questions_year9;
DROP POLICY IF EXISTS "Authenticated users can view year 9 quiz options"   ON public.quiz_options_year9;
DROP POLICY IF EXISTS "Authenticated users can view year 6 passages"       ON public.comprehension_passages_year6;
DROP POLICY IF EXISTS "Authenticated users can view year 9 passages"       ON public.comprehension_passages_year9;
REVOKE SELECT ON public.quiz_options_year6, public.quiz_options_year9 FROM authenticated;
-- (belt & braces: policy drop alone suffices, but the REVOKE survives future policy mistakes)

-- New: options WITHOUT the answer key, only for sessions the caller owns
CREATE OR REPLACE FUNCTION public.get_session_questions(p_session_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_agg(jsonb_build_object(
    'question_id', q.id, 'question_text', q.question_text, 'difficulty', q.difficulty,
    'topic', q.topic, 'options', o.opts
  ))
  FROM public.quiz_sessions s
  JOIN public.students st ON st.id = s.student_id AND st.user_id = auth.uid()
  CROSS JOIN LATERAL ( ...questions by class_year + question_ids... ) q
  CROSS JOIN LATERAL ( SELECT jsonb_agg(jsonb_build_object('text', option_text, 'order', display_order)
                     ORDER BY display_order) opts FROM public.quiz_options_year6 ...
                     -- year9 variant by class_year; is_correct NOT selected
                   ) o
  WHERE s.id = p_session_id AND s.status = 'in_progress';
$$;
GRANT EXECUTE ON FUNCTION public.get_session_questions(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_session_questions(uuid) FROM PUBLIC, anon;
```
(Exact body depends on the year6/year9 split — implementer reads `start_quiz_session` first and reuses its ownership pattern. Reading comprehension passages: same RPC returns passage text keyed by question.)

### Client
- `src/services/quizSession.ts`: fetch questions/options via `get_session_questions` RPC (or extend `start_quiz_session`'s return — pick whichever matches its current shape; do **not** add a second fetch if the start RPC already carries them, just strip `is_correct` there instead).
- `QuizPage`, duel components, `QuestionSnapshotDialog`: remove any direct `from("quiz_options_*")` reads (grep: `quiz_options_year6|quiz_options_year9` in `src/`).
- Admin flows keep working — admin RLS policies (`is_admin`) still grant SELECT; verify `AddQuestionDialog`/`EditQuestionDialog` are unaffected (they run as admins).

### Verification
- As a student on staging: `select is_correct from quiz_options_year6 limit 1` → **empty / permission denied**.
- Full quiz run: start → answer → complete → XP awarded (regression: `submit_quiz_answer` still returns `correct_index` for review).
- Duel: create → both players answer → resolution + EP (both players paid, per the v2 economy).
- Reading comprehension question with passage renders.

---

## Phase 4 — Exposure & cache cleanup 🟠 *(1 day)*

**Findings fixed:** 2.2, 2.4, 2.9

| # | Work item | Detail |
| --- | --- | --- |
| 4.1 | **2.9 school codes policy** | Migration drops `"Anyone can view school codes"` on `schools`. First grep `src/` for unauthenticated `.from("schools")` reads — the `lookup_school_by_code` RPC already exists (verified in types.ts); route any stray reads through it. The RPC returns minimal fields (id, name) — no `user_id`. |
| 4.2 | **2.2 query cache purge** | Extract `queryClient` creation to `src/lib/queryClient.ts` (exported singleton); `App.tsx` imports it; `AuthProvider.signOut()` calls `queryClient.clear()` before navigation. |
| 4.3 | **2.4 email HTML escaping** | New `supabase/functions/_shared/email.ts` exporting `escapeHtml()`; apply to every interpolated `full_name` / `school_name` / `email` in the five send-* templates (admin-invitation line 140 is the known one). |

**Verification:** logout → login as a different role on the same browser: no cached children/rosters flash; `lookup_school_by_code` still resolves school signup; email with `<script>` in the name field arrives escaped.

---

## Phase 5 — Scoring integrity & performance 🟠 *(2–3 days)*

**Findings fixed:** 2.6, 2.7, 3.11, 4.9

### 5a. Atomic completion (2.7)
Keep the TypeScript engines as the calculators (they're tested), but make persistence a single transaction:

- New RPC `public.finalize_quiz_session(p_session_id uuid, p_awards jsonb)` — `SECURITY DEFINER`, `SET search_path = public`:
  - Re-verifies ownership (`students.user_id = auth.uid()`) and `status = 'in_progress'`;
  - `UPDATE quiz_sessions SET status = 'completing' WHERE id = $1 AND status = 'in_progress'` — **0 rows ⇒ 409** (this is the double-complete guard, replacing the current read-then-write check);
  - Inserts `quiz_results` + `student_points_ledger` rows + `student_gamification_profile` upsert + `update_student_cohort_points` + assignment completion, all inside the one function body (single transaction);
  - Sets `status = 'completed'` last — the commit point.
- `complete-quiz-session/index.ts` becomes: load inputs (unchanged) → run engines (unchanged) → one `rpc("finalize_quiz_session", …)` call → notification inserts after (best-effort, non-transactional is fine) → return outcome.

### 5b. Server-side timing (2.6)
- Migration: `ALTER TABLE quiz_session_answers ADD COLUMN IF NOT EXISTS answered_at timestamptz NOT NULL DEFAULT now();`
- `submit_quiz_answer`: compute `time_spent_ms` as `now() - coalesce(prev.answered_at, session.started_at)` (previous answer in same session, else session start). The `p_time_spent_ms` parameter stays in the signature but is **ignored** for scoring (keep it in the row for UX display if desired).
- First-question timing = session start → includes question-render time; document this tradeoff (fairer than trusting the client; slightly punishes slow readers on Q1 — acceptable, and the anti-gaming threshold only cares about *too fast*).

### 5c. Perf (3.11)
- Index the ranked scan: `CREATE INDEX IF NOT EXISTS idx_quiz_options_year6_q_order ON public.quiz_options_year6(question_id, display_order);` (+ year9 twin). Optional follow-up (separate PR): precomputed `correct_index` column on the questions tables maintained by trigger.

### 5d. Comment honesty (4.9)
- Fix the "real timings at last!" comment in `complete-quiz-session` to describe the new server-side timing source.

**Verification:** attempt `complete-quiz-session` twice on one session → second gets **409**; kill a completion mid-flight (staging, abort the request) → session stuck at `completing` ⇒ add a watchdog: `finalize_…` also treats `status='completing' AND updated_at < now()-interval '5 minutes'` as retryable; full quiz + duel + assignment flows green; timing: submit two answers 3s apart → `time_spent_ms ≈ 3000` in the row regardless of what the client sent.

---

## Phase 6 — Dependencies & type hygiene 🟠 *(1 day)*

**Findings fixed:** 2.12, 3.5, 3.8, 4.10, 4.2

| # | Work item | Detail |
| --- | --- | --- |
| 6.1 | **xlsx CVE (2.12)** | `SchoolBulkStudentDialog.tsx` parses school-uploaded spreadsheets with the vulnerable npm `xlsx`. Options (team decision in the PR): **(a)** switch to `exceljs` (actively maintained, no advisory) — rework the parse function, re-test with real school files; **(b)** vendor SheetJS fixed build from their CDN. Recommendation: (a). CSV path already uses papaparse (fine). |
| 6.2 | **zod / picomatch (2.12)** | `npm ls zod picomatch` to find the vulnerable resolutions; `npm audit fix` on the branch; re-run gates. zod is a prod dependency — re-run the auth-form flows on staging after the bump. |
| 6.3 | **Dynamic table `as any` (3.5)** | `StudentDashboard.tsx:88,102`, `AssignPracticeDialog.tsx:77`, `StudentLeaderboardPage.tsx:203`, `SchoolReportsPage.tsx:200` → typed lookup maps (`Record<"quiz_questions_year6" \| …, …>`). |
| 6.4 | **Dead code (3.8)** | Delete `src/lib/serverAuth.ts` (never imported, grep-verified). |
| 6.5 | **Deno import pinning (4.10)** | All functions: exact versions (`@supabase/supabase-js@2.76.1` everywhere — currently a 2.39.3/2.76.1 mix); `deno.json` import map if the platform supports it for the deployed runtime. |
| 6.6 | **`as any` cleanup (4.2)** | `QuestionSnapshotDialog` (12 hits): define a proper `SnapshotQuestion` type. |

**Verification:** `npm audit --omit=dev` → **0 high**; typecheck/test/build/lint green; bulk student upload re-tested with a real `.xlsx` and `.csv`.

---

## Phase 7 — Robustness polish 🟡 *(1–2 days)*

**Findings fixed:** 2.3, 3.1, 3.2 (partial), 3.3, 3.4, 3.10, 3.14, 4.8 (bulk)

| # | Work item | Detail |
| --- | --- | --- |
| 7.1 | **2.3 ProtectedRoute race** | `isMounted` ref (or AbortController) around `checkAuthStatus` async results; no setState after unmount. |
| 7.2 | **3.1 teacher email TOCTOU** | Keep the pre-flight UX check, but catch unique-violation (`23505`) on insert in `SchoolAddTeacherDialog`/`SchoolEditTeacherDialog` and surface the friendly message. |
| 7.3 | **3.3 audit-log fail-closed** | `create-admin-user`: audit-log insert failure ⇒ 500 + rollback, not a silent continue. |
| 7.4 | **3.4 per-IP throttle** | Add `request_ip` + `request_count` columns to `email_verification_codes` (or a small `verification_requests` table); the send function counts per IP+user per window. Pragmatic, DB-backed, no new infra. |
| 7.5 | **3.10 notification flood cap** | BEFORE INSERT trigger: reject if the (user_id, type) count in the last hour > 50. |
| 7.6 | **3.14 populate-quiz-data** | Require `is_super_admin` (not `is_admin`); write `admin_audit_log` entries; add `dryRun` body flag that validates without writing. |
| 7.7 | **4.8 tests** | Component/service tests: auth pages (login/verify/reset), `quizSession` service (mock rpc), `arenaService`, admin dialogs' validation logic. Target: every finding-fixed code path from Phases 1–5 has at least one test. |
| 7.8 | **3.2 orphan sweep (partial)** | One-off script (documented in README): `supabase/functions/reconcile-accounts` (manual invoke, super-admin gated) that lists auth users with no `profiles` row / profiles with no auth user. Scheduled automation deferred — decide later. |

**Verification:** new tests pass in CI; staging: duplicate-teacher-email insert shows the friendly error; notification flood attempt blocked; populate-quiz-data as non-super-admin → 403.

---

## Phase 8 — Debt cleanup & docs 🔵 *(~2 days, can run in background)*

**Findings fixed:** 3.7, 3.12, 3.13 (other tables), 4.6, 4.7, residual 4.1

| # | Work item | Detail |
| --- | --- | --- |
| 8.1 | **3.7 decompose QuizPage (1,641 lines)** | Extract `useQuizTimer`, `useQuizSession`, `useQuizAnswers` hooks; pure presentational components for question/review. Behavior-neutral refactor — Phase 0 smoke tests + new Phase 7 tests protect it. Same treatment (separate PR) for `SchoolBulkStudentDialog` (964) and `SchoolOverviewPage` (999). |
| 8.2 | **3.12 policy churn audit** | Script (or a doc listing) comparing final `pg_policies` output vs migrations; propose a squash decision to the team — **do not execute a squash without explicit team approval.** |
| 8.3 | **3.13 column grants elsewhere** | Repeat the Phase 1 pattern for `schools` / `parents` / `students` system-managed columns (audit each table's client update call sites first). |
| 8.4 | **4.7 ADMIN_SETUP.md** | Replace the real example UUID with `<YOUR-USER-UUID>` placeholder. |
| 8.5 | **4.6 cosmetic** | Remove the stray blank line `SchoolAddTeacherDialog.tsx:167`. |

**Verification:** refactor PRs diffed for behavior-neutrality (bundle size ±5%, all tests green, manual quiz run).

---

## Coverage matrix — every audit finding → phase

| Finding | Phase | Finding | Phase | Finding | Phase |
| --- | --- | --- | --- | --- | --- |
| 1.1 verify unauth | **P1** | 2.6 client timing | **P5** | 3.6 no test harness | **P0** |
| 1.2 email_verified | **P1** | 2.7 non-atomic | **P5** | 3.7 mega-components | P8 |
| 1.3 Math.random | **P1** | 2.8 profile columns | **P1** | 3.8 serverAuth dead | P6 |
| 1.4 search_path | **P2** | 2.9 school codes | **P4** | 3.9 anon grants | **P2** |
| 1.5 CORS (2 fns) | **P1** | 2.10 plaintext codes | **P1** | 3.10 notification cap | P7 |
| 2.1 answer leak | **P3** | 2.11 CORS (all) | **P2** | 3.11 options perf | **P5** |
| 2.2 cache purge | **P4** | 2.12 deps | **P6** | 3.12 policy churn | P8 |
| 2.3 route race | P7 | 3.1 TOCTOU | P7 | 3.13 column grants | P1(+P8) |
| 2.4 email escape | **P4** | 3.2 orphans | P7* | 3.14 populate guard | P7 |
| 2.5 code INSERT | **P1** | 3.3 audit fail | P7 | 4.1–4.10 | P0/P1/P5/P6/P8 |
| *Bold = security-critical path.*

**Release cadence:** P1+P2 together as an emergency release (they close the Critical five) → then P3+P4 as release 2 → P5+P6 as release 3 → P7+P8 as normal backlog PRs. Every release: PR to `staging`, QA checklist on eclatapp.xyz, then PR to `main`.

## Definition of Done (per phase)

1. All six gates exit 0 in CI.
2. The phase's verification list above executed manually on staging, results noted in the PR body.
3. Audit runbook §7 queries re-run — the phase's findings no longer appear.
4. Migration committed with `-- ROLLBACK:` block; Edge Functions redeploy-tested.
5. Ticking the corresponding rows in this document's coverage matrix (checkbox the finding as `fixed in PR #N`).
