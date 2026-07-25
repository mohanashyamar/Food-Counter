# Food Counter — Codebase Analysis

**Scope:** Full review of the FastAPI + MongoDB backend (`backend/`) and React frontend (`frontend/src/`) for security issues, correctness bugs, edge cases, and discrepancies against production-grade expectations.

**Verification:** Claims in this document were re-checked against the live codebase (code only). Findings below incorporate that verification: confirmed issues remain; incorrect or overstated claims are corrected in place.

**Remediation (2026-07-24):** Priority fixes from the verification summary have been applied in code: demo credentials gated behind `REACT_APP_SHOW_DEMO_CREDENTIALS`; email HTML escaped + email preview sandboxed; rate limiter ignores spoofed XFF unless `TRUST_PROXY=true`; CounterScan busy guards; frontend business-date via `/api/meta/today` and Sat+Sun weekend UI; JWT/QR secrets rotated; `ENVIRONMENT=production` blocks demo seeding and CORS `*`; tests added for rate limit, token invalidation, and concurrent check-in. Remaining open items (JWT in localStorage, SW open redirect, reminder job, unused deps, etc.) are unchanged.

**App summary:** A meal-registration / kitchen-headcount system. Employees declare "in office" attendance for a day before a daily cutoff time, then collect meals at a counter (QR/self-collect, manual lookup, or walk-in). Admins manage employees, holidays, cutoff config, and reports. Roles: `admin`, `counter`, `employee`.

**Note on prior art:** This repo already contains `GAP_ANALYSIS.md`, `DAILY_HEADCOUNT_REDESIGN.md`, and `QR_FLIP_ANALYSIS.md` from earlier review passes. Cross-checking those against the current code shows **most of `GAP_ANALYSIS.md`'s findings have since been fixed** (secrets loading, check-in race handling, attendance uniqueness, timezone handling, rate limiting, token invalidation, email log persistence, demo-seed gating, health-check depth). That document is now largely stale and should not be treated as the current state — see the "Previously Documented Issues" section below for exactly what's still open.

---

## 1. Critical Findings

### 1.1 Hardcoded demo credentials — including admin — rendered on the public login page
**File:** `frontend/src/pages/Login.jsx:84-89`
**Status:** CONFIRMED
Real, working demo credentials (`admin@demo.com / Admin@123`, `counter@demo.com / Counter@123`, `alice@demo.com / Emp@12345`, etc.) are printed directly on the unauthenticated login screen. Anyone who loads the app can log in as **admin** with zero effort. This is only safe if `SEED_DEMO_DATA` is never `true` in any reachable environment and this build is never deployed anywhere but pure local dev — but the credentials are baked into the UI itself, not conditionally rendered based on environment, so a build accidentally pointed at a seeded environment is an instant full admin compromise.

### 1.2 Live-looking secrets present in `backend/.env`
**File:** `backend/.env:7-8, 24-25`
**Status:** PARTIALLY CONFIRMED
`JWT_SECRET`, `QR_SECRET` (high-entropy ~64-char strings matching `secrets.token_urlsafe(48)` output) and a full VAPID EC private key PEM are populated with real-looking values, not placeholders. If these are ever reused in a real deployment and this file is shared/committed/zipped, anyone with read access can forge JWTs (full auth bypass, mint tokens for any user/role including admin), forge QR/attendance tokens, and send authenticated push notifications.
Mitigating factor: `.gitignore` at the repo root correctly excludes `.env`, `.env.*`, `*.env`, `*.key`. There is no `.git` directory in this working tree, so “never committed” cannot be proven from version history here — only that ignore rules are present. Rotate these before any real use, and never let a `.env` with real secrets sit in a shared/synced folder.

