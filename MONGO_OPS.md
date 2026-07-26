# MongoDB operations (internal ~200 users, low budget)

## Why this shape

This app is an internal meal/attendance tool for roughly 200 people. A Fortune-500 Mongo checklist (Atlas multi-AZ, sharding, Vault, Prometheus, 3-node replica sets) is the wrong spend/complexity bar.

What actually matters here:

1. **Do not leave Mongo open without auth** on a reachable network.
2. **Take nightly dumps** so a disk failure is recoverable.
3. **Explicit client timeouts** so a stuck DB does not hang the API forever.

What we deliberately skip: paid Atlas HA, replica sets, multi-doc transactions, Vault, full APM.

**HA strategy:** single Mongo node + restore from backup (target RPO ~24h, RTO ~30–60 minutes for a practiced restore).

---

## Start Mongo (Docker Compose)

From the repo root (requires Docker Desktop / Docker Engine):

```bash
# Copy and edit passwords before first start
cp .env.mongo.example .env.mongo
# edit MONGO_ROOT_PASSWORD and MONGO_APP_PASSWORD

docker compose --env-file .env.mongo up -d
```

Mongo listens on **127.0.0.1:27017** only (not the whole LAN).

App connection string (also put in `backend/.env` as `MONGO_URL`):

```text
mongodb://meal_app:CHANGE_ME_APP@127.0.0.1:27017/meal_app?authSource=meal_app
```

Init scripts run **only on an empty data volume**. If you already have an unauthenticated local Mongo on the same port, stop it first or change the Compose host port.

---

## Backend client settings

[`backend/mongo_client.py`](backend/mongo_client.py) builds Motor with:

| Setting | Default | Env |
|---------|---------|-----|
| maxPoolSize | 50 | `MONGO_MAX_POOL_SIZE` |
| serverSelectionTimeoutMS | 5000 | `MONGO_SERVER_SELECTION_TIMEOUT_MS` |
| connectTimeoutMS | 10000 | `MONGO_CONNECT_TIMEOUT_MS` |
| socketTimeoutMS | 30000 | `MONGO_SOCKET_TIMEOUT_MS` |
| Slow query warn | 200 ms | `MONGO_SLOW_MS` |

`MONGO_URL` and `DB_NAME` are read through `get_secret` / env (see `secrets_provider.py`).

---

## Nightly backup

Windows (Task Scheduler, daily):

```powershell
powershell -File D:\path\to\Food-Counter-main\scripts\mongo-backup.ps1
```

Linux/macOS (cron):

```bash
0 2 * * * /path/to/Food-Counter-main/scripts/mongo-backup.sh
```

Defaults keep the last **14** dumps under `backups/mongo/`. Prefer a second copy on a NAS/USB if the host disk is the only copy.

---

## Restore drill (do this once on purpose)

1. Stop the API (uvicorn).
2. Optionally snapshot the current volume.
3. Run restore (see [`scripts/mongo-restore.md`](scripts/mongo-restore.md)).
4. Start API; hit `GET /api/health`; log in as admin; spot-check attendance for yesterday.

---

## Password rotation (app user)

```bash
docker compose --env-file .env.mongo exec mongo mongosh -u root -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin
```

Then:

```javascript
use meal_app
db.changeUserPassword("meal_app", "NEW_PASSWORD")
```

Update `MONGO_URL` in `backend/.env` and restart uvicorn.

---

## Health check

`GET /api/health` pings Mongo. Use it from a simple uptime script or load balancer if you have one; no paid monitoring required.
