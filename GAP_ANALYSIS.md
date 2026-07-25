# Food Counter (Meal Registration & Headcount App) — Stability Gap Analysis

**Scope:** Existing functionality only — no new features. Focus areas: correctness under real-world conditions, data integrity, security, operational readiness, and scalability of the current design.

**Method:** Full read of `backend/` (server.py, models.py, security.py, email_service.py, reports.py) and `frontend/src/` (routing, auth, API client, all pages/components), plus config files (`.env`, `package.json`, `requirements.txt`, `pytest.ini`) and prior test artifacts (`test_result.md`, `test_reports/iteration_1.json`).

**Context:** All 36 functional API tests and UI flows pass. This analysis is orthogonal to that — it looks at what breaks in production, under concurrency, on restart, or under adversarial input, none of which the existing test suite exercises.

---

## How to read the severity levels

| Level | Meaning |
|---|---|
| 🔴 Critical | Data loss, security exposure, or incorrect financial/headcount numbers in production |
| 🟠 High | Breaks under realistic load/edge conditions; no test coverage currently catches it |
| 🟡 Medium | Degrades reliability or maintainability but has workarounds today |
| 🟢 Low | Polish / hygiene, worth batching into a cleanup pass |

---

## 1. 🔴 Security — secrets fall back to hardcoded defaults

`backend/.env` only sets `MONGO_URL`, `DB_NAME`, `CORS_ORIGINS`, `APP_BASE_URL`. It does **not** set:

