"""Motor MongoDB client factory for ~200-user single-host deployments."""
from __future__ import annotations

import logging
import os
import time
from typing import Any, Optional

from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.monitoring import CommandListener

from secrets_provider import get_secret

log = logging.getLogger("meal_app.mongo")


class SlowQueryListener(CommandListener):
    """Logs Mongo commands slower than MONGO_SLOW_MS (default 200)."""

    def __init__(self, slow_ms: int) -> None:
        self._slow_ms = slow_ms
        self._started: dict[Any, float] = {}

    def started(self, event) -> None:
        self._started[event.request_id] = time.perf_counter()

    def succeeded(self, event) -> None:
        start = self._started.pop(event.request_id, None)
        if start is None:
            return
        elapsed_ms = (time.perf_counter() - start) * 1000.0
        if elapsed_ms >= self._slow_ms:
            log.warning(
                "slow mongo command %.0fms %s.%s",
                elapsed_ms,
                event.database_name,
                event.command_name,
            )

    def failed(self, event) -> None:
        self._started.pop(event.request_id, None)


def _int_env(name: str, default: int) -> int:
    raw = get_secret(name, os.environ.get(name))
    if raw is None or raw == "":
        return default
    return int(raw)


def get_db_name() -> str:
    """Return the application database name."""
    return get_secret("DB_NAME", os.environ.get("DB_NAME", "meal_app")) or "meal_app"


def create_mongo_client() -> AsyncIOMotorClient:
    """Build a Motor client with pool/timeouts sized for a small internal deploy."""
    uri = get_secret("MONGO_URL", os.environ.get("MONGO_URL"))
    if not uri:
        raise RuntimeError("MONGO_URL is required")
    slow_ms = _int_env("MONGO_SLOW_MS", 200)
    client = AsyncIOMotorClient(
        uri,
        maxPoolSize=_int_env("MONGO_MAX_POOL_SIZE", 50),
        minPoolSize=0,
        serverSelectionTimeoutMS=_int_env("MONGO_SERVER_SELECTION_TIMEOUT_MS", 5000),
        connectTimeoutMS=_int_env("MONGO_CONNECT_TIMEOUT_MS", 10000),
        socketTimeoutMS=_int_env("MONGO_SOCKET_TIMEOUT_MS", 30000),
        retryWrites=True,
        retryReads=True,
        event_listeners=[SlowQueryListener(slow_ms)],
    )
    return client