### 1.3 Unauthenticated employee names/departments become raw HTML sent to admins
**Files:** `backend/email_service.py:62-73, 80-87, 93-97`, `frontend/src/pages/AdminEmailsLog.jsx:40`
**Status:** CONFIRMED
Employee `name` (attacker/user-controlled at account-creation and bulk-CSV-upload time) is interpolated unescaped directly into email HTML bodies (`email_service.py`), which are then persisted verbatim (including the rendered HTML) into the `emails_col` Mongo collection. `AdminEmailsLog.jsx:40` renders that stored HTML via `dangerouslySetInnerHTML` with **no sanitization** (no DOMPurify or equivalent). A user who registers (or is bulk-uploaded) with a name containing an HTML/script payload can achieve stored XSS that fires when an admin clicks "Preview" on that email log entry — a real admin-session compromise vector, given the JWT is stored in `localStorage` (see 1.4) and would be fully exfiltrable from that XSS.

### 1.4 JWT stored in `localStorage`, not an `httpOnly` cookie
**Files:** `frontend/src/lib/api.js:9`, `frontend/src/lib/auth.jsx:13-14`, also read directly in `AdminDashboard.jsx` and `AdminReports.jsx` for file-download requests
**Status:** CONFIRMED
Any XSS anywhere in the app (see 1.3, and the service-worker findings below) can read `mr_token`/`mr_user` from `localStorage` and fully hijack the session — no `httpOnly`/`Secure`/`SameSite` cookie protections apply. There is no token-binding (IP/fingerprint), no refresh-token rotation, and `logout()` never calls the server to revoke the token, so a stolen token remains valid until natural expiry (12h) regardless of client-side logout.

### 1.5 Service worker push handler has no payload validation and is vulnerable to open-redirect-via-notification
**File:** `frontend/public/service-worker.js:50-78`
**Status:** CONFIRMED
`event.data.json()` is parsed and spread directly into the displayed notification with no application-layer signature/schema validation. More concretely: `payload.url` (fully attacker-controlled if the push channel is ever compromised) is passed unvalidated to `self.clients.openWindow(url)` on notification click (line 77) — there is no check that `url` is a same-origin relative path. If the VAPID private key or push relay is ever compromised, this allows a spoofed "Meal Register" notification to open an arbitrary external URL, a classic phishing/open-redirect pattern riding on the app's trusted origin and icon.

### 1.6 No debounce/lock on the counter's walk-in and manual check-in buttons — real double-counting risk
**File:** `frontend/src/pages/CounterScan.jsx:57-65 (doWalkin), 77-85 (manualCheckIn)`
**Status:** CONFIRMED
Unlike `EmployeeCollect.jsx` (which correctly guards its collect buttons with a `busyMeal` disabled-state), CounterScan's "Add walk-in & collect" and manual check-in buttons have **no busy/disabled guard** while the request is in flight, and the search drawer stays fully interactive until the awaited response resolves. On a touchscreen kiosk during a meal rush, a double-tap fires two concurrent registration requests for the same employee/meal/date before the UI reflects the first response. This directly threatens the core business invariant of the app — one meal collected per employee per meal per day — and its safety depends entirely on backend idempotency (the unique index on `checkins_col` does provide a server-side backstop per `server.py:243`, but the UI provides no defense-in-depth and the resulting UX on a rejected duplicate is unclear/unhandled).

### 1.7 Employee plaintext temp passwords rendered until dismiss, plus persisted in Mongo email logs
**Files:** `frontend/src/pages/AdminEmployees.jsx:18, 34, 59, 71, 116-131`, `backend/email_service.py:26-33` (record includes full rendered HTML with the password embedded)
**Status:** PARTIALLY CONFIRMED
Freshly-generated temp passwords are shown in plaintext in the admin UI until the admin clicks "Dismiss" or the page remounts (not literally forever, but with no auto-clear on navigation), and the full email HTML — including the same plaintext password — is persisted into the `email_log` Mongo collection with a 90-day TTL. Anyone with DB read access (backup leak, insider, NoSQL injection elsewhere) can retrieve up to 90 days of historical plaintext temporary credentials.

---

## 2. High-Severity Findings

