# Meal Register — Security Audit

**Scope:** backend/ (FastAPI + MongoDB), frontend/ (React SPA)
**Method:** Adversarial code verification — every finding below was checked against the running source, not inferred from patterns.
**Date:** 2026-07-26

---

## 1. Executive Summary

Meal Register's backend was clearly built with security as a first-class concern, not an afterthought. It fails fast on missing production secrets (`production_config.py`), hashes passwords with bcrypt, ships a real Content-Security-Policy and CORS allowlist, has a working rate-limit module, and supports both TOTP and WebAuthn/passkey MFA for admins. That baseline is above what most internal line-of-business apps ship with.

The gaps found sit at the edges of that otherwise-solid design:

- A logging path that persists password-reset tokens and one-time temp passwords in cleartext, readable back by any admin.
- A passkey-enrollment endpoint that inherits session auth but not the MFA gate its sibling endpoints (TOTP enroll/confirm) enforce.
- An at-rest encryption key that silently derives from a differently-scoped secret (JWT signing key), collapsing two independent security domains into one.
- Seven real CVEs in a pinned transitive dependency (starlette, via fastapi) — the most severe single item, purely because the fix requires a version bump the app hasn't been able to take yet.
- A set of rate-limiting and validation inconsistencies where newer endpoints got a control that older ones didn't.

**Important framing:** none of these are pre-authentication, unauthenticated remote-takeover bugs. Every high-severity finding requires either an already-authenticated session, direct database access, or a separately-leaked secret to exploit — which narrows the blast radius but does not remove the need to fix them, since the data at risk is employee PII and admin credentials.

**Severity tally:** 1 Critical · 3 High · 3 Medium · 8 Low (15 total)

---

## 2. Findings by Category

### 2.1 Authentication & Session Management

#### HIGH — WebAuthn enrollment skips the MFA gate its sibling endpoints enforce
**File:** `backend/server.py:655-674`, cf. `296-316`

The passkey registration endpoints (`/auth/webauthn/register/options`, `/auth/webauthn/register/verify`) depend only on `current_user`, with no role check and no check that the admin has completed their TOTP challenge. Every comparable sensitive endpoint — `/auth/mfa/enroll`, `/auth/mfa/confirm` — uses `require_roles_pre_mfa` deliberately for exactly this reason. Any session that has passed password login but not yet completed MFA can register a new passkey, and passkey login is treated as fully satisfying MFA thereafter (`mfa_verified=True`), so this becomes a **permanent, durable MFA bypass**, not a one-time session issue. Secondary gap: no role restriction at all, so non-admin roles can also enroll passkeys.

**Fix:** Gate both endpoints with `require_roles_pre_mfa(...)` for the intended roles, and additionally reject new-passkey enrollment when `user.role == "admin" and user.mfa_enabled and not user._mfa_verified` — mirroring the exact check already implemented in `require_roles()` at lines 302-303.

#### MEDIUM — Password-reset tokens are not single-use and survive re-issuance
**File:** `backend/security.py:92-104`, `backend/server.py:524-548`

`create_reset_token` issues a stateless JWT with no `jti` or consumption marker, valid for a full 2-hour window. `reset_password` checks signature, expiry, and type, but never records the token as used — `password_resets_col` is write-only logging, never read back. A leaked token (referer header, proxy log, shared inbox) remains replayable for its full lifetime, and requesting several reset emails in a row leaves every prior token simultaneously valid instead of invalidating older ones. Replay overwrites the password and revokes sessions, so this is account disruption rather than silent credential theft, but it widens the exploitation window unnecessarily.

**Fix:** Add a per-issuance `jti`, store it with a `used` flag, and atomically check-and-mark it consumed in `reset_password` (`find_one_and_update` with `used: {"$ne": true}`) before proceeding. Optionally invalidate a user's other outstanding tokens on new issuance or consumption.

#### LOW — Unused QR/access-token code path keeps a production secret alive for nothing
**File:** `backend/security.py:9, 43-44, 60-90`