- `JWT_SECRET` → falls back to `"dev-secret"` ([security.py:9](backend/security.py#L9))
- `QR_SECRET` → falls back to `"qr-dev-secret"` ([security.py:10](backend/security.py#L10))
- `SENDGRID_API_KEY` → falls back to `""`, silently disabling all email ([email_service.py:15](backend/email_service.py#L15))

Anyone who reads this public-pattern repo (or any repo built from the same template) knows the literal signing secrets for both the login JWT and the QR check-in JWT. With `JWT_SECRET` known, an attacker can forge an access token for **any user ID and role**, including `admin`, with a 7-day expiry ([security.py:12](backend/security.py#L12)). With `QR_SECRET` known, they can forge a valid meal check-in token for any employee ID without ever seeing that employee's QR code.

**Fix:** Generate strong random secrets per environment, require them (fail startup if unset — don't default), and rotate the two committed to any shared history.

## 2. 🔴 Data integrity — check-in race condition (double check-in / lost uniqueness guarantee)

`_do_checkin` ([server.py:639-679](backend/server.py#L639-L679)) does a **read-then-write**: it queries `checkins_col.find_one(...)` for an existing check-in, and only if none exists does it `insert_one`. There *is* a unique index on `(employee_id, date, meal)` ([server.py:164](backend/server.py#L164)), so a true duplicate insert will throw — but the code path around it has gaps:

- The generic `except Exception` around `insert_one` ([server.py:671-674](backend/server.py#L671-L674)) swallows **every** insertion error, not just the duplicate-key error, and reports it back to the counter operator as `"Already checked in"`. A transient Mongo error (network blip, primary stepdown during a replica set election) would be misreported as a duplicate, silently dropping a real check-in with no record and no retry — at a busy lunch counter this is a headcount that's simply gone.
- Because the pre-check and the insert aren't atomic, two near-simultaneous scans of the same badge (e.g., operator double-taps, or two counter devices both scanning the same physical queue) both pass the `find_one` check before either inserts — the unique index prevents a duplicate document, but the loser's request still surfaces as an unhandled generic exception path rather than a clean "duplicate" message, and if it *doesn't* hit the unique index (e.g., a future reconciliation script bypasses the collection-level constraint) there is no application-level compensating check.

**Fix:** Catch `pymongo.errors.DuplicateKeyError` specifically and let anything else propagate as a real 500 (so it's visible in logs/monitoring instead of masquerading as "already checked in").

## 3. 🔴 Concurrency — meal registration is not atomic (lost updates)

`register_meal` and `bulk_register` ([server.py:495-593](backend/server.py#L495-L593)) each do `find_one` then conditionally `update_one`/`insert_one`. There is **no unique index preventing two active registrations** for the same `(employee_id, date, meal)` — the index at [server.py:162](backend/server.py#L162) is non-unique, purely for query performance. Two concurrent requests (double-tap on a slow mobile connection, or a retried request after a timeout) can both pass the `find_one` check and both `insert_one`, producing two "active" registration documents for the same employee/date/meal.

Downstream, `admin_counts` and `_report_rows` count registrations with `count_documents({"date": d, "meal": ..., "status": "active"})` — a duplicate registration silently **inflates the headcount** the kitchen orders food against. This is exactly the number the whole app exists to get right.

**Fix:** Add a unique index on `(employee_id, date, meal)` for active-status documents (partial unique index), or make register idempotent via `find_one_and_update` with upsert and a status-aware filter.

## 4. 🟠 Correctness — cutoff/date logic mixes server-local time and UTC inconsistently

- `_can_register` and `_day_status_for` use `datetime.now()` — **naive server-local time** ([server.py:474](backend/server.py#L474), [503](backend/server.py#L503), [535](backend/server.py#L535), [557](backend/server.py#L557)).
- `_now()` used elsewhere for audit/timestamp fields returns **timezone-aware UTC** ([server.py:72-73](backend/server.py#L72-L73)).
- `create_access_token`/JWT `iat`/`exp` use UTC-aware `datetime.now(timezone.utc)` ([security.py:29](backend/security.py#L29)).

This means the meal cutoff enforcement — the single most business-critical rule in the app — depends entirely on the **host machine's local timezone setting**, which is invisible in the code and can silently change if the app is redeployed to a container/VM with a different `TZ`. If the intended cutoff is "10:30 India time" but the server is set to UTC (a very common default for containers), lunch registration would lock 5.5 hours early or late with no error, no log, and no test catching it (tests run against the same host, so they'd pass even when misconfigured for the actual business timezone).

**Fix:** Pick one timezone source of truth (e.g., a `BUSINESS_TZ` env var, default `Asia/Kolkata` per the seed data's implied locale), and use `zoneinfo`-aware conversion everywhere cutoff comparisons happen. Never rely on host-local naive time for a business rule.

## 5. 🟠 No database transactions / no rollback on partial failure

Several multi-step operations are not wrapped in a Mongo session/transaction:

- `bulk_upload` ([server.py:403-441](backend/server.py#L403-L441)): loops per CSV row, doing `insert_one` then `send_temp_password_email` per row. If the process crashes or the DB connection drops mid-loop (large CSV), you get an inconsistent partial import with no indication in the response of *which* rows actually landed versus which were in-flight.
- `bulk_register` ([server.py:545-593](backend/server.py#L545-L593)): same per-day loop pattern, no atomicity across the date range.
- Sending email is **not decoupled from the DB write** — `send_temp_password_email` is called synchronously inline with user creation ([server.py:371](backend/server.py#L371), [398](backend/server.py#L398), [437](backend/server.py#L437)). A slow/hanging SendGrid API call blocks the HTTP request and, if it throws, could leave a created user with no notification ever sent and no retry path (the `_SENT_LOG` only records attempts that reach `send_email`, so a network exception before that point isn't in the failure record the admin sees).

**Fix:** For bulk operations, either use Mongo multi-document transactions (requires replica set — worth confirming Mongo is deployed as one) or make imports resumable by tracking progress. Decouple email sending from the request/response cycle (background task queue or at minimum `BackgroundTasks` from FastAPI) so a flaky mail provider never blocks or corrupts employee provisioning.

## 6. 🟠 No structured error handling — generic exceptions swallowed everywhere

A recurring pattern across the backend: broad `except Exception` blocks that convert *any* failure into a generic user-facing message, discarding the actual cause:

- [server.py:271](backend/server.py#L271) (reset-password) — any exception → "Invalid or expired token"
- [server.py:330](backend/server.py#L330) (add_holiday) — any exception → "Date already marked as holiday" (masks genuine Mongo errors, e.g. connection loss, as a business-rule conflict)
- [server.py:673](backend/server.py#L673) (check-in insert) — see #2 above
- CounterScan frontend: every catch block reduces to a flat toast string ("Scan failed", "Check-in failed", "Failed to add walk-in") with no distinction between network failure, auth failure, and server error ([CounterScan.jsx:69-71](frontend/src/pages/CounterScan.jsx#L69-L71), [88-89](frontend/src/pages/CounterScan.jsx#L88-L89), [105-106](frontend/src/pages/CounterScan.jsx#L105-L106))

None of this is logged with enough detail to debug in production — `logging` is configured ([server.py:43](backend/server.py#L43)) but most except-blocks don't call `log.exception` or `log.error`, so failures are invisible unless they happen to bubble to an HTTP 500.

**Fix:** Narrow exception handling to expected exception types; log unexpected ones with `log.exception` before returning a generic message; keep the user-facing message generic but keep the operational trail intact.

## 7. 🟠 No rate limiting / brute-force protection on auth endpoints

`/api/auth/login`, `/api/auth/first-login`, `/api/auth/forgot-password`, and `/api/auth/reset-password` have no rate limiting, no lockout after repeated failures, and no CAPTCHA. Combined with a 10-character random alphanumeric temp password ([server.py:97-99](backend/server.py#L97-L99)) this is currently fine against brute force in isolation, but there's no defense-in-depth if a weaker password is ever chosen by a user via `change_password`/`first_login` (minimum length enforced is only **6 characters**, [server.py:230](backend/server.py#L230), [244](backend/server.py#L244), [276](backend/server.py#L276)) — a 6-character password is brute-forceable in a reasonable time against an unthrottled endpoint.

**Fix:** Add per-IP/per-account rate limiting (e.g., `slowapi` or a reverse-proxy layer) on all auth endpoints, and raise the minimum password length (8+, with a basic strength check) for user-chosen passwords.

## 8. 🟠 CORS wildcard risk in production

`CORS_ORIGINS` in `.env` — need to check the actual deployed value, but the code defaults to `"*"` if unset ([server.py:872](backend/server.py#L872)), combined with `allow_credentials=True` ([server.py:871](backend/server.py#L871)). Browsers reject the literal combination of `allow_origins=["*"]` with `allow_credentials=True` for actual credentialed requests, but since auth here uses a **Bearer token in a header** (not cookies), this specific combination happens to "work" — masking the fact that CORS is effectively open to any origin. Any malicious site can call these APIs from a victim's browser if the victim's token is somehow accessible to JS (e.g. via XSS elsewhere), because there's no origin restriction stopping the fetch itself, and no CSRF concern only because tokens live in `localStorage`, not cookies (see #9).

**Fix:** Set `CORS_ORIGINS` explicitly to the known frontend origin(s) in every environment, never `*`, even though the credential model happens to reduce direct risk today.

## 9. 🟠 JWT stored in `localStorage` — XSS = full account takeover, and no logout-everywhere

`mr_token` lives in `localStorage` ([auth.jsx:13](frontend/src/lib/auth.jsx#L13), [api.js:9](frontend/src/lib/api.js#L9)). Any XSS anywhere in the app (including from a third-party component update) can exfiltrate the token directly via JS. The access token is also long-lived — **7 days** ([security.py:12](backend/security.py#L12)) — with no refresh-token rotation and no server-side revocation list, so:

- A stolen token is valid for a full week regardless of password changes.
- `change_password` ([server.py:240-250](backend/server.py#L240-L250)) does not invalidate previously issued tokens — after a user changes their password (e.g., because they suspect compromise), their *old* token from before the change still works for up to 7 more days.
- There is no server-side "log out this device" or "log out everywhere" capability.

**Fix:** Shorten access-token lifetime and add a refresh-token flow, or at minimum add a `token_version`/`password_changed_at` claim check server-side so rotating the password invalidates all previously issued tokens.

## 10. 🟠 No automated backend test coverage beyond a manual script hitting a live preview URL

`backend/backend_test.py` is a 501-line manual integration script that hardcodes `BASE_URL = "https://counter-meals.preview.emergentagent.com/api"` ([backend_test.py:10](backend/backend_test.py#L10)) — it's not runnable in CI, doesn't use pytest fixtures, mutates shared state against what looks like a shared preview deployment, and has no isolation between test runs (re-running it re-registers/cancels the *same* employee's *same* meal, so a failed run partway through leaves state that the next run's assertions may not expect).

`backend/test_core.py` only validates isolated logic in duplicated, disconnected copies of the cutoff/walk-in functions (`can_register`/`walkin_allowed` reimplemented locally rather than imported from `server.py`) — meaning **the actual production logic in `server.py` is never exercised by this file**; if someone edits `_can_register` in `server.py`, `test_core.py` would keep passing even if the real logic broke.

There is a `pytest.ini` configured for `pytest-xdist` with 2 workers ([pytest.ini](backend/pytest.ini)) and an empty `tests/__init__.py`, suggesting a real pytest suite was intended but never written — **there are currently zero automated, repeatable, CI-runnable tests for the FastAPI application**, and zero tests for `models.py`, `security.py`, `reports.py`, or `email_service.py` in isolation.

**Fix:** Write a real `pytest` suite under `tests/` using `httpx.AsyncClient`/`TestClient` against an in-memory or ephemeral test database (e.g. `mongomock` or a disposable test Mongo container), covering the actual imported functions from `server.py`/`security.py`, runnable with a single `pytest` invocation and no network dependency on a live preview URL.

## 11. 🟡 Frontend has zero automated tests

`package.json` wires `craco test` ([package.json:68](frontend/package.json#L68)) but there isn't a single `.test.js`/`.spec.js` file anywhere under `frontend/src`. `constants/testIds/*` exist purely to support `data-testid` attributes for what appears to be an external/manual QA harness (per `test_result.md`), not actual unit/integration tests owned by this repo. Every page component (`EmployeeToday`, `CounterScan`, all `Admin*` pages) has non-trivial state logic (optimistic toggles, debounced scan handling, search-as-you-type) with no regression protection.

**Fix:** Add React Testing Library tests at minimum for the state-heavy components (`CounterScan` scan debounce/dedup logic, `EmployeeToday` register/cancel toggle, `RoleGate` redirect matrix).

## 12. 🟡 No pagination — every "list" endpoint uses a fixed `.to_list(N)` cap

- `list_employees`: `.to_list(2000)` ([server.py:346](backend/server.py#L346))
- `my_history` / registrations & checkins: `.to_list(500)` each ([server.py:609-610](backend/server.py#L609-L610))
- `list_holidays`: `.to_list(500)` ([server.py:317](backend/server.py#L317))
- `audit_log`: `.to_list(500)` ([server.py:851](backend/server.py#L851))
- `_report_rows`: `.to_list(5000)` for both registrations and checkins ([server.py:755-756](backend/server.py#L755-L756))

These are silent truncations, not paginated results — past a few thousand employees or a few years of audit history, results are silently cut off with no indication to the caller that more data exists (no `has_more`, no cursor, no total count returned alongside the capped list). For a headcount app meant to run daily over years, `audit_log` and `my_history` will hit these caps eventually, and reports for a large single-day event (>5000 registrations) would under-report attendance without any error.

**Fix:** Add real cursor-based or offset/limit pagination with a returned total count, at least for `audit_log`, `list_employees`, and `my_history`.

## 13. 🟡 In-memory email log is lost on every restart and doesn't scale past one process

`_SENT_LOG` in `email_service.py` ([email_service.py:24](backend/email_service.py#L24)) is a plain Python list capped at 100 entries, held in process memory. Two implications:

1. Restarting the backend (deploy, crash, autoscale event) silently wipes the admin-facing "Emails Log" page — there's no persistent audit trail of who was emailed what, despite `admin/emails-log` presenting itself as exactly that.
2. If the backend ever runs as more than one process/worker (e.g. `uvicorn --workers 4`, or multiple container replicas behind a load balancer — the natural next step for scaling this app), each worker has its own independent `_SENT_LOG`, so the admin only sees whichever fraction of emails happened to be handled by the replica serving their current request.

**Fix:** Persist sent-email records to Mongo (a capped collection or TTL-indexed collection would fit this "recent log" use case well) instead of an in-process list.

## 14. 🟡 Startup seeding and index creation run on every process start with no migration story

`_startup()` ([server.py:157-167](backend/server.py#L157-L167)) creates indexes and seeds demo data unconditionally on every app boot. `create_index` calls are idempotent so this is safe today, but:

- There is no schema/data migration mechanism at all. Any future field rename or backfill (e.g., changing `phone` validation, adding a new required field to `users`) has no defined path — it would need to be done by hand against production data with no tooling in this repo to support it safely.
- `_seed_demo()` only checks `count_documents({}) > 0` to decide whether to seed ([server.py:172-174](backend/server.py#L172-L174)) — in a fresh production deployment this means the **hardcoded demo admin/counter/employee accounts with published demo passwords** (`Admin@123`, `Counter@123`, `Emp@12345` — all documented in `plan.md`) get created automatically unless the operator remembers to pre-populate `users_col` first. This is a realistic path to an unintended admin backdoor in production if the deploy runbook doesn't explicitly address it.

**Fix:** Gate demo seeding behind an explicit `SEED_DEMO_DATA=true` env flag (default false), and add a lightweight migration mechanism (even a simple versioned-scripts-in-a-folder approach) before the schema needs its first real change.

## 15. 🟡 Health check on `/api/` is too shallow to be useful operationally

`root()` ([server.py:861-863](backend/server.py#L861-L863)) returns a static `{"service": "meal-register", "status": "ok"}` regardless of whether Mongo is actually reachable. If the Mongo connection drops (network partition, auth expiry, replica set failover), this endpoint still reports healthy while every real endpoint that touches the DB fails — a load balancer or uptime monitor watching `/api/` would not detect the outage.

**Fix:** Have the health check `await mongo_client.admin.command("ping")` (or similar) and report degraded/unhealthy status if that fails, so orchestration/monitoring can act on it.

## 16. 🟡 `.pyc` cache and `.venv` committed alongside source in the working tree

`backend/__pycache__/*.pyc` and a full `backend/.venv/` exist in the working directory (hundreds of MB of vendored packages). This isn't a runtime bug, but it's a stability/maintainability risk: without a `.gitignore` enforcing exclusion consistently (there is a root `.gitignore` — worth confirming it actually covers these paths and is being respected, since this isn't a git repository currently per the environment info, so nothing is actually being tracked/ignored yet), a future `git init` + first commit here would balloon the repo and make CI checkouts slow, or worse, accidentally commit the `.env` file with live secrets if there isn't a `.gitignore` entry actively excluding it before that first commit happens.

**Fix:** Confirm `.gitignore` covers `.venv/`, `__pycache__/`, `.env`, and `node_modules/` *before* this project is ever pushed to a real git remote — right now there's no git repository at all, so nothing is protecting against an accidental first commit of secrets.

## 17. 🟢 Minor correctness / robustness nits

- `no_show_count` in `admin_counts` is computed as `max(reg_count - (ci_count - walkin_count), 0)` ([server.py:743](backend/server.py#L743)) — this is a derived approximation, not a direct count of registered-but-not-checked-in employees; it can be subtly wrong if a checked-in walk-in also happens to match an active registration row already counted elsewhere. The `reconciliation` endpoint computes it more correctly via `_report_rows` ([server.py:839](backend/server.py#L839)) as a direct filter — the two endpoints can disagree on the same day's numbers because they use different derivations.
- `EmployeePatch` ([models.py:78-82](backend/models.py#L78-L82)) has no `email` field, so admins cannot correct a typo'd employee email after creation without deleting/recreating — likely intentional (email is the login identity) but worth confirming it's a deliberate constraint rather than an oversight, since it's a common real-world support request ("I registered with the wrong email").
- `bulk_register`'s Saturday/Sunday skip logic ([server.py:564-567](backend/server.py#L564-L567)) hardcodes weekday numbers with no holiday-calendar or locale awareness beyond the `holidays_col` lookup — fine for a single-region deployment, but brittle if this app is ever used across regions with different weekend conventions (e.g., Friday–Saturday weekends).
- `CounterScan`'s scan-dedup window is a fixed 2.5s client-side debounce ([CounterScan.jsx:64](frontend/src/pages/CounterScan.jsx#L64)) purely in component state — reloading the page (accidental refresh mid-shift) resets it, and it provides no protection against the same badge being scanned by two different physical counter devices seconds apart (only the server-side unique index in #2 actually guards against that).

---

## Suggested priority order

1. **Rotate/require real secrets** (#1) and **fix the check-in exception handling** (#2) — both are same-day fixes with outsized risk reduction.
2. **Add the unique partial index for active registrations** (#3) — directly protects the headcount number the app exists to produce.
3. **Pin down the timezone story for cutoffs** (#4) — currently invisible and only surfaces as a wrong-time bug in production.
4. **Decouple email sending from request handling + narrow exception handling** (#5, #6) — improves both reliability and debuggability together.
5. Everything else (rate limiting, pagination, persisted email log, real test suite, health check depth) can follow as a stability-hardening pass once the above are addressed.

---

*This document reflects a point-in-time read of the codebase. Before acting on any finding that names a specific line or behavior, re-verify against current source — line numbers shift as the file changes.*
