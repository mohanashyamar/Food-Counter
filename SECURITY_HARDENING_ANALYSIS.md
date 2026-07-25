# Food Counter — Deep Security & Hardening Analysis

**Date:** 2026-07-24 (updated after Enterprise Security Hardening implementation)
**Goal stated by requester:** enterprise-level security, free of vulnerabilities.
**Method:** Findings were verified against live code before remediation; statuses below reflect post-implementation verification.

---

## 0. What's already fixed (verified, not re-flagged as gaps)

Prior remediation pass items remain in place (demo credential gate, email HTML escape, sandboxed iframe, TRUST_PROXY rate limit, production seed/CORS guards, business-date API, CounterScan busy guards, tests).

---

## 1. Critical / High Findings — remediation status

### 1.1 JWT session in `localStorage` / no server logout
**Status: REMEDIATED (2026-07-24)**  
Opaque Mongo sessions (`backend/session_service.py`) with `httpOnly` `mr_session` cookie + double-submit CSRF (`csrf_token` + `X-CSRF-Token`). Frontend uses `withCredentials`, no `mr_token`. `POST /api/auth/logout` revokes the session; password change / regenerate revokes all user sessions. Same-origin proxy: `frontend/src/setupProxy.js` (CRA) and `frontend/gateway.js` (built SPA).

### 1.2 Service worker open-redirect on notification click
**Status: REMEDIATED**  
`frontend/public/service-worker.js` allowlists same-origin relative paths only (`/` or `/…`; rejects `//`, `http(s):`, `javascript:`, `data:`).

### 1.3 Counter lookup regex / ReDoS
**Status: REMEDIATED**  
`counter_lookup` caps `q` to 64 chars and uses `re.escape(q)` before `$regex`.

### 1.4 No security-headers middleware
**Status: REMEDIATED**  
`backend/security_headers.py` registered on the FastAPI app (CSP, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy, HSTS when `COOKIE_SECURE`, `Cache-Control: no-store` on sensitive `/api/*`). SPA: `frontend/public/_headers` + gateway response headers.

### 1.5 Reminder job claim-before-send
**Status: REMEDIATED**  
`_send_cutoff_reminders` inserts `pending`, sends, then marks `sent`; clears claim on failure / push `config_error` for retry.

### 1.6 Broad `except Exception`
**Status: IMPROVED**  
Date/cutoff parsing → `ValueError`; DB insert/health → `PyMongoError`; bulk parse → specific IO/decode errors. Remaining broad catches are intentional for background email dispatch and unexpected reminder failures (with `log.exception` + claim reset).

### 1.7 / 1.8 Unused dependency surface
**Status: REMEDIATED**  
`backend/requirements.txt` trimmed (removed `python-jose`, AI/cloud SDKs, stripe, pandas/numpy, litellm URL, etc.). CI: `.github/workflows/security-sca.yml` runs `pip-audit` and `npm audit --audit-level=high`.

---

## 2. Medium Findings — status

| Item | Status |
|------|--------|
| Push 401/403 taxonomy | REMEDIATED — `config_error` flag in `push_service.py` |
| Reports block event loop | REMEDIATED — `run_in_threadpool` for PDF/Excel |
| emails-log / holidays pagination | REMEDIATED — offset/limit + `X-Total-Count` |
| CSRF with cookie sessions | REMEDIATED — double-submit CSRF |
| Cache-Control no-store | REMEDIATED — security headers middleware |

---

## 3. Low / Hygiene — status

| Item | Status |
|------|--------|
| Native `confirm()` on destructive admin actions | REMEDIATED — Radix AlertDialog |
| Reset token left in URL | REMEDIATED — `history.replaceState` |
| Client password policy weaker than backend | REMEDIATED — 8+ letter+digit in FirstLogin/ResetPassword |
| Error boundary / a11y | Still open (out of enterprise session scope) |

---

## 4. Enterprise bar — status

| Item | Status |
|------|--------|
| Secrets provider interface | DONE — `backend/secrets_provider.py` (env local; Vault/SM swap documented) |
| Audit hash-chain | DONE — `prev_hash` / `entry_hash` on write; `GET /api/admin/audit/verify-chain` |
| Admin TOTP MFA | DONE — enroll/confirm/verify endpoints; session `mfa_verified` gate on admin roles |
| SCA in CI | DONE — `security-sca.yml` |

---

## Delivery verification checklist

- [x] No `mr_token` Bearer path as primary auth  
- [x] Logout revokes server session  
- [x] CSRF on unsafe methods  
- [x] Same-origin proxy/gateway  
- [x] Security headers + SW URL allowlist  
- [x] Escaped regex, retry-safe reminders, threadpooled reports, pagination  
- [x] Slim requirements + SCA CI + MFA + audit chain  

Out of scope (unchanged): meal domain rewrite, cloud host migration, full WORM/SIEM.