`create_access_token`/`decode_access_token` and `create_qr_token`/`decode_qr_token` are defined but never called anywhere in the app — actual session auth runs entirely through the server-side session store and cookies. `QR_SECRET` is nonetheless a hard-required production secret (enforced in `production_config.py`) protecting a feature that doesn't exist, which risks confusing future maintainers into thinking QR-based check-in is live.

**Fix:** Remove the four unused functions and the `QR_SECRET` requirement if the QR flow is fully superseded by session-based self-collect, or wire up the intended endpoint if it was planned but never finished. At minimum, comment that these are dead code so the production check isn't mistaken for protecting a live feature.

---

### 2.2 Secrets, Encryption & Transport Security

#### CRITICAL — Reset tokens and temp passwords are logged in cleartext and served back verbatim to admins
**File:** `backend/server.py:217-235, 1666-1673`, `backend/email_service.py:25-32`

`email_service._record()` stores the full rendered HTML body of every outgoing email into `db.email_log`, unredacted. For password-reset emails, that HTML embeds the raw JWT reset link; for temp-password emails, it embeds the plaintext password. `GET /admin/emails-log` projects out only `_id` and `created_at` — the `html` field, tokens and all, is returned to any authenticated admin. A 90-day TTL index does bound retention (correcting an earlier assumption of indefinite storage), but within that window any admin — or anyone with direct MongoDB read access — can silently harvest live, still-valid reset tokens (2-hour validity) and temp passwords for any user, without leaving the trace a legitimate reset flow would.

**Fix:** Stop persisting rendered HTML for security-sensitive email types; store only non-sensitive metadata (recipient, subject, sent_ok, sandbox). If HTML must be kept for other email types, exclude the `html` field from the `/admin/emails-log` projection for reset and temp-password emails specifically.

#### HIGH — At-rest encryption key silently derives from the JWT-signing secret
**File:** `backend/mfa_service.py:20-23`

`_fernet()` falls back to `SHA256(JWT_SECRET)` whenever `MFA_FERNET_KEY` is unset — and it is unset by default, since `.env.production.example` never mentions it while requiring `JWT_SECRET` and `QR_SECRET`. This key encrypts the SendGrid API key, VAPID private key, and TOTP secrets at rest. Following the production template as shipped, one secret ends up doing double duty for JWT signing and data-at-rest encryption: rotating `JWT_SECRET` silently breaks decryption of everything already encrypted, and anyone who obtains `JWT_SECRET` can derive the exact same encryption key in one line and decrypt every stored secret in the database.

**Fix:** Require `MFA_FERNET_KEY` as its own independently-generated secret in production — enforce it in `collect_production_config_errors()` the same way `JWT_SECRET`/`QR_SECRET` are enforced, and document it in `.env.production.example`. If a fallback must remain for compatibility, log a loud warning when it triggers.

#### HIGH — Seven real CVEs in starlette, pinned transitively via fastapi
**File:** requirements (`fastapi==0.110.1` → `starlette==0.37.2`)

pip-audit found seven real CVEs in starlette==0.37.2, pulled in transitively via fastapi==0.110.1, including **CVE-2026-48710** — a Host-header path-confusion issue with auth-bypass risk. All seven are fixed only in starlette>=1.0.1, but fastapi==0.110.1 hard-pins `starlette<0.38.0`, so the fix isn't a point patch — it requires upgrading fastapi itself to a release compatible with a fixed starlette.

**Fix:** Upgrade fastapi to a version whose starlette pin includes >=1.0.1, run the full test suite against the upgrade (starlette major-version jumps can change middleware/routing behavior), and re-run pip-audit to confirm all seven CVEs clear.

#### LOW — Gateway CSP blocks the analytics script the page actually loads
**File:** `frontend/gateway-https.js:91-92`

The CSP's `script-src` allows only `'self'` and `assets.emergent.sh`, but `index.html` dynamically loads the PostHog script from `ap.emergent.sh` — a different host, listed only under `connect-src`. A browser enforcing this policy as written would silently block the analytics loader. Not a security weakness in itself (the CSP is too strict, not too loose), but it shows the policy was never validated against real page behavior — the identical broken string is duplicated in `gateway.js` and `public/_headers`.

**Fix:** Add `ap.emergent.sh` to `script-src` (or move PostHog loading behind `assets.emergent.sh` consistently), and verify the header against a real browser console for CSP violations before treating it as final — in all three files where the string is duplicated.

