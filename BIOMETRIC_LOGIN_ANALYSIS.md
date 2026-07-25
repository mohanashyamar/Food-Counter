# Biometric (Fingerprint / Face) Login — Feasibility Analysis

Date: 2026-07-24 (updated same day after a backend DB-connection change)

## 0. Update: what changed in the backend

A new [backend/mongo_client.py](backend/mongo_client.py) module was added, and [backend/server.py](backend/server.py) was updated to use it (`create_mongo_client()` / `get_db_name()` at [server.py:47](backend/server.py#L47) and [server.py:61-62](backend/server.py#L61-L62)) instead of the previous inline `AsyncIOMotorClient(os.environ["MONGO_URL"])`.

What it actually does:
- Builds the Mongo URI and DB name through `secrets_provider.get_secret()` instead of raw `os.environ` — consistent with how other secrets (JWT, MFA Fernet key) are already sourced.
- Adds explicit connection-pool sizing (`maxPoolSize`, `minPoolSize`), timeouts (`serverSelectionTimeoutMS`, `connectTimeoutMS`, `socketTimeoutMS`), and `retryWrites`/`retryReads`.
- Registers a `SlowQueryListener` that logs any Mongo command over `MONGO_SLOW_MS` (default 200ms).
- Docstring explicitly says it's "sized for a ~200-user internal single-host deployment."

**No schema change.** No new collections, no changes to the `users` document shape, `session_service.py`, or any auth-related model. This is purely a connection-robustness/observability change — it does not touch the data model this feature would build on.

**Effect on the WebAuthn plan: none of the conclusions below change.** If anything, it reinforces them:
- The team is actively hardening this app for real (multi-)production use (secrets provider, pooling, slow-query monitoring), which is exactly the kind of environment where adding an HTTPS requirement and a new `webauthn_credentials` collection fits naturally.
- A new WebAuthn credentials collection should follow the same pattern already established: read `MONGO_URL`/`DB_NAME` via the shared `create_mongo_client()`/`get_db_name()` (already done automatically since it'd hang off the same `db` object in [server.py:61-62](backend/server.py#L61-L62)), and any of its own tunable knobs (if ever needed) should go through `secrets_provider.get_secret()` for consistency.


## 1. What kind of app this is

- **Not a native mobile app.** No Flutter/React Native/Android/iOS project exists anywhere in this repo. There is no `pubspec.yaml`, no `android/`, no `ios/`, no Gradle files belonging to this project.
- It's a **React SPA (Create React App via CRACO)** at [frontend/](frontend/) served as a **PWA**:
  - [frontend/public/manifest.json](frontend/public/manifest.json) — `display: "standalone"`, has installable icons.
  - [frontend/src/serviceWorkerRegistration.js](frontend/src/serviceWorkerRegistration.js) and [frontend/public/service-worker.js](frontend/public/service-worker.js) exist, so the app can already be "Added to Home Screen" on Android/iOS and opened like a native app.
  - Push notifications are already wired end-to-end ([backend/push_service.py](backend/push_service.py), `/me/push-subscribe`), which confirms the team already treats this as an installed-on-phone PWA, not just a desktop site.
- Backend is **FastAPI + MongoDB** ([backend/server.py](backend/server.py)), with **httpOnly cookie sessions** (opaque session IDs in Mongo — see [backend/session_service.py](backend/session_service.py)), CSRF double-submit cookie ([backend/cookie_auth.py](backend/cookie_auth.py)), and **TOTP MFA for admins only** ([backend/mfa_service.py](backend/mfa_service.py)).
- Current login ([frontend/src/pages/Login.jsx](frontend/src/pages/Login.jsx), `/api/auth/login`) is email + password, with an admin-only MFA step. Employees and counter staff have no MFA today.

**Conclusion: "fingerprint login" here means the browser/OS biometric prompt via the WebAuthn API — not a native SDK call.** This is exactly what iOS Safari / Android Chrome expose to installed PWAs and regular mobile browser tabs alike. It is the correct, standards-based way to do this for a web app; there is no simpler native shortcut available given the current architecture.

## 2. How WebAuthn would actually work here

WebAuthn does **not** transmit a fingerprint anywhere. On enrollment, the phone's secure hardware (Secure Enclave / TEE) generates a public/private key pair; the private key never leaves the device. The server stores only the public key. On login, the server sends a random challenge; the OS asks for the fingerprint/Face ID locally, and if it matches, the phone signs the challenge with the private key. The server verifies the signature. This means:

- It is a **passwordless/second-factor credential per device**, not a global "turn on fingerprint" toggle. Each employee registers each phone once.
- It **requires HTTPS** (or `localhost`) — will not work over plain HTTP, even on an internal LAN IP. Given [backend/.env.example](backend/.env.example) shows `COOKIE_SECURE=false` for local dev, production deployment must be HTTPS with `COOKIE_SECURE=true` for this (and for cookie security generally).
- It's tied to **origin** (the exact domain), so whatever domain employees actually load in production is what gets registered — test carefully if there are multiple environments/domains.
- Works both as an installed PWA and as a plain mobile browser tab; installing to home screen only improves the UX (no address bar, feels native), it's not a requirement for WebAuthn to function.

## 3. What it would take to build (not yet implemented)

### Backend (new work)
- New Mongo collection, e.g. `webauthn_credentials`: `{user_id, credential_id, public_key, sign_count, device_label, created_at}`.
- New endpoints, mirroring the existing `/auth/*` pattern in [backend/server.py](backend/server.py):
  - `POST /auth/webauthn/register/options` — authenticated, generates a registration challenge.
  - `POST /auth/webauthn/register/verify` — authenticated, verifies attestation, stores the credential.
  - `POST /auth/webauthn/login/options` — unauthenticated (given an email), generates an authentication challenge.
  - `POST /auth/webauthn/login/verify` — verifies the assertion, then calls the existing `_establish_session()` (same session/cookie/CSRF plumbing already used by password login — no new session mechanism needed).
- New dependency: a Python WebAuthn library (e.g. `webauthn` or `py_webauthn` — **not currently in** [backend/requirements.txt](backend/requirements.txt)).
- Reuse existing patterns: `rate_limit()` from [backend/rate_limit.py](backend/rate_limit.py) on the login-options/verify endpoints (same as `/auth/login` already does), and `_audit()` logging for enroll/revoke events, consistent with how MFA enrollment is audited today.

### Frontend (new work)
- A "Set up fingerprint sign-in" action (likely in account settings or on first login) calling `navigator.credentials.create(...)` with options from `/auth/webauthn/register/options`.
- On [Login.jsx](frontend/src/pages/Login.jsx), a "Sign in with fingerprint" button (shown only if a credential was previously registered on this device/browser, tracked e.g. via a local flag) calling `navigator.credentials.get(...)`, then posting the assertion to `/auth/webauthn/login/verify`.
- Wire the result into [auth.jsx](frontend/src/lib/auth.jsx) the same way `login()` and `verifyMfa()` already populate `applyAuthPayload()` — no changes needed to session handling itself since the backend still ends in a normal cookie session.

### Not required
- No native app, no app-store distribution, no Capacitor/Cordova wrapper.
- No change to the existing password-based login — it stays as a fallback (lost/new phone, unsupported browser).
- No change to the TOTP MFA flow for admins — WebAuthn would be an additional/alternative factor, not a replacement, unless later decided otherwise.

## 4. Open questions before implementation

1. **Scope**: fingerprint login for all roles (employee/counter/admin), or just employees (since they're the "mostly mobile" group mentioned)?
2. **Replace or supplement password?** Fully passwordless (WebAuthn only) or "password + optional fingerprint shortcut" per device?
3. **Production HTTPS**: is the deployed environment already on HTTPS with `COOKIE_SECURE=true`? If not, that's a prerequisite, not optional.
4. **Fallback UX**: what happens on a new/unregistered device — password login, or admin-assisted re-enrollment?

## 5. Bottom line

Feasible and is the standard approach for this exact situation (PWA, mobile-first, cookie-session backend already in place). It requires genuine backend work (new endpoints, new collection, new dependency) plus a modest frontend addition — not a config flag. Estimate: small-to-medium feature, roughly comparable in size to the existing TOTP MFA feature already in the codebase.