### 2.1 Rate limiter is trivially bypassed via spoofable `X-Forwarded-For`
**File:** `backend/rate_limit.py:18-22`
**Status:** CONFIRMED
`_client_ip()` trusts the first hop of `X-Forwarded-For` unconditionally, with no check that the request is actually arriving through a trusted reverse proxy. Any client can set a fresh `X-Forwarded-For` value on every request to get a brand-new rate-limit bucket each time, fully defeating brute-force protection on `/auth/login`, `/auth/first-login`, `/auth/forgot-password`, and `/auth/reset-password`. This is currently **completely untested** (see §5).

### 2.2 `no_show_count` in `admin_counts` — NOT a mathematical bug
**File:** `backend/server.py:1000`
**Status:** NOT CONFIRMED (prior claim withdrawn)
```python
"no_show_count": max(attendance_count - (ci_count - walkin_count), 0),
```
Under the check-in invariant `is_walk_in = (att is None)` (`server.py:881`), `ci_count - walkin_count` equals declared employees who collected **this** meal. Subtracting that from day-wide `attendance_count` is the intended per-meal no-show metric (declared-in for the day, not yet collected for this meal). That matches `reconciliation()` (`server.py:1093-1105`), which counts declared rows where `checked_in` is false via `_report_rows`. An earlier claim that day-wide vs meal-scoped populations make this “mathematically unsound” was incorrect; do not treat this as a fix priority.

### 2.3 Day-of-week walk-in UI: UTC date parsing, Saturday-only frontend, Sunday mismatch
**Files:** `frontend/src/pages/AdminReports.jsx:49`, `frontend/src/pages/CounterScan.jsx:29`
**Status:** PARTIALLY CONFIRMED
`AdminReports.jsx:49` does `new Date(date).getDay()` where `date` is a `"YYYY-MM-DD"` string — the JS spec parses this as **UTC midnight**, then `.getDay()` reads it back in the **browser's local timezone**. For any negative-UTC-offset timezone (most of the Americas), this can read back one calendar day earlier than the domain (business/`Asia/Kolkata`) day, misclassifying a Saturday as Friday (or similar).
`CounterScan.jsx:29` uses `new Date().getDay()` (current instant — avoids the UTC-string bug) and recomputes on each render; it is **not** mount-once. Midnight drift only applies if the kiosk tab never re-renders across the boundary.
Additional drift: both frontend screens gate **Saturday only** (`getDay() === 6`), while the backend blocks **Saturday and Sunday**. On Sunday the UI can show “walk-ins allowed” while the API correctly rejects them.

### 2.4 Backend day-of-week walk-in gating duplicated across paths
**File:** `backend/server.py:874-877, 964-971`
**Status:** CONFIRMED
`date.fromisoformat(d).weekday()` operates on a naive calendar date (correct for a `YYYY-MM-DD` string). The Saturday/Sunday walk-in block is duplicated in `_do_checkin` and `counter_walkin` (the latter must enforce it because `force_walkin=True` bypasses the gate inside `_do_checkin`), and the frontend assumes the same policy independently (see 2.3) — no single shared source of truth, with today’s Sat-only UI vs Sat+Sun API drift.

### 2.5 GET `/api/attendance/today` logged as 404 in `uvicorn.err.log` — confirmed non-reproducible against current code
**File:** `backend/uvicorn.out.log` (historical), verified against `backend/server.py:669` and `frontend/src/pages/EmployeeToday.jsx:32`
**Status:** CONFIRMED (not a live bug)
The route exists today and matches the frontend call exactly. This was almost certainly logged against an older deploy (before the attendance-based redesign landed) rather than a live bug — included here for completeness since it appeared in the logs, but **not currently reproducible**; no action needed beyond confirming the deployed backend version matches `server.py` before ruling this out permanently.