#### LOW — HSTS enforcement has no defense-in-depth check of its own
**File:** `backend/security_headers.py:10, 25-29`

The HSTS header is emitted only when `COOKIE_SECURE=true`, which defaults to false. Production correctness currently depends entirely on a separate module's startup assertion (`production_config.py`) running successfully — `security_headers.py` has no independent check of its own and would silently disable HSTS if that startup path were ever bypassed.

**Fix:** Have `security_headers.py` independently check `ENVIRONMENT==production` and warn (or refuse to disable HSTS) rather than relying solely on the separate startup assertion for this cross-cutting guarantee.

---

### 2.3 Rate Limiting, Frontend Security & Error Handling

#### MEDIUM — Rate limiter is per-process memory — restarts and multi-instance deploys reset it
**File:** `backend/rate_limit.py:18-20`

`_hits` is a module-level in-memory dict with no shared backing store. Every restart or additional worker process fragments or resets the counters, so an attacker distributing requests across instances — or simply waiting for a deploy — bypasses the configured limits. This guards genuinely pre-auth endpoints (login, forgot-password, MFA/webauthn login), and there's no independent account-lockout mechanism elsewhere in the backend, so it's the sole brute-force throttle for those flows. The repo shows no evidence of an actual multi-instance deployment today (docker-compose only orchestrates MongoDB), and the module's own docstring already flags this as a documented defense-in-depth tradeoff rather than an oversight — which is why this lands at medium, not high.

**Fix:** Back the limiter with a shared store (Redis INCR+EXPIRE, or a TTL-indexed Mongo collection) so limits hold across processes, or explicitly require and verify a gateway-level limiter in front of any multi-instance deployment.

#### MEDIUM — Meal check-in endpoints have no rate limit at all
**File:** `backend/server.py:1421-1488`

`/counter/self-collect`, `/counter/manual`, and `/counter/walkin` carry no `rate_limit(...)` dependency, unlike auth endpoints. A compromised or malicious counter session (or a buggy kiosk client) can hammer these with unlimited requests — including mass-probing `employee_id` values via `/counter/manual`, which distinguishes "Employee not found" from a real result. All three require an authenticated session (counter/admin role, or any logged-in user for self-collect), so this is not pre-auth exposure — it's an inconsistency with the throttling pattern used elsewhere in the same file.

**Fix:** Add `Depends(rate_limit("counter-checkin", max_requests=N, window_seconds=60))` to all three routes, scoped per authenticated user/IP.

#### LOW — Admin mutation routes lack the rate limiting applied to newer admin routes
**File:** `backend/server.py:753-943`

Holiday and employee CRUD, password regeneration, and attendance mutation routes rely solely on role checks, while `/admin/settings`, `/admin/test-email`, and `/admin/vapid` (added later) apply `rate_limit(...)` on top. A compromised admin session — via XSS or a stolen cookie — has no throttle slowing bulk destructive actions on the un-throttled routes. All are already gated behind authenticated, role-checked (and CSRF-checked) sessions, so this is a consistency gap rather than an exploitable path on its own.

**Fix:** Apply the same `rate_limit(...)` pattern consistently, particularly to `/admin/employees/{id}/regenerate-password` and bulk employee upload, which carry real abuse potential.

#### LOW — Rate-limit buckets are never evicted, only ever grow
**File:** `backend/rate_limit.py:44-58`

A scope+IP key, once created, stays in `_hits` for the life of the process even after its deque empties — there's no eviction, cap, or TTL. Because this guards unauthenticated endpoints (login, forgot-password), large-scale IP rotation could grow the dict unbounded over a long-lived process. Meaningful impact would require tens of millions of distinct keys, so this is a slow, low-severity resource-exhaustion vector rather than a practical near-term risk.

**Fix:** Add periodic cleanup of stale/empty buckets, cap the total tracked-key count, or migrate to a TTL-backed store (Redis) that expires keys natively.

#### LOW — Stray pip-freeze snapshot tracked in git with unrelated packages
**File:** `backend/.reqs_run.txt`

