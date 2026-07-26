"""Admin TOTP MFA helpers (pyotp + Fernet-encrypted secrets)."""
from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import os
import secrets
from typing import List, Tuple

import pyotp
from cryptography.fernet import Fernet, InvalidToken

from secrets_provider import get_secret

RECOVERY_CODE_COUNT = 8
ISSUER = "MealRegister"
log = logging.getLogger("mfa_service")


def _fernet() -> Fernet:
    raw = (get_secret("MFA_FERNET_KEY") or "").strip()
    if not raw:
        if os.environ.get("ENVIRONMENT", "development").lower() == "production":
            raise RuntimeError(
                "MFA_FERNET_KEY must be set in production "
                "(independent of JWT_SECRET). Generate with: "
                'python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
        raw = (get_secret("JWT_SECRET") or os.environ.get("JWT_SECRET", "")).strip()
        if raw:
            log.warning(
                "MFA_FERNET_KEY unset; deriving at-rest encryption key from JWT_SECRET. "
                "Set MFA_FERNET_KEY to an independent secret before production."
            )
    if not raw:
        raise RuntimeError("MFA_FERNET_KEY (or JWT_SECRET in non-production) is required")
    digest = hashlib.sha256(raw.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def encrypt_secret(secret: str) -> str:
    return _fernet().encrypt(secret.encode()).decode()


def decrypt_secret(encrypted: str) -> str:
    if not encrypted:
        return ""
    try:
        return _fernet().decrypt(encrypted.encode()).decode()
    except InvalidToken:
        return ""


def provisioning_uri(secret: str, account_name: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=account_name, issuer_name=ISSUER)


def verify_totp(secret: str, code: str) -> bool:
    if not secret or not code:
        return False
    return bool(pyotp.TOTP(secret).verify(code.strip(), valid_window=1))


def _hash_recovery(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def generate_recovery_codes() -> Tuple[List[str], List[str]]:
    plain = [secrets.token_hex(4) for _ in range(RECOVERY_CODE_COUNT)]
    hashes = [_hash_recovery(c) for c in plain]
    return plain, hashes


def consume_recovery_code(hashes: List[str], code: str) -> int | None:
    """Return index of matching recovery code hash, or None."""
    target = _hash_recovery(code.strip().lower())
    for i, h in enumerate(hashes):
        if hmac.compare_digest(h, target):
            return i
    # Also try original casing hash for codes stored as hex.
    target2 = _hash_recovery(code.strip())
    for i, h in enumerate(hashes):
        if hmac.compare_digest(h, target2):
            return i
    return None
