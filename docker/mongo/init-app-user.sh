#!/usr/bin/env bash
# Runs once on first empty data volume (Mongo docker-entrypoint-initdb.d).
set -euo pipefail

mongosh --quiet \
  -u "${MONGO_INITDB_ROOT_USERNAME}" \
  -p "${MONGO_INITDB_ROOT_PASSWORD}" \
  --authenticationDatabase admin <<EOF
const dbName = "${MONGO_DB_NAME}";
const appUser = "${MONGO_APP_USERNAME}";
const appPwd = "${MONGO_APP_PASSWORD}";
const appDb = db.getSiblingDB(dbName);
if (appDb.getUser(appUser)) {
  print("app user already exists: " + appUser);
} else {
  appDb.createUser({
    user: appUser,
    pwd: appPwd,
    roles: [{ role: "readWrite", db: dbName }],
  });
  print("created app user: " + appUser + " on " + dbName);
}
EOF