### 2.6 Scheduled reminder job has no exception containment around its Mongo calls and has crashed in practice
**File:** `backend/server.py:796-834` (`_send_cutoff_reminders`), reproduced in `backend/uvicorn.err.log`
**Status:** CONFIRMED
A real, logged `pymongo.errors.ServerSelectionTimeoutError` (Mongo unreachable for ~30s) propagated uncaught out of the APScheduler job, killing that run's reminder batch entirely with no retry/backoff and no compensating re-send logic. Because `reminders_sent_col` has already recorded... actually in this specific failure the insert-once guard (`server.py:815-818`) runs *before* the crash point, so on Mongo recovery the job will not re-attempt that day's reminder batch — a real "reminders may be silently and permanently lost for a given day" bug during any brief Mongo blip within the reminder window. The same log also shows multiple multi-minute "job missed its run time" warnings on the same day, suggesting the event loop or scheduler was intermittently starved — worth a follow-up investigation into what was blocking it.

### 2.7 Existing remediations are real but almost entirely untested
**Status:** CONFIRMED
See §5 (Test Coverage Gaps) — rate limiting, `token_version` invalidation on password change, CORS validation, and the `/health` down-path all have working code but zero or weak automated test coverage, meaning a future refactor could silently regress any of them with nothing catching it.

---

## 3. Medium-Severity Findings

### Backend

- **`rate_limit.py:15`** — `_hits` dict never evicts stale keys (only the inner deque is trimmed). Combined with the IP-spoofing bypass (2.1), an attacker rotating `X-Forwarded-For` values can grow this dict unboundedly — a memory-exhaustion vector over long uptime.
- **`server.py:848-851`** — `counter_lookup` builds MongoDB `$regex` queries directly from unsanitized user input (`q`) with no escaping of regex metacharacters. A crafted query could trigger catastrophic backtracking (ReDoS) against a `counter`/`admin`-gated endpoint.
- **`push_service.py`** — only 404/410 are treated as "subscription expired"; other 4xx (e.g., malformed VAPID config causing 401/403 on *every* push) look identical to a single dead subscription in logs, masking a fleet-wide push outage as scattered individual failures.
- **`email_service.py`** — bare `except Exception` around the SendGrid call conflates "API key invalid" (needs alerting) with "recipient doesn't exist" (data-quality issue) into the same generic failure record; no retry/alerting policy.
- **`reports.py`** — `generate_pdf`/`generate_excel` are synchronous, CPU-bound calls invoked directly from async route handlers (not via `run_in_threadpool`), unlike the email/push paths which correctly document and use threadpool offloading. Under concurrent load, a large report generation blocks the single event loop for all other requests.
- **`server.py:1120`** — `/admin/emails-log` has no pagination (hardcoded `.to_list(100)`), unlike the `_paginate`/offset-limit pattern used consistently elsewhere (`list_employees`, `my_history`, `audit_log`). `list_holidays` (`server.py:450`, capped at 500) has the same gap.
- **`.env` / `.env.example`** — `SEED_DEMO_DATA` exists as a runtime-reachable toggle rather than a build-time-only flag, with no environment-tier guard (no `ENVIRONMENT=production` check anywhere) that would hard-block demo seeding in a production deploy.
- **`requirements.txt`** — large surface of apparently-unused dependencies unrelated to this app's stated feature set (`google-generativeai`, `google-genai`, `openai`, `litellm` installed from a non-PyPI asset-host URL rather than a hash-pinned release, `boto3`/`botocore`/`s3transfer`, `stripe`, `pandas`, `numpy`). Each is unnecessary attack surface and supply-chain risk with no visible corresponding feature. The `litellm` wheel fetched from a third-party asset URL (not PyPI, no hash pin) is a genuine supply-chain concern — that URL is not guaranteed immutable.
- **`server.py`** — broad `except Exception:` blocks remain throughout (config updates, holiday CRUD, bulk upload row processing, health check) that swallow and generically log unrelated failure classes (transient DB errors vs. real business-rule conflicts) without granular handling — reduced in the check-in path specifically (now catches `DuplicateKeyError` explicitly) but not eliminated app-wide.

### Frontend

- **Fetch failures often look like empty data** — `EmployeeHistory.jsx` uses an empty `.catch(() => {})`. Several admin pages (`AdminReconciliation`, `AdminAudit`, `AdminEmailsLog`, parts of `AdminReports` / `EmployeeUpcoming`) have **no** `.catch` at all (unhandled rejection + stale empty UI). Same user-visible symptom, different mechanism. For `AdminAudit.jsx` in particular, a security-relevant audit log silently looking "empty" due to a network error is a meaningful gap for incident investigation.
- **Client-side-only role gating** (`App.js`, `RoleGate.jsx`, `roleHome.js`) — all derive route access purely from `user.role` cached in `localStorage`, editable via devtools. Real enforcement must be server-side (not verifiable from frontend code alone, but every admin page's data fetch is the only practical boundary observed, and several of those fetches fail silently as noted above).
- **No refresh-token / proactive expiry handling** — sessions degrade abruptly (forced logout on next API call after the 12h JWT expires) with no silent renewal or graceful "your session expired" messaging.
- **`push.js:30-37` (`unsubscribeFromPush`)** — calls `subscription.unsubscribe()` **before** the server-side DELETE succeeds. If the DELETE fails, the browser-side subscription is already gone but the server retains a now-orphaned subscription record with no way for the client to retry cleanup — permanent state drift.
- **Timezone-inconsistent "today" computation across the whole app** (cross-cutting) — most pages compute "today" via browser-local `new Date()` (`AdminDashboard`, `AdminHolidays`, `AdminReconciliation`, `AdminReports`, `CounterScan`, `EmployeeCollect`, `EmployeeUpcoming`) rather than asking the server for its canonical date, while `EmployeeToday` correctly receives `date` from the backend. Since the entire business model depends on a single agreed "today" for cutoff enforcement, this is the most systemic correctness risk found in the frontend.
- **`AdminMealsConfig.jsx:31-42`** — changing the shared attendance cutoff (a high-blast-radius, app-wide action per its own comment: "locks the kitchen headcount for the day") has no confirmation step and only a weak `!cutoff` guard, unlike lower-risk actions elsewhere that do use a confirm dialog.
- **`AdminDashboard.jsx:93-95`** — `META[m.meal]` lookup is unguarded; a `per_meal` entry with an unrecognized meal key crashes the entire dashboard render with no error boundary anywhere in the app (`App.js` has none).

---

## 4. Low-Severity / Hygiene Findings

- **Weak password policy inconsistency** — `FirstLogin.jsx:23` and `ResetPassword.jsx:21` only enforce a 6-character minimum client-side with no complexity check, while the backend (`security.py: MIN_PASSWORD_LENGTH = 8`, plus letter+digit requirement in `server.py:_validate_password`) enforces a stricter rule — users get a late, server-side-only rejection instead of accurate client-side feedback.
- **`ResetPassword.jsx:12`** — the reset token is read from the URL and never stripped via `history.replaceState`, leaving it exposed in browser history/referrer headers longer than necessary.
- **Duplicate JWT/JOSE libraries** (`PyJWT` and `python-jose` both in `requirements.txt`) and duplicate Google Generative AI SDKs — dependency hygiene, redundant attack surface.
- **Native `confirm()`/`alert()`** used for destructive admin actions (deactivate employee, delete holiday, regenerate password) instead of the app's own accessible dialog components used elsewhere — inconsistent and weaker UX/a11y.
- **`use-toast.js` / shadcn toaster path** — App mounts `sonner`'s `Toaster`; the shadcn `toaster.jsx` that imports `use-toast.js` is never mounted, so that path is runtime-dead and removable after confirmation.
- **No debounce on search-as-you-type** — `CounterScan.jsx`'s `/counter/lookup` search fires a network request per keystroke with no debounce and no request cancellation, risking out-of-order stale results overwriting newer ones.
- **No pagination on `AdminAudit.jsx`/`AdminEmailsLog.jsx`/`EmployeeHistory.jsx`** on the frontend, compounding the backend gaps noted in §3.
- **Accessibility gaps** — icon-only buttons without `aria-label` (relying on `title` only), no `aria-live` regions for the auto-refreshing "recently collected" list on the counter screen (screen-reader users get no notification of new arrivals during a live rush), color-only status differentiation in a few spots.
- **No code-splitting / error boundary** in `App.js` — the entire admin+employee+counter bundle loads for every role, and any render-time exception in one page produces a full white-screen crash with no fallback UI.
- **ReportLab table cells (not Paragraph markup)** — `reports.py` puts `name`/`department` into Table cell strings, not ReportLab `Paragraph` HTML. Header/meta lines use `Paragraph`; user fields do not. Prior “Paragraph injection” claim is withdrawn; residual risk is limited to odd table layout if strings are extreme.
- **`.env` placeholder domain (`noreply@example.com`)** used for `FROM_EMAIL`/`VAPID_SUBJECT` — if unchanged in a real deploy, will cause SendGrid sender-verification failures the first time sandbox mode is turned off.

---

## 5. Test Coverage Gaps

The `tests/` pytest suite covers: `_can_register`/`_can_declare` branch logic, `_do_checkin` status branches (including a mocked `DuplicateKeyError` race), JWT/QR token roundtrips including the `tv` claim, and push-service status-code handling. Notably **not** covered:

- **Rate limiting** (`rate_limit.py`) — zero tests. No test that the 11th request in a window 429s, that the window slides correctly, that `Retry-After` is correct, that scopes are isolated, or — critically — that `X-Forwarded-For` spoofing behavior matches the configured trust model (finding 2.1).
- **Token invalidation on password change** — the `token_version`/`tv` mechanism exists in code (`server.py:214, 412, 541`) but nothing tests that an old token is actually rejected after a password change/reset/regenerate.
- **True concurrency** — all "race condition" tests use a sequential fake Mongo collection; none exercise actual concurrent `asyncio.gather` calls against a realistic double-insert scenario for check-ins or attendance declarations.
- **Timezone/midnight boundaries** — no test at exactly `00:00` local, no test of host-TZ-vs-`BUSINESS_TZ` divergence.
- **Holiday + cutoff interaction edge cases** — today-is-holiday-and-past-cutoff (which reason wins), holiday added/removed retroactively mid-day, holiday landing on a weekend.
- **CORS validation logic**, **`/health`'s Mongo-down path**, **pagination boundary behavior**, **bulk-upload validation against the real endpoint** (only a local reimplementation is tested in `backend/test_core.py`, which duplicates `_can_register`/`_can_declare` logic locally rather than importing from `server.py` — editing the real function wouldn't be caught by that file).
- **`backend/backend_test.py`** is a manual, non-idempotent live-HTTP script hardcoded against an external preview URL, testing what appears to be an older, now-superseded per-meal registration API — not part of CI, and possibly safe to retire or rewrite against the current attendance model.
- **Frontend** — only three tiny `.test.js` files exist (`push.test.js`, `roleHome.test.js`, `scanDedup.test.js`); no component-level tests for any page, including the double-counting-risk areas identified in §1.6 and §2.3.

