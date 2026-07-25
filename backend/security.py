"""JWT, password hashing, and QR token helpers."""
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from passlib.context import CryptContext

ALGO = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 12  # 12 hours
QR_TOKEN_EXPIRE_MINUTES = 60 * 24  # 24 hours
MIN_PASSWORD_LENGTH = 8

# Known insecure defaults that must never be used outside explicit local dev.
_INSECURE_JWT_SECRET = "dev-secret"
_INSECURE_QR_SECRET = "qr-dev-secret"


def _load_secret(name: str, insecure_default: str) -> str:
    """Load a required signing secret, failing fast on missing/insecure values.

    Set ALLOW_INSECURE_SECRETS=true to permit the known dev defaults locally.
    """
    value = os.environ.get(name, "").strip()
    allow_insecure = os.environ.get("ALLOW_INSECURE_SECRETS", "").lower() == "true"
    if allow_insecure:
        return value or insecure_default
    if not value:
        raise RuntimeError(
            f"{name} is not set. Generate a strong random secret "
            f"(e.g. `python -c \"import secrets; print(secrets.token_urlsafe(48))\"`) "
            f"and set it in the environment. For local dev only, set ALLOW_INSECURE_SECRETS=true."
        )
    if value in (_INSECURE_JWT_SECRET, _INSECURE_QR_SECRET):
        raise RuntimeError(
            f"{name} is set to a known insecure default. Use a unique strong secret per environment."
        )
    if len(value) < 16:
        raise RuntimeError(f"{name} is too short; use at least 16 characters of entropy.")
    return value


JWT_SECRET = _load_secret("JWT_SECRET", _INSECURE_JWT_SECRET)
QR_SECRET = _load_secret("QR_SECRET", _INSECURE_QR_SECRET)

pwd_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(pw: str) -> str:
    return pwd_ctx.hash(pw)


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return pwd_ctx.verify(pw, hashed)
    except Exception:
        return False


def create_access_token(sub: str, role: str, extra: Optional[dict] = None) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": sub,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)).timestamp()),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGO)


def decode_access_token(token: str) -> dict:
    return jwt.decode(token, JWT_SECRET, algorithms=[ALGO])


def create_qr_token(employee_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": employee_id,
        "typ": "qr",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=QR_TOKEN_EXPIRE_MINUTES)).timestamp()),
    }
    return jwt.encode(payload, QR_SECRET, algorithm=ALGO)


def decode_qr_token(token: str) -> dict:
    return jwt.decode(token, QR_SECRET, algorithms=[ALGO])


def create_reset_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "typ": "reset",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=2)).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGO)


def decode_reset_token(token: str) -> dict:
    return jwt.decode(token, JWT_SECRET, algorithms=[ALGO])
