# Docker (local / single-host)

Full stack — Mongo, backend (FastAPI), frontend (static build + same-origin gateway) — via Compose.

## First-time setup

```bash
cp .env.mongo.example .env.mongo   # edit: set real MONGO_ROOT_PASSWORD / MONGO_APP_PASSWORD
cp .env.app.example .env.app       # edit: set JWT_SECRET, MFA_FERNET_KEY, APP_BASE_URL, CORS_ORIGINS, ...
```

Generate secrets:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

## Run

```bash
docker compose --env-file .env.mongo --env-file .env.app up --build
```

- Frontend: http://localhost:3010
- Backend health: http://localhost:8001/api/health (loopback only; frontend proxies `/api` to it)
- Mongo: 127.0.0.1:27017 (loopback only)

First login: empty DB auto-creates provisional `admin` / `admin` — complete `/setup` with a real email + password on first sign-in.

## Rebuild after code changes

```bash
docker compose --env-file .env.mongo --env-file .env.app up --build backend frontend
```

## Logs / stop

```bash
docker compose --env-file .env.mongo --env-file .env.app logs -f backend
docker compose --env-file .env.mongo --env-file .env.app down          # keeps the mongo volume
```

## Notes

- `ENVIRONMENT=production` in `.env.app` enables the app's own hardening checks (blocks CORS `*`, requires HTTPS `APP_BASE_URL`, requires strong `JWT_SECRET`/`MFA_FERNET_KEY`) — the backend refuses to start if these are missing or weak.
- `APP_BASE_URL` / `CORS_ORIGINS` / `WEBAUTHN_ORIGIN` must match the real HTTPS origin you put this stack behind (see below) — `http://localhost:3010` only works for a local, non-HTTPS trial run and will fail the production config checks.
- Email (SendGrid) and Web Push (VAPID) can be left blank to run without those features; set `SENDGRID_SANDBOX=false` and a real key once ready to send.
- Mongo backup/restore: see [scripts/mongo-restore.md](scripts/mongo-restore.md) and `scripts/mongo-backup.sh` / `.ps1`.
- These images are for a single-host deploy behind your own TLS-terminating reverse proxy (nginx, Caddy, an ALB, etc.) — set `TRUST_PROXY=true` (default here) only when one is actually in front of it, otherwise client IPs used for rate limiting can be spoofed.
- Known gap: the backend runs an in-process scheduler (cutoff/push reminders). Do not scale the `backend` service beyond 1 replica with this Compose file — reminders would fire once per replica.