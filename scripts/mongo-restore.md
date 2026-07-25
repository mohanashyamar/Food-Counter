# Mongo restore (meal_app)

Target RPO for this internal app: about **24 hours** (nightly dump).  
Target RTO: **30–60 minutes** once you have practiced the steps below.

## Prerequisites

- MongoDB Database Tools (`mongorestore`) on PATH, or run via `docker compose exec`.
- A dump folder produced by `scripts/mongo-backup.ps1` / `mongo-backup.sh`, e.g. `backups/mongo/20260724T020000Z/meal_app`.
- API stopped (uvicorn) so nothing writes mid-restore.

## Restore with mongorestore (host tools)

```powershell
# PowerShell — replace STAMP and password
$env:MONGO_URL = "mongodb://meal_app:YOUR_APP_PASSWORD@127.0.0.1:27017/meal_app?authSource=meal_app"
mongorestore --uri=$env:MONGO_URL --drop --db=meal_app .\backups\mongo\STAMP\meal_app
```

```bash
# bash
export MONGO_URL='mongodb://meal_app:YOUR_APP_PASSWORD@127.0.0.1:27017/meal_app?authSource=meal_app'
mongorestore --uri="$MONGO_URL" --drop --db=meal_app ./backups/mongo/STAMP/meal_app
```

`--drop` replaces existing collections in `meal_app`. Omit it only if you know you want a merge.

## Restore via Docker (if tools are not installed on the host)

```bash
docker compose --env-file .env.mongo cp ./backups/mongo/STAMP/meal_app mongo:/tmp/meal_app_restore
docker compose --env-file .env.mongo exec mongo mongorestore \
  -u meal_app -p "$MONGO_APP_PASSWORD" --authenticationDatabase meal_app \
  --drop --db meal_app /tmp/meal_app_restore
```

## After restore

1. Start uvicorn again.
2. `GET http://localhost:8001/api/health` → `db: up`.
3. Admin login; spot-check yesterday’s attendance / a known employee.

## First-time drill

Run a backup, restore into a scratch DB name (or a throwaway Compose volume), confirm data, then document how long it took for your host. See also [MONGO_OPS.md](../MONGO_OPS.md).