---

## 6. Previously Documented Issues — Current Status

Cross-checked against `GAP_ANALYSIS.md`:

| # | Issue | Status |
|---|---|---|
| 1 | Hardcoded secret fallback | **Fixed** — `security.py` now raises on missing/insecure secrets unless `ALLOW_INSECURE_SECRETS=true` |
| 2 | Check-in swallows all exceptions as duplicate | **Fixed** — explicit `DuplicateKeyError` handling |
| 3 | No unique index / lost-update race on registrations | **Fixed** — unique indexes on `attendance_col` and `checkins_col` |
| 4 | Naive server-local time vs UTC mixing | **Fixed** — `BUSINESS_TZ`/`_now_business()` used consistently on the backend (frontend still inconsistent, see §3) |
| 5 | No DB transactions on bulk ops; email coupled to request | **Still open** — no evidence of transaction wrapping around bulk upload; email is at least dispatched via `BackgroundTasks` |
| 6 | Broad `except Exception` swallowing | **Partially open** — reduced in the check-in path, still present broadly |
| 7 | No rate limiting on auth endpoints | **Fixed but bypassable** — implemented, but trivially defeated via `X-Forwarded-For` spoofing (finding 2.1), and completely untested |
| 8 | CORS wildcard risk | **Partially fixed** — now warns on `*` or missing config rather than silently allowing, but still permits `*` if explicitly set |
| 9 | JWT in localStorage / no invalidation on password change | **Mechanism fixed, storage risk remains** — `token_version` invalidation works server-side, but the frontend still uses `localStorage` (finding 1.4), and the fix is untested |
| 10/11 | No automated backend/frontend tests | **Improved, not resolved** — real suites now exist but with the gaps in §5; `test_core.py` still reimplements logic locally rather than testing the real code |
| 12 | No pagination | **Mostly fixed** — `list_employees`, `my_history`, `audit_log` paginated; `list_holidays` and `emails-log` still uncapped/fixed-limit |
| 13 | In-memory email log lost on restart | **Fixed** — persisted to Mongo with TTL |
| 14 | Unconditional demo-data seeding | **Fixed** — gated behind `SEED_DEMO_DATA`, defaults false (but see finding 1.1 for the credentials still hardcoded in the login page UI) |
| 15 | Shallow health check | **Fixed** at `/health` (pings Mongo); `/` root endpoint remains shallow — confirm which one any load balancer actually targets |
| 16 | No git repo / vendored deps in working tree | **Still true** — no `.git` directory exists yet; `.venv`, `__pycache__`, `node_modules` all present in the working tree, which will need a careful first-commit `.gitignore` pass (already largely in place) before this becomes a git repo |

**`QR_FLIP_ANALYSIS.md`** — this remains a pure design proposal (a scan-then-confirm hybrid flow) with no evidence of implementation; the counter flow today still matches the original model it analyzed. Treat as an open, unimplemented recommendation, not a resolved item.

**`DAILY_HEADCOUNT_REDESIGN.md`** — the core redesign (single daily attendance declaration replacing per-meal registration) is confirmed implemented and tested. Five open design questions from its §6 (reception/kiosk mechanics, partial-day attendance, historical reporting simplification) are not resolvable from code alone and remain unanswered decision points, not bugs.

---

## Summary — Priority Order

1. **Remove or environment-gate the hardcoded demo credentials on `Login.jsx`** — highest-impact, lowest-effort fix; currently a full admin-access giveaway if this build ever reaches a seeded/shared environment.
2. **Sanitize `name`/user-controlled fields before HTML email interpolation, and sanitize `AdminEmailsLog.jsx`'s `dangerouslySetInnerHTML` preview** (DOMPurify or equivalent) — closes a real stored-XSS path into an admin session.
3. **Fix the rate-limiter's `X-Forwarded-For` trust** — either only trust it behind a configured/known proxy, or drop it and rely on `request.client.host` unless proxy trust is explicitly configured; add tests for the bypass.
4. **Add busy/disabled guards to `CounterScan.jsx`'s walk-in and manual check-in buttons** — brings it in line with `EmployeeCollect.jsx`'s existing pattern and removes a real double-counting risk during meal-rush kiosk use.
5. **Standardize "today" on the server's business-timezone date everywhere on the frontend** (mirroring `EmployeeToday.jsx`'s already-correct pattern), fix the UTC-string-parsing day-of-week bug in `AdminReports.jsx:49`, and align frontend weekend UI with backend Saturday+Sunday walk-in blocking.
6. **Rotate the secrets currently sitting in `backend/.env`** before any shared/real use, and add an explicit `ENVIRONMENT` flag that hard-blocks demo seeding and permissive CORS in production.
7. **Add test coverage for rate limiting, token invalidation, and true concurrency** before relying further on those "fixed" behaviors.

**Withdrawn from priority:** fixing `admin_counts` `no_show_count` arithmetic — verified equivalent to reconciliation under current check-in invariants.
