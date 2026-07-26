"""JWT and password hashing helpers."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from passlib.context import CryptContext

ALGO = "HS256"
MIN_PASSWORD_LENGTH = 8

# Known insecure defaults that must never be used outside explicit local dev.
_INSECURE_JWT_SECRET = "dev-secret"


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
    if value in (_INSECURE_JWT_SECRET,):
        raise RuntimeError(
            f"{name} is set to a known insecure default. Use a unique strong secret per environment."
        )
    if len(value) < 16:
        raise RuntimeError(f"{name} is too short; use at least 16 characters of entropy.")
    return value


JWT_SECRET = _load_secret("JWT_SECRET", _INSECURE_JWT_SECRET)

pwd_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(pw: str) -> str:
    return pwd_ctx.hash(pw)


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return pwd_ctx.verify(pw, hashed)
    except Exception:
        return False


def create_reset_token(user_id: str) -> tuple[str, str]:
    """Return (jwt, jti). Caller must persist jti for single-use enforcement."""
    now = datetime.now(timezone.utc)
    jti = str(uuid.uuid4())
    payload = {
        "sub": user_id,
        "typ": "reset",
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=2)).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGO), jti


def create_mfa_reset_token(user_id: str) -> tuple[str, str]:
    """Return (jwt, jti) for admin authenticator reset (email recovery)."""
    now = datetime.now(timezone.utc)
    jti = str(uuid.uuid4())
    payload = {
        "sub": user_id,
        "typ": "mfa_reset",
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=2)).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGO), jti


def decode_reset_token(token: str) -> dict:
    return jwt.decode(token, JWT_SECRET, algorithms=[ALGO])
