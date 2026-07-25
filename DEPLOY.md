# Emergent / production go-live

## Host secrets (set once in Emergent Deploy)

These never appear in the Admin Settings UI:

- `ENVIRONMENT=production`
- `MONGO_URL` / `DB_NAME`
- `JWT_SECRET`, `QR_SECRET` (fresh per environment)
- `APP_BASE_URL` and `CORS_ORIGINS` — same live `https://` origin, no trailing slash
- `COOKIE_SECURE=true`, `TRUST_PROXY=true`
- Optional: `SESSION_TTL_MINUTES` (cookie max-age follows this)

Health check path: `GET /api/health` (or `/api/`).

## First login

1. Empty DB creates provisional `admin` / `admin`.
2. Sign in → complete `/setup` with a real email + strong password.
3. Incomplete setup is cleared on backend restart.

## Product settings (Admin → Settings)

Configure without editing Emergent env after host secrets are set:

1. **Email** — SendGrid API key, FROM name/email, sandbox off for real delivery; use **Send test**.
2. **Push** — Generate VAPID keys (or paste), subject `mailto:…`, reminder lead minutes.
3. **Organization** — business timezone (IANA).
4. **Security** — enable passkeys only after HTTPS host is final (RP ID/origin derive from `APP_BASE_URL` unless `WEBAUTHN_*` env overrides).

Keys are stored encrypted in Mongo (`app_settings`). The API returns only `configured` + last-4 masks.

## Passkeys checklist

1. Live HTTPS `APP_BASE_URL` / `CORS_ORIGINS` match.
2. Admin enables passkeys in Settings.
3. User enrolls under Passkeys (or post-login banner).
4. Next visit: password login once → passkey button appears for that email hint.

## Backups

Use your Mongo host / Atlas backup. Compose backup scripts in this repo are local-dev only.

## Optional env fallbacks

Until an admin saves Settings, email/push/timezone/passkeys still read from env (`SENDGRID_*`, `VAPID_*`, `BUSINESS_TZ`, `WEBAUTHN_ENABLED`). DB overrides take effect immediately (no restart).