This file is a tracked, stray pip-freeze snapshot containing unrelated packages (stripe, openai, boto3, google-genai) that have nothing to do with this app's actual dependency set. Not a secrets leak — no keys or credentials are present — but it's minor supply-chain confusion: a future maintainer or scanner could mistake it for a real requirements source and waste time investigating it, or worse, treat it as authoritative.

**Fix:** Delete `backend/.reqs_run.txt` from the repo and add it to `.gitignore` if it's regenerated locally by tooling.

---

### 2.4 Injection & Input Validation

#### LOW — Report date parameter skips the validation its sibling endpoint enforces
**File:** `backend/server.py:1570-1618`

`report_pdf`, `report_excel`, `report_list`, and `reconciliation` all accept the date path parameter `d` unvalidated, unlike `/admin/counts/{d}`, which explicitly checks `date.fromisoformat(d)` and returns 400 on bad input. Because `d` only ever reaches Mongo as an exact-match string field, this is not exploitable as NoSQL injection — worst case is a garbage string producing a silently empty report, or being reflected into the PDF header and download filename (harmless, since these endpoints are admin-only and Starlette rejects CR/LF in headers regardless).

**Fix:** Add the same `date.fromisoformat(d)` guard used in `admin_counts` to all four handlers, returning 400 on malformed input instead of silently returning an empty report.

#### LOW — Bulk upload row cap is checked only after the whole workbook is parsed
**File:** `backend/server.py:967-1002`

A 2MB raw-file-size cap is checked before parsing, but `load_workbook` must fully open and iterate the XLSX before the 2,000-row cap is enforced. `read_only=True` streams row-by-row rather than materializing a full worksheet object graph, which substantially limits the practical impact, but a pathologically zip-compressed small XLSX could still inflate memory beyond what the byte cap implies. Admin-only reachable, not remote or unauthenticated.

**Fix:** Optional hardening — enforce the row cap incrementally during iteration (break and raise once the threshold is crossed) rather than collecting all rows first.

---

## 3. Prioritized Remediation Order

Ranked by exploitability and blast radius for a system holding employee PII and admin credentials — not strictly by severity label, since a couple of mediums here outrank a couple of lows in practical urgency.

| # | Action | Why | Severity |
|---|--------|-----|----------|
| 1 | Strip reset tokens and temp passwords from the email log, or exclude `html` from the admin projection | Live credential material sitting in a queryable collection any admin can read back — the single highest-impact fix in the report | Critical |
| 2 | Gate WebAuthn enrollment behind the same pre-MFA role check TOTP enrollment already uses | Left open, it's a standing route to a permanent MFA bypass on admin accounts — small code change, large risk reduction | High |
| 3 | Give `MFA_FERNET_KEY` its own required, independently-generated value in production config | Closes the path where one leaked secret (JWT_SECRET) unlocks every encrypted value in the database | High |
| 4 | Plan and execute the fastapi/starlette upgrade to clear all seven CVEs | Largest single dependency risk; needs a coordinated bump plus regression testing since it's not a drop-in patch | High |
| 5 | Make password-reset tokens single-use with a `jti` + consumed flag | Removes the replay window entirely rather than relying on the 2-hour expiry as the only backstop | Medium |
| 6 | Add rate limiting to the meal check-in endpoints | Closes the employee-ID enumeration path via `/counter/manual` and bounds abuse from any single compromised counter session | Medium |
| 7 | Move the rate limiter to a shared store (Redis or TTL-indexed Mongo) ahead of any multi-instance deployment | Not urgent today given the single-instance deployment, but must land before scaling out, not after | Medium |
| 8 | Extend rate limiting to the remaining admin mutation routes for consistency | Bounds the damage a hijacked admin session can do in bulk, matching the pattern already used on newer routes | Low |
| 9 | Delete `backend/.reqs_run.txt` and remove the dead QR-token code path | Cheap hygiene fixes that remove maintainer confusion and stray secret surface | Low |
| 10 | Add the missing date validation on report/reconciliation endpoints and fix the CSP script-src mismatch | Low-risk consistency and correctness fixes — round out the pass once the above are done | Low |

---

*15 confirmed findings, adversarially verified against source. No theoretical or unverified issues included.*