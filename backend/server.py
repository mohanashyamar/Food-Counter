"""Meal Registration & Headcount App - FastAPI backend.

All endpoints are mounted under /api and enforce role-based access.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import logging
import os
import re
import secrets
import string
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import List, Optional
from zoneinfo import ZoneInfo

import jwt
from dotenv import load_dotenv

ROOT = Path(__file__).parent
load_dotenv(ROOT / ".env")

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import (APIRouter, BackgroundTasks, Depends, FastAPI, File,
                     HTTPException, Query, Request, Response, UploadFile)
from fastapi.concurrency import run_in_threadpool
from openpyxl import load_workbook
from pydantic import ValidationError
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse

from bootstrap_admin import ensure_provisional_admin
from cookie_auth import (UNSAFE_METHODS, clear_session_cookies, csrf_header_matches,
                         new_csrf_token, read_session_id, set_session_cookies)
from email_service import (
    send_late_arrival_request,
    send_mfa_reset_email,
    send_reset_email,
    send_temp_password_email,
    send_test_email,
)
import mfa_service
from models import (AdminSettingsPatchIn, AdminTestEmailIn, AttendanceCutoffUpdate,
                    AttendanceDayStatus, AdminAttendanceOverrideIn, BulkAttendanceIn, ChangePasswordIn, CheckInResult,
                    CompleteSetupIn, EmployeeIn, EmployeePatch, FirstLoginIn,
                    ForgotPasswordIn, HolidayIn, LateArrivalDecideIn, LateArrivalRequestIn,
                    LateArrivalRequestOut, LoginIn, ManualCheckInIn,
                    MealTypeOut, MfaCodeIn, PublicUserOut, PushSubscriptionIn, ResetMfaIn,
                    ResetPasswordIn, SelfCollectIn, TokenOut, WalkInIn, WebAuthnLoginOptionsIn,
                    WebAuthnLoginVerifyIn, WebAuthnRegisterVerifyIn)
from mongo_client import create_mongo_client, get_db_name
from production_config import assert_production_config
from push_service import push_configured, send_push, vapid_public_key
from rate_limit import configure as configure_rate_limit, rate_limit
from reports import generate_excel, generate_pdf
from secrets_provider import get_secret
from security import (MIN_PASSWORD_LENGTH, create_mfa_reset_token, create_reset_token,
                      decode_reset_token, hash_password, verify_password)
from security_headers import SecurityHeadersMiddleware
import session_service
import settings_service
import webauthn_service

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
log = logging.getLogger("meal_app")

# ---------------- Mongo ----------------
mongo_client = create_mongo_client()
db = mongo_client[get_db_name()]

users_col = db.users
regs_col = db.registrations  # legacy per-meal registrations (retained for historical reads)
attendance_col = db.attendance  # daily in/out declarations
checkins_col = db.checkins
late_arrival_requests_col = db.late_arrival_requests
holidays_col = db.holidays
config_col = db.meal_config  # single doc: attendance cutoff + meal labels
audit_col = db.audit_logs
password_resets_col = db.password_resets  # single-use reset token jti tracking
emails_col = db.email_log  # persistent record of email attempts
push_subs_col = db.push_subscriptions
reminders_sent_col = db.reminders_sent  # dedup marker: one row per (date, meal) reminder batch
sessions_col = db.sessions
webauthn_credentials_col = db.webauthn_credentials
webauthn_challenges_col = db.webauthn_challenges
app_settings_col = db.app_settings
rate_limit_hits_col = db.rate_limit_hits
session_service.init_sessions(sessions_col)
webauthn_service.init_webauthn(webauthn_credentials_col, webauthn_challenges_col)
settings_service.init_settings(app_settings_col)
configure_rate_limit(rate_limit_hits_col)

EMAIL_LOG_TTL_SECONDS = 60 * 60 * 24 * 90  # 90 days
_SCHEDULER_TZ = ZoneInfo(os.environ.get("BUSINESS_TZ", "Asia/Kolkata"))
scheduler = AsyncIOScheduler(timezone=_SCHEDULER_TZ)

MEALS = [
    {"key": "breakfast", "name": "Breakfast", "default_cutoff": "08:00"},
    {"key": "lunch", "name": "Lunch", "default_cutoff": "10:30"},
    {"key": "snacks", "name": "Evening Snacks", "default_cutoff": "15:00"},
]
MEAL_KEYS = {m["key"] for m in MEALS}
MEAL_NAME = {m["key"]: m["name"] for m in MEALS}
# Single daily cutoff for the "in office" attendance declaration.
DEFAULT_ATTENDANCE_CUTOFF = "08:00"
# Sentinel meal key used to dedupe the once-per-day attendance reminder batch.
ATTENDANCE_REMINDER_KEY = "__attendance__"

app = FastAPI(title="Meal Register API")
api = APIRouter(prefix="/api")


# ---------------- Helpers ----------------
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _business_tz() -> ZoneInfo:
    """Effective business timezone (DB settings override env)."""
    try:
        return ZoneInfo(settings_service.get().business_tz)
    except Exception:
        return ZoneInfo("Asia/Kolkata")


def _now_business() -> datetime:
    """Current time in the configured business timezone (for cutoff rules)."""
    return datetime.now(_business_tz())


def _today_iso() -> str:
    return _now_business().date().isoformat()


def _validate_password(pw: str) -> None:
    if len(pw) < MIN_PASSWORD_LENGTH:
        raise HTTPException(400, f"Password must be at least {MIN_PASSWORD_LENGTH} characters")
    if pw.isalpha() or pw.isdigit():
        raise HTTPException(400, "Password must include both letters and numbers")


def _iso(d: datetime) -> str:
    if isinstance(d, str):
        return d
    return d.astimezone(timezone.utc).isoformat()


def _serialize(doc: dict) -> dict:
    """Convert a Mongo doc to JSON-safe primitives."""
    if not doc:
        return doc
    doc = {k: v for k, v in doc.items() if k != "_id"}
    for k, v in list(doc.items()):
        if isinstance(v, datetime):
            doc[k] = _iso(v)
    return doc


def _random_password(n: int = 10) -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(n))


async def _get_meal_config() -> dict:
    doc = await config_col.find_one({"_id": "singleton"})
    if not doc:
        doc = {
            "_id": "singleton",
            "cutoffs": {m["key"]: m["default_cutoff"] for m in MEALS},
            "attendance_cutoff": DEFAULT_ATTENDANCE_CUTOFF,
        }
        await config_col.insert_one(doc)
        return doc
    if not doc.get("attendance_cutoff"):
        doc["attendance_cutoff"] = DEFAULT_ATTENDANCE_CUTOFF
        await config_col.update_one({"_id": "singleton"}, {"$set": {"attendance_cutoff": DEFAULT_ATTENDANCE_CUTOFF}})
    return doc


def _parse_hhmm(hhmm: str) -> time:
    hh, mm = hhmm.split(":")
    return time(int(hh), int(mm))


async def _get_attendance_cutoff_str() -> str:
    cfg = await _get_meal_config()
    return cfg.get("attendance_cutoff", DEFAULT_ATTENDANCE_CUTOFF)


async def _get_attendance_cutoff() -> time:
    return _parse_hhmm(await _get_attendance_cutoff_str())


async def _is_holiday(d: str) -> Optional[dict]:
    return await holidays_col.find_one({"date": d}, {"_id": 0})


async def _audit(action: str, actor_id: str, entity: str, meta: Optional[dict] = None):
    prev = await audit_col.find_one(sort=[("ts", -1)], projection={"entry_hash": 1})
    prev_hash = (prev or {}).get("entry_hash") or ("0" * 64)
    payload = {
        "action": action,
        "actor_id": actor_id,
        "entity": entity,
        "meta": meta or {},
        "ts": _iso(_now()),
        "prev_hash": prev_hash,
    }
    canonical = json.dumps(payload, sort_keys=True, default=str)
    entry_hash = hashlib.sha256(f"{prev_hash}:{canonical}".encode()).hexdigest()
    payload["entry_hash"] = entry_hash
    payload["id"] = secrets.token_hex(8)
    await audit_col.insert_one(payload)


def _paginate(response: Response, total: int, offset: int, limit: int) -> None:
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Has-More"] = "true" if offset + limit < total else "false"


async def _dispatch_email(send_fn, *args) -> None:
    """Send an email off the request path and persist the attempt record.

    ``send_fn`` is a blocking SendGrid helper, so it runs in a threadpool to
    avoid blocking the event loop.
    """
    try:
        record = await run_in_threadpool(send_fn, *args)
    except Exception:
        log.exception("email send task crashed for %s", getattr(send_fn, "__name__", send_fn))
        return
    now = _now()
    record["id"] = secrets.token_hex(8)
    record["ts"] = _iso(now)
    record["created_at"] = now
    try:
        await emails_col.insert_one(record)
    except PyMongoError:
        log.exception("failed to persist email log record")


# ---------------- Auth deps ----------------
async def require_csrf(request: Request) -> None:
    if request.method in UNSAFE_METHODS:
        # Login/forgot/reset establish or don't require a prior CSRF cookie.
        path = request.url.path
        exempt = (
            path.endswith("/auth/login")
            or path.endswith("/auth/first-login")
            or path.endswith("/auth/forgot-password")
            or path.endswith("/auth/forgot-mfa")
            or path.endswith("/auth/reset-password")
            or path.endswith("/auth/reset-mfa")
            or path.endswith("/auth/webauthn/login/options")
            or path.endswith("/auth/webauthn/login/verify")
        )
        if exempt:
            return
        if not csrf_header_matches(request):
            raise HTTPException(403, "CSRF validation failed")


async def current_user(request: Request, _csrf: None = Depends(require_csrf)) -> dict:
    session_id = read_session_id(request)
    if not session_id:
        raise HTTPException(401, "Not authenticated")
    session = await session_service.touch_session(session_id)
    if not session:
        raise HTTPException(401, "Session expired or revoked")
    user = await users_col.find_one({"id": session["user_id"]})
    if not user:
        raise HTTPException(401, "User not found")
    if user.get("status") == "inactive":
        raise HTTPException(403, "Account inactive")
    user["_session_id"] = session_id
    user["_mfa_verified"] = bool(session.get("mfa_verified"))
    return user


async def _establish_session(response: Response, user: dict, *, mfa_verified: bool = False) -> TokenOut:
    session = await session_service.create_session(
        user["id"], role=user["role"], mfa_verified=mfa_verified,
    )
    csrf = new_csrf_token()
    set_session_cookies(response, session["id"], csrf)
    is_admin = user.get("role") == "admin"
    setup_pending = bool(user.get("must_complete_setup"))
    mfa_on = bool(user.get("mfa_enabled"))
    secret_readable = (
        bool(mfa_service.decrypt_secret(user.get("mfa_secret_enc") or "")) if mfa_on else False
    )
    # Undecryptable secret (key rotation) forces re-enrollment rather than a stuck verify loop.
    mfa_required = is_admin and mfa_on and secret_readable and not mfa_verified and not setup_pending
    mfa_enrollment_required = is_admin and (not mfa_on or not secret_readable) and not setup_pending
    return TokenOut(
        role=user["role"],
        name=user["name"],
        id=user["id"],
        must_reset_password=not user.get("password_set", False) and not setup_pending,
        must_complete_setup=setup_pending,
        mfa_required=mfa_required,
        mfa_enrollment_required=mfa_enrollment_required,
    )


def _session_mfa_ok(user: dict) -> bool:
    """Whether a new session may start as MFA-verified for this user."""
    return not (
        user.get("role") == "admin"
        and user.get("mfa_enabled")
        and not user.get("must_complete_setup")
    )


def _admin_mfa_secret_readable(user: dict) -> bool:
    if not user.get("mfa_enabled"):
        return False
    return bool(mfa_service.decrypt_secret(user.get("mfa_secret_enc") or ""))


def _enforce_admin_mfa(user: dict) -> None:
    """Raise if an admin has not completed MFA enrollment + verification."""
    if user.get("role") != "admin":
        return
    if user.get("must_complete_setup"):
        raise HTTPException(403, "Complete first-time setup first")
    if not user.get("mfa_enabled") or not _admin_mfa_secret_readable(user):
        raise HTTPException(403, "MFA enrollment required")
    if not user.get("_mfa_verified"):
        raise HTTPException(403, "MFA verification required")


def require_roles(*roles: str):
    async def _dep(user=Depends(current_user)):
        if user.get("must_complete_setup"):
            raise HTTPException(403, "Complete first-time setup first")
        if user.get("role") not in roles:
            raise HTTPException(403, f"Requires role: {' or '.join(roles)}")
        _enforce_admin_mfa(user)
        return user
    return _dep


def require_roles_pre_mfa(*roles: str):
    """Role gate that allows MFA challenge endpoints before mfa_verified."""
    async def _dep(user=Depends(current_user)):
        if user.get("must_complete_setup"):
            raise HTTPException(403, "Complete first-time setup first")
        if user.get("role") not in roles:
            raise HTTPException(403, f"Requires role: {' or '.join(roles)}")
        return user
    return _dep


async def require_admin_mfa_if_admin(user=Depends(current_user)):
    """For shared employee routes: admins must satisfy MFA before mutations."""
    _enforce_admin_mfa(user)
    return user


# ---------------- Startup / seed ----------------
@app.on_event("startup")
async def _startup():
    assert_production_config()
    await users_col.create_index("email", unique=True)
    await users_col.create_index("id", unique=True)
    await users_col.create_index("employee_code", unique=True)
    await sessions_col.create_index("id", unique=True)
    await sessions_col.create_index("user_id")
    await sessions_col.create_index("expires_at", expireAfterSeconds=0)
    await webauthn_credentials_col.create_index(
        "credential_id",
        unique=True,
        partialFilterExpression={"revoked_at": None},
        name="uniq_active_webauthn_credential",
    )
    await webauthn_credentials_col.create_index("user_id")
    await webauthn_challenges_col.create_index("id", unique=True)
    await webauthn_challenges_col.create_index("expires_at", expireAfterSeconds=0)
    await _ensure_active_reg_index()
    await regs_col.create_index([("date", 1), ("meal", 1)])
    await attendance_col.create_index([("employee_id", 1), ("date", 1)], unique=True)
    await attendance_col.create_index([("date", 1), ("status", 1)])
    await checkins_col.create_index([("employee_id", 1), ("date", 1), ("meal", 1)], unique=True)
    await late_arrival_requests_col.create_index([("employee_id", 1), ("date", 1)], unique=True)
    await late_arrival_requests_col.create_index([("date", 1), ("status", 1)])
    await holidays_col.create_index("date", unique=True)
    await emails_col.create_index("created_at", expireAfterSeconds=EMAIL_LOG_TTL_SECONDS)
    # Scrub legacy email-log rows that stored reset tokens / temp passwords in html.
    await emails_col.update_many(
        {
            "$or": [
                {"kind": {"$in": ["temp_password", "password_reset", "mfa_reset"]}},
                {"subject": "Reset your Meal Register password"},
                {"subject": "Welcome to Meal Register \u2014 your temporary password"},
            ],
            "html": {"$ne": None},
        },
        {"$set": {"html": None, "html_redacted": True}},
    )
    await password_resets_col.create_index("jti", unique=True, sparse=True)
    await password_resets_col.create_index(
        "created_at", expireAfterSeconds=60 * 60 * 48
    )
    await rate_limit_hits_col.create_index("expires_at", expireAfterSeconds=0)
    await push_subs_col.create_index("endpoint", unique=True)
    await push_subs_col.create_index("employee_id")
    await reminders_sent_col.create_index([("date", 1), ("meal", 1)], unique=True)
    await reminders_sent_col.create_index("sent_at", expireAfterSeconds=60 * 60 * 24 * 7)
    await _get_meal_config()
    await settings_service.refresh_cache()
    await _seed_demo()
    await ensure_provisional_admin(
        users_col,
        now_iso=lambda: _iso(_now()),
        sessions_col=sessions_col,
    )
    scheduler.add_job(
        _send_cutoff_reminders, "interval", minutes=5,
        id="cutoff_reminders", coalesce=True, max_instances=1, misfire_grace_time=60,
    )
    scheduler.start()
    cfg = settings_service.get()
    if cfg.push_reminders_enabled and not push_configured():
        log.warning("Push reminders enabled but VAPID keys are not configured")


async def _ensure_active_reg_index():
    """Enforce at most one active registration per (employee, date, meal).

    Cleans up any pre-existing duplicate active rows, then replaces the legacy
    non-unique index with a partial unique index scoped to active documents.
    """
    await _dedup_active_registrations()
    try:
        await regs_col.drop_index("employee_id_1_date_1_meal_1")
    except PyMongoError:
        pass
    await regs_col.create_index(
        [("employee_id", 1), ("date", 1), ("meal", 1)],
        unique=True,
        partialFilterExpression={"status": "active"},
        name="uniq_active_reg",
    )


async def _dedup_active_registrations():
    pipeline = [
        {"$match": {"status": "active"}},
        {"$group": {
            "_id": {"e": "$employee_id", "d": "$date", "m": "$meal"},
            "ids": {"$push": "$id"},
            "count": {"$sum": 1},
        }},
        {"$match": {"count": {"$gt": 1}}},
    ]
    async for group in regs_col.aggregate(pipeline):
        keep = group["ids"][0]
        drop = [i for i in group["ids"] if i != keep]
        await regs_col.update_many(
            {"id": {"$in": drop}},
            {"$set": {"status": "cancelled", "cancelled_at": _iso(_now())}},
        )
        log.warning("Deduped %d duplicate active registrations for %s", len(drop), group["_id"])


async def _seed_demo():
    """Seed demo admin, counter, 5 employees on an empty DB (gated by SEED_DEMO_DATA)."""
    environment = os.environ.get("ENVIRONMENT", "development").lower()
    if environment == "production":
        if os.environ.get("SEED_DEMO_DATA", "false").lower() == "true":
            log.error("SEED_DEMO_DATA is ignored when ENVIRONMENT=production")
        return
    if os.environ.get("SEED_DEMO_DATA", "false").lower() != "true":
        return
    count = await users_col.count_documents({})
    if count > 0:
        return
    log.info("Seeding demo accounts...")
    demo = [
        ("admin", "admin@demo.com", "Admin Demo", "ADM001", "Facilities", "Admin@123", True),
        ("counter", "counter@demo.com", "Counter Demo", "CNT001", "Facilities", "Counter@123", True),
        ("employee", "alice@demo.com", "Alice Sharma", "E001", "Engineering", "Emp@12345", True),
        ("employee", "bob@demo.com", "Bob Patel", "E002", "Sales", "Emp@12345", True),
        ("employee", "carol@demo.com", "Carol Menon", "E003", "HR", "Emp@12345", True),
        ("employee", "david@demo.com", "David Kumar", "E004", "Engineering", "Emp@12345", True),
        ("employee", "eve@demo.com", "Eve Reddy", "E005", "Finance", "Emp@12345", True),
    ]
    for role, email, name, code, dept, pw, pw_set in demo:
        uid = secrets.token_hex(8)
        await users_col.insert_one({
            "id": uid,
            "email": email,
            "name": name,
            "employee_code": code,
            "department": dept,
            "phone": "",
            "role": role,
            "status": "active",
            "password_hash": hash_password(pw),
            "password_set": pw_set,
            "temp_password": None,
            "token_version": 0,
            "created_at": _iso(_now()),
        })
    log.info("Seed complete.")


# ---------------- Auth endpoints ----------------
@api.post("/auth/login", response_model=TokenOut, dependencies=[Depends(rate_limit("login"))])
async def login(body: LoginIn, response: Response):
    u = await users_col.find_one({"email": body.email.strip().lower()})
    if not u:
        raise HTTPException(401, "Invalid credentials")
    if u.get("status") == "inactive":
        raise HTTPException(403, "Account inactive")
    hashed = u.get("password_hash")
    if not (hashed and verify_password(body.password, hashed)):
        raise HTTPException(401, "Invalid credentials")
    # Admin with MFA enabled gets a session that still requires MFA challenge.
    return await _establish_session(response, u, mfa_verified=_session_mfa_ok(u))


@api.post(
    "/auth/complete-setup",
    response_model=TokenOut,
    dependencies=[Depends(require_csrf), Depends(rate_limit("complete-setup"))],
)
async def complete_setup(body: CompleteSetupIn, response: Response, user=Depends(current_user)):
    """Finish provisional admin bootstrap: set real email + password (atomic)."""
    if not user.get("must_complete_setup"):
        raise HTTPException(400, "First-time setup is not required for this account")
    email = str(body.email).strip().lower()
    if email == "admin":
        raise HTTPException(400, "Choose a real email address")
    existing = await users_col.find_one({"email": email, "id": {"$ne": user["id"]}})
    if existing:
        raise HTTPException(400, "Email already exists")
    _validate_password(body.new_password)
    name = (body.name or "").strip() or user.get("name") or "Site Admin"
    updated = await users_col.find_one_and_update(
        {"id": user["id"], "must_complete_setup": True},
        {
            "$set": {
                "email": email,
                "name": name,
                "password_hash": hash_password(body.new_password),
                "password_set": True,
                "must_complete_setup": False,
                "temp_password": None,
            },
            "$inc": {"token_version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(409, "Setup was reset — sign in with admin / admin and try again")
    await session_service.revoke_all_user_sessions(user["id"])
    await _audit("complete_setup", updated["id"], f"email:{email}")
    return await _establish_session(response, updated, mfa_verified=True)


@api.post("/auth/first-login", response_model=TokenOut, dependencies=[Depends(rate_limit("first-login"))])
async def first_login(body: FirstLoginIn, response: Response):
    u = await users_col.find_one({"email": body.email.lower()})
    if not u:
        raise HTTPException(401, "Invalid credentials")
    if not verify_password(body.temp_password, u.get("password_hash", "")):
        raise HTTPException(401, "Invalid temporary password")
    _validate_password(body.new_password)
    u = await _set_password(u["id"], body.new_password)
    return await _establish_session(response, u, mfa_verified=_session_mfa_ok(u))


@api.post(
    "/auth/change-password",
    dependencies=[Depends(rate_limit("change-password"))],
)
async def change_password(
    body: ChangePasswordIn,
    response: Response,
    user=Depends(require_admin_mfa_if_admin),
):
    if not verify_password(body.old_password, user.get("password_hash", "")):
        raise HTTPException(401, "Old password is incorrect")
    _validate_password(body.new_password)
    updated = await _set_password(user["id"], body.new_password)
    return await _establish_session(response, updated, mfa_verified=_session_mfa_ok(updated))


@api.post("/auth/forgot-password", dependencies=[Depends(rate_limit("forgot-password"))])
async def forgot_password(body: ForgotPasswordIn, background: BackgroundTasks):
    u = await users_col.find_one({"email": body.email.lower()})
    if u:
        token, jti = create_reset_token(u["id"])
        link = f"{get_secret('APP_BASE_URL', os.environ.get('APP_BASE_URL'))}/reset-password?token={token}"
        background.add_task(_dispatch_email, send_reset_email, u["email"], u["name"], link)
        now = _now()
        await password_resets_col.update_many(
            {
                "user_id": u["id"],
                "used": {"$ne": True},
                "$or": [{"purpose": "password_reset"}, {"purpose": {"$exists": False}}],
            },
            {"$set": {"used": True, "invalidated_at": _iso(now)}},
        )
        await password_resets_col.insert_one(
            {
                "jti": jti,
                "user_id": u["id"],
                "purpose": "password_reset",
                "used": False,
                "created_at": now,
            }
        )
    return {"ok": True}


async def _consume_reset_jti(jti: str, *, purpose: str = "password_reset"):
    """Atomically mark a reset-token jti as used. Returns the doc or None if already used."""
    if purpose == "password_reset":
        filt = {
            "jti": jti,
            "used": {"$ne": True},
            "$or": [{"purpose": "password_reset"}, {"purpose": {"$exists": False}}],
        }
    else:
        filt = {"jti": jti, "used": {"$ne": True}, "purpose": purpose}
    return await password_resets_col.find_one_and_update(
        filt,
        {"$set": {"used": True, "used_at": _iso(_now())}},
        return_document=ReturnDocument.AFTER,
    )


@api.post("/auth/reset-password", response_model=TokenOut, dependencies=[Depends(rate_limit("reset-password"))])
async def reset_password(body: ResetPasswordIn, response: Response):
    try:
        payload = decode_reset_token(body.token)
    except jwt.PyJWTError:
        raise HTTPException(400, "Invalid or expired token")
    if payload.get("typ") != "reset" or not payload.get("jti"):
        raise HTTPException(400, "Invalid or expired token")
    consumed = await _consume_reset_jti(payload["jti"], purpose="password_reset")
    if not consumed:
        raise HTTPException(400, "Invalid or expired token")
    u = await users_col.find_one({"id": payload["sub"]})
    if not u:
        raise HTTPException(404, "User not found")
    _validate_password(body.new_password)
    u = await _set_password(u["id"], body.new_password)
    return await _establish_session(response, u, mfa_verified=_session_mfa_ok(u))


@api.post("/auth/forgot-mfa", dependencies=[Depends(rate_limit("forgot-mfa"))])
async def forgot_mfa(body: ForgotPasswordIn, background: BackgroundTasks):
    """Email an MFA reset link for admins who lost their authenticator."""
    u = await users_col.find_one({"email": body.email.lower()})
    if u and u.get("role") == "admin" and u.get("mfa_enabled") and not u.get("must_complete_setup"):
        token, jti = create_mfa_reset_token(u["id"])
        link = f"{get_secret('APP_BASE_URL', os.environ.get('APP_BASE_URL'))}/reset-mfa?token={token}"
        background.add_task(_dispatch_email, send_mfa_reset_email, u["email"], u["name"], link)
        now = _now()
        await password_resets_col.update_many(
            {"user_id": u["id"], "used": {"$ne": True}, "purpose": "mfa_reset"},
            {"$set": {"used": True, "invalidated_at": _iso(now)}},
        )
        await password_resets_col.insert_one(
            {
                "jti": jti,
                "user_id": u["id"],
                "purpose": "mfa_reset",
                "used": False,
                "created_at": now,
            }
        )
    return {"ok": True}


@api.post("/auth/reset-mfa", dependencies=[Depends(rate_limit("reset-mfa"))])
async def reset_mfa(body: ResetMfaIn):
    """Disable MFA after a valid emailed reset token; user must re-enroll on next login."""
    try:
        payload = decode_reset_token(body.token)
    except jwt.PyJWTError:
        raise HTTPException(400, "Invalid or expired token")
    if payload.get("typ") != "mfa_reset" or not payload.get("jti"):
        raise HTTPException(400, "Invalid or expired token")
    consumed = await _consume_reset_jti(payload["jti"], purpose="mfa_reset")
    if not consumed:
        raise HTTPException(400, "Invalid or expired token")
    u = await users_col.find_one({"id": payload["sub"]})
    if not u or u.get("role") != "admin":
        raise HTTPException(404, "User not found")
    await _clear_user_mfa(u["id"])
    await _audit("mfa_reset_email", u["id"], f"user:{u['id']}")
    return {"ok": True}


@api.post("/auth/logout", dependencies=[Depends(require_csrf)])
async def logout(request: Request, response: Response):
    session_id = read_session_id(request)
    if session_id:
        await session_service.revoke_session(session_id)
    clear_session_cookies(response)
    return {"ok": True}


async def _set_password(user_id: str, new_password: str) -> dict:
    """Set a new password and revoke all server sessions for the user."""
    updated = await users_col.find_one_and_update(
        {"id": user_id},
        {
            "$set": {"password_hash": hash_password(new_password), "password_set": True, "temp_password": None},
            "$inc": {"token_version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    await session_service.revoke_all_user_sessions(user_id)
    return updated


async def _clear_user_mfa(user_id: str) -> None:
    """Disable MFA and revoke sessions so the admin must re-enroll."""
    await users_col.update_one(
        {"id": user_id},
        {
            "$set": {
                "mfa_enabled": False,
                "mfa_secret_enc": None,
                "mfa_recovery_hashes": [],
            }
        },
    )
    await session_service.revoke_all_user_sessions(user_id)


@api.get("/auth/me", response_model=PublicUserOut)
async def me(user=Depends(current_user)):
    must_complete = bool(user.get("must_complete_setup"))
    password_set = bool(user.get("password_set", False))
    mfa_enabled = bool(user.get("mfa_enabled"))
    mfa_verified = bool(user.get("_mfa_verified"))
    is_admin = user.get("role") == "admin"
    secret_readable = _admin_mfa_secret_readable(user) if mfa_enabled else False
    return PublicUserOut(
        id=user["id"],
        email=user.get("email"),
        name=user.get("name") or "",
        role=user["role"],
        employee_code=user.get("employee_code"),
        department=user.get("department"),
        status=user.get("status"),
        password_set=password_set,
        must_complete_setup=must_complete,
        must_reset_password=not password_set and not must_complete,
        mfa_enabled=mfa_enabled and secret_readable,
        mfa_required=is_admin and mfa_enabled and secret_readable and not mfa_verified and not must_complete,
        mfa_enrollment_required=is_admin and (not mfa_enabled or not secret_readable) and not must_complete,
    )


@api.post(
    "/auth/mfa/enroll",
    dependencies=[Depends(require_csrf), Depends(rate_limit("mfa-enroll"))],
)
async def mfa_enroll(user=Depends(require_roles_pre_mfa("admin"))):
    """Begin TOTP enrollment for an admin. Returns otpauth URI (show as QR once)."""
    if user.get("mfa_enabled"):
        secret = mfa_service.decrypt_secret(user.get("mfa_secret_enc") or "")
        if secret:
            raise HTTPException(400, "MFA already enabled")
        # Encrypted secret unreadable (e.g. Fernet key rotated) — allow repair enroll.
    secret = mfa_service.generate_totp_secret()
    await users_col.update_one(
        {"id": user["id"]},
        {"$set": {"mfa_secret_enc": mfa_service.encrypt_secret(secret), "mfa_enabled": False}},
    )
    return {
        "secret": secret,
        "otpauth_url": mfa_service.provisioning_uri(secret, user.get("email", user["id"])),
    }


@api.post(
    "/auth/mfa/confirm",
    dependencies=[Depends(require_csrf), Depends(rate_limit("mfa-confirm"))],
)
async def mfa_confirm(body: MfaCodeIn, user=Depends(require_roles_pre_mfa("admin"))):
    """Confirm enrollment with a TOTP code; returns one-time recovery codes."""
    enc = user.get("mfa_secret_enc")
    if not enc:
        raise HTTPException(400, "Start MFA enrollment first")
    secret = mfa_service.decrypt_secret(enc)
    if not mfa_service.verify_totp(secret, body.code):
        raise HTTPException(400, "Invalid MFA code")
    plain_codes, hashes = mfa_service.generate_recovery_codes()
    await users_col.update_one(
        {"id": user["id"]},
        {"$set": {"mfa_enabled": True, "mfa_recovery_hashes": hashes}},
    )
    await session_service.mark_mfa_verified(user["_session_id"])
    await _audit("mfa_enable", user["id"], f"user:{user['id']}")
    return {"ok": True, "recovery_codes": plain_codes}


@api.post(
    "/auth/mfa/verify",
    response_model=TokenOut,
    dependencies=[Depends(require_csrf), Depends(rate_limit("mfa-verify", max_requests=5))],
)
async def mfa_verify(body: MfaCodeIn, response: Response, user=Depends(require_roles_pre_mfa("admin"))):
    """Complete admin login MFA challenge (TOTP or recovery code)."""
    if not user.get("mfa_enabled"):
        raise HTTPException(400, "MFA is not enabled")
    secret = mfa_service.decrypt_secret(user.get("mfa_secret_enc") or "")
    ok = mfa_service.verify_totp(secret, body.code) if secret else False
    if not ok:
        hashes = list(user.get("mfa_recovery_hashes") or [])
        idx = mfa_service.consume_recovery_code(hashes, body.code)
        if idx is None:
            if not secret:
                raise HTTPException(
                    401,
                    "Authenticator configuration is broken — use a recovery code or reset MFA via email",
                )
            raise HTTPException(401, "Invalid MFA code")
        consumed_hash = hashes[idx]
        result = await users_col.update_one(
            {"id": user["id"], "mfa_recovery_hashes": consumed_hash},
            {"$pull": {"mfa_recovery_hashes": consumed_hash}},
        )
        if result.modified_count != 1:
            raise HTTPException(401, "Invalid MFA code")
    await session_service.mark_mfa_verified(user["_session_id"])
    user["_mfa_verified"] = True
    return TokenOut(
        role=user["role"],
        name=user["name"],
        id=user["id"],
        must_reset_password=not user.get("password_set", False),
        mfa_required=False,
        mfa_enrollment_required=False,
    )


@api.post(
    "/auth/mfa/recovery-codes",
    dependencies=[Depends(require_csrf), Depends(rate_limit("mfa-recovery-codes", max_requests=5))],
)
async def mfa_regenerate_recovery_codes(user=Depends(require_roles("admin"))):
    """Replace recovery codes; returns plaintext once (caller must store them)."""
    if not user.get("mfa_enabled"):
        raise HTTPException(400, "MFA is not enabled")
    plain_codes, hashes = mfa_service.generate_recovery_codes()
    await users_col.update_one(
        {"id": user["id"]},
        {"$set": {"mfa_recovery_hashes": hashes}},
    )
    await _audit("mfa_recovery_codes_regen", user["id"], f"user:{user['id']}")
    return {"ok": True, "recovery_codes": plain_codes}


# ---------------- WebAuthn / passkeys ----------------
@api.get("/auth/webauthn/status")
async def webauthn_status():
    return {"enabled": webauthn_service.is_enabled()}


@api.post(
    "/auth/webauthn/register/options",
    dependencies=[Depends(require_csrf), Depends(rate_limit("webauthn-enroll", max_requests=20))],
)
async def webauthn_register_options(
    user=Depends(require_roles("employee", "admin", "counter")),
):
    return await webauthn_service.begin_registration(user)


@api.post(
    "/auth/webauthn/register/verify",
    dependencies=[Depends(require_csrf), Depends(rate_limit("webauthn-enroll", max_requests=20))],
)
async def webauthn_register_verify(
    body: WebAuthnRegisterVerifyIn,
    user=Depends(require_roles("employee", "admin", "counter")),
):
    result = await webauthn_service.finish_registration(
        user,
        challenge_id=body.challenge_id,
        credential=body.credential.model_dump(),
        device_label=body.device_label,
    )
    await _audit(
        "webauthn_enroll",
        user["id"],
        f"webauthn:{result['id']}",
        {"device_label": result["device_label"]},
    )
    return result


@api.get("/auth/webauthn/credentials")
async def webauthn_list_credentials(
    user=Depends(require_roles("employee", "admin", "counter")),
):
    webauthn_service.require_enabled()
    creds = await webauthn_service.list_active_credentials(user["id"])
    return [
        {
            "id": c["id"],
            "device_label": c.get("device_label") or "Passkey",
            "created_at": c.get("created_at"),
            "last_used_at": c.get("last_used_at"),
            "transports": c.get("transports") or [],
        }
        for c in creds
    ]


@api.delete(
    "/auth/webauthn/credentials/{credential_id}",
    dependencies=[Depends(require_csrf), Depends(rate_limit("webauthn-enroll", max_requests=20))],
)
async def webauthn_revoke_credential(
    credential_id: str,
    user=Depends(require_roles("employee", "admin", "counter")),
):
    ok = await webauthn_service.revoke_credential(user["id"], credential_id)
    if not ok:
        raise HTTPException(404, "Passkey not found")
    await _audit("webauthn_revoke", user["id"], f"webauthn:{credential_id}")
    return {"ok": True}


@api.post(
    "/auth/webauthn/login/options",
    dependencies=[Depends(rate_limit("webauthn-login-options"))],
)
async def webauthn_login_options(body: WebAuthnLoginOptionsIn):
    webauthn_service.require_enabled()
    email = body.email.lower()
    user = await users_col.find_one({"email": email})
    credentials: list = []
    if user and user.get("status") != "inactive":
        credentials = await webauthn_service.list_active_credentials(user["id"])
        if not credentials:
            user = None
    else:
        user = None
    return await webauthn_service.begin_authentication_for_user(user, credentials)


@api.post(
    "/auth/webauthn/login/verify",
    response_model=TokenOut,
    dependencies=[Depends(rate_limit("webauthn-login-verify"))],
)
async def webauthn_login_verify(body: WebAuthnLoginVerifyIn, response: Response):
    cred_doc = await webauthn_service.finish_authentication(
        challenge_id=body.challenge_id,
        credential=body.credential.model_dump(),
    )
    u = await users_col.find_one({"id": cred_doc["user_id"]})
    if not u or u.get("status") == "inactive":
        raise HTTPException(401, "Invalid credentials")
    if body.email and u.get("email", "").lower() != body.email.lower():
        raise HTTPException(401, "Invalid credentials")
    await _audit("webauthn_login", u["id"], f"webauthn:{cred_doc['id']}")
    # Platform UV satisfies phishing-resistant MFA for admins.
    return await _establish_session(response, u, mfa_verified=True)


# ---------------- Meal config / holidays ----------------
@api.get("/meal-types", response_model=List[MealTypeOut])
async def get_meal_types():
    """Meal labels used for food collection (cutoff is the shared attendance cutoff)."""
    cutoff = await _get_attendance_cutoff_str()
    return [MealTypeOut(key=m["key"], name=m["name"], cutoff_time=cutoff) for m in MEALS]


@api.get("/attendance-config")
async def get_attendance_config(user=Depends(current_user)):
    return {"attendance_cutoff": await _get_attendance_cutoff_str()}


@api.patch(
    "/admin/attendance-config",
    dependencies=[Depends(rate_limit("admin-attendance-config", max_requests=30))],
)
async def update_attendance_cutoff(body: AttendanceCutoffUpdate, user=Depends(require_roles("admin"))):
    try:
        hh, mm = body.cutoff_time.split(":")
        if not (0 <= int(hh) < 24 and 0 <= int(mm) < 60):
            raise ValueError("out of range")
    except (ValueError, TypeError):
        raise HTTPException(400, "cutoff_time must be HH:MM")
    await config_col.update_one({"_id": "singleton"}, {"$set": {"attendance_cutoff": body.cutoff_time}}, upsert=True)
    await _audit("update_attendance_cutoff", user["id"], "attendance", {"cutoff": body.cutoff_time})
    return {"attendance_cutoff": body.cutoff_time}


@api.get("/holidays")
async def list_holidays(
    response: Response,
    offset: int = 0,
    limit: int = 200,
    user=Depends(current_user),
):
    limit = max(1, min(limit, 200))
    offset = max(0, offset)
    total = await holidays_col.count_documents({})
    docs = await holidays_col.find({}, {"_id": 0}).sort("date", 1).skip(offset).limit(limit).to_list(limit)
    _paginate(response, total, offset, limit)
    return docs


@api.post(
    "/admin/holidays",
    dependencies=[Depends(rate_limit("admin-holidays", max_requests=30))],
)
async def add_holiday(body: HolidayIn, user=Depends(require_roles("admin"))):
    try:
        date.fromisoformat(body.date)
    except ValueError:
        raise HTTPException(400, "date must be YYYY-MM-DD")
    hid = secrets.token_hex(6)
    try:
        await holidays_col.insert_one({"id": hid, "date": body.date, "reason": body.reason or ""})
    except DuplicateKeyError:
        raise HTTPException(400, "Date already marked as holiday")
    await _audit("add_holiday", user["id"], f"holiday:{body.date}", {"reason": body.reason})
    return {"id": hid, "date": body.date, "reason": body.reason or ""}


@api.delete(
    "/admin/holidays/{holiday_id}",
    dependencies=[Depends(rate_limit("admin-holidays", max_requests=30))],
)
async def delete_holiday(holiday_id: str, user=Depends(require_roles("admin"))):
    r = await holidays_col.delete_one({"id": holiday_id})
    await _audit("delete_holiday", user["id"], f"holiday:{holiday_id}")
    return {"deleted": r.deleted_count}


# ---------------- Employees admin ----------------
@api.get("/admin/employees")
async def list_employees(response: Response, offset: int = 0, limit: int = 2000, user=Depends(require_roles("admin"))):
    limit = max(1, min(limit, 2000))
    offset = max(0, offset)
    total = await users_col.count_documents({})
    docs = await users_col.find({}, {"password_hash": 0, "mfa_secret_enc": 0, "mfa_recovery_hashes": 0}).sort("created_at", -1).skip(offset).limit(limit).to_list(limit)
    _paginate(response, total, offset, limit)
    return [_serialize(d) for d in docs]


async def _count_active_admins(*, exclude_id: Optional[str] = None) -> int:
    query: dict = {"role": "admin", "status": "active"}
    if exclude_id:
        query["id"] = {"$ne": exclude_id}
    return await users_col.count_documents(query)


async def _ensure_not_last_admin(
    target: dict,
    *,
    next_role: Optional[str] = None,
    next_status: Optional[str] = None,
    deleting: bool = False,
) -> None:
    """Block demote / deactivate / delete when this would remove the last active admin."""
    if target.get("role") != "admin" or target.get("status") != "active":
        return
    role = next_role if next_role is not None else target.get("role")
    status = next_status if next_status is not None else target.get("status")
    loses_admin = deleting or role != "admin" or status != "active"
    if not loses_admin:
        return
    remaining = await _count_active_admins(exclude_id=target.get("id"))
    if remaining < 1:
        raise HTTPException(400, "Cannot remove or demote the last active admin")


@api.post(
    "/admin/employees",
    dependencies=[Depends(rate_limit("admin-employees", max_requests=30))],
)
async def add_employee(body: EmployeeIn, background: BackgroundTasks, user=Depends(require_roles("admin"))):
    existing = await users_col.find_one({"email": body.email.lower()})
    if existing:
        raise HTTPException(400, "Email already exists")
    code_taken = await users_col.find_one({"employee_code": body.employee_code})
    if code_taken:
        raise HTTPException(400, "Employee code already exists")
    temp = _random_password(10)
    uid = secrets.token_hex(8)
    role = body.role
    try:
        await users_col.insert_one({
            "id": uid,
            "email": body.email.lower(),
            "name": body.name.strip(),
            "employee_code": body.employee_code.strip(),
            "department": body.department.strip(),
            "phone": (body.phone or "").strip(),
            "role": role,
            "status": "active",
            "password_hash": hash_password(temp),
            "password_set": False,
            "temp_password": None,
            "token_version": 0,
            "created_at": _iso(_now()),
        })
    except DuplicateKeyError:
        raise HTTPException(400, "Email or employee code already exists")
    background.add_task(_dispatch_email, send_temp_password_email, body.email, body.name, temp)
    await _audit("add_employee", user["id"], f"user:{uid}", {"role": role})
    return {"id": uid, "temp_password": temp, "role": role}


@api.patch(
    "/admin/employees/{emp_id}",
    dependencies=[Depends(rate_limit("admin-employees", max_requests=30))],
)
async def patch_employee(emp_id: str, body: EmployeePatch, user=Depends(require_roles("admin"))):
    target = await users_col.find_one({"id": emp_id})
    if not target:
        raise HTTPException(404, "Employee not found")
    raw = body.model_dump(exclude_unset=True)
    new_password = raw.pop("new_password", None)
    updates = {k: v for k, v in raw.items() if v is not None}
    if not updates and not new_password:
        raise HTTPException(400, "No fields to update")
    if "name" in updates:
        updates["name"] = str(updates["name"]).strip()
    if "department" in updates:
        updates["department"] = str(updates["department"]).strip()
    if "phone" in updates:
        updates["phone"] = str(updates["phone"]).strip()
    if "email" in updates:
        email = str(updates["email"]).lower().strip()
        clash = await users_col.find_one({"email": email, "id": {"$ne": emp_id}})
        if clash:
            raise HTTPException(400, "Email already exists")
        updates["email"] = email
    if "employee_code" in updates:
        code = str(updates["employee_code"]).strip()
        clash = await users_col.find_one({"employee_code": code, "id": {"$ne": emp_id}})
        if clash:
            raise HTTPException(400, "Employee code already exists")
        updates["employee_code"] = code
    next_role = updates.get("role", target.get("role"))
    next_status = updates.get("status", target.get("status", "active"))
    await _ensure_not_last_admin(target, next_role=next_role, next_status=next_status)
    if new_password:
        _validate_password(new_password)
        updates["password_hash"] = hash_password(new_password)
        updates["password_set"] = True
        updates["temp_password"] = None
    if not updates:
        raise HTTPException(400, "No fields to update")
    await users_col.update_one({"id": emp_id}, {"$set": updates})
    if new_password:
        await session_service.revoke_all_user_sessions(emp_id)
        await users_col.update_one({"id": emp_id}, {"$inc": {"token_version": 1}})
    audit_meta = {k: v for k, v in updates.items() if k != "password_hash"}
    if new_password:
        audit_meta["password"] = "set"
    await _audit("update_employee", user["id"], f"user:{emp_id}", audit_meta)
    return {"ok": True}


@api.delete(
    "/admin/employees/{emp_id}",
    dependencies=[Depends(rate_limit("admin-employees", max_requests=30))],
)
async def delete_employee(emp_id: str, user=Depends(require_roles("admin"))):
    target = await users_col.find_one({"id": emp_id})
    if not target:
        raise HTTPException(404, "Employee not found")
    if target.get("id") == user.get("id"):
        raise HTTPException(400, "You cannot delete your own account")
    await _ensure_not_last_admin(target, deleting=True)
    await session_service.revoke_all_user_sessions(emp_id)
    await users_col.delete_one({"id": emp_id})
    await _audit(
        "delete_employee",
        user["id"],
        f"user:{emp_id}",
        {"email": target.get("email"), "role": target.get("role"), "name": target.get("name")},
    )
    return {"ok": True}


@api.post(
    "/admin/employees/{emp_id}/regenerate-password",
    dependencies=[Depends(rate_limit("admin-regen-password", max_requests=10))],
)
async def regenerate_password(emp_id: str, background: BackgroundTasks, user=Depends(require_roles("admin"))):
    u = await users_col.find_one({"id": emp_id})
    if not u:
        raise HTTPException(404, "Employee not found")
    temp = _random_password(10)
    await users_col.update_one(
        {"id": emp_id},
        {
            "$set": {"password_hash": hash_password(temp), "password_set": False, "temp_password": None},
            "$inc": {"token_version": 1},
        },
    )
    await session_service.revoke_all_user_sessions(emp_id)
    background.add_task(_dispatch_email, send_temp_password_email, u["email"], u["name"], temp)
    await _audit("regenerate_password", user["id"], f"user:{emp_id}")
    return {"ok": True, "temp_password": temp}


@api.post(
    "/admin/employees/{emp_id}/mfa-reset",
    dependencies=[Depends(rate_limit("admin-mfa-reset", max_requests=10))],
)
async def admin_reset_employee_mfa(emp_id: str, user=Depends(require_roles("admin"))):
    """Clear MFA for an admin (peer or self when verified). Target must re-enroll."""
    target = await users_col.find_one({"id": emp_id})
    if not target:
        raise HTTPException(404, "Employee not found")
    if target.get("role") != "admin":
        raise HTTPException(400, "MFA reset applies to admin accounts only")
    if target.get("id") == user.get("id") and not user.get("_mfa_verified"):
        raise HTTPException(403, "MFA verification required")
    if not target.get("mfa_enabled") and not target.get("mfa_secret_enc"):
        raise HTTPException(400, "MFA is not enabled for this admin")
    await _clear_user_mfa(emp_id)
    await _audit("mfa_reset_by_admin", user["id"], f"user:{emp_id}")
    return {"ok": True}


@api.post(
    "/admin/employees/{emp_id}/attendance",
    response_model=AttendanceDayStatus,
    dependencies=[Depends(rate_limit("admin-attendance-override", max_requests=30))],
)
async def admin_override_attendance(
    emp_id: str,
    body: AdminAttendanceOverrideIn,
    user=Depends(require_roles("admin")),
):
    """Set an employee's day declaration; force=True bypasses cutoff/past/holiday locks."""
    target = await users_col.find_one({"id": emp_id})
    if not target:
        raise HTTPException(404, "Employee not found")
    try:
        tgt = date.fromisoformat(body.date)
    except ValueError:
        raise HTTPException(400, "date must be YYYY-MM-DD")
    holiday = await _is_holiday(body.date)
    can, lock = _can_declare(tgt, await _get_attendance_cutoff(), _now_business(), holiday is not None)
    if not can and not body.force:
        raise HTTPException(400, f"Cannot set attendance ({lock}). Retry with force=true.")
    if body.status == "out" and await _employee_has_collection(emp_id, body.date) and not body.force:
        raise HTTPException(
            400,
            "Employee already collected a meal that day. Retry with force=true to override.",
        )
    await _apply_attendance_status(
        emp_id,
        body.date,
        body.status,
        source="admin_override",
        overridden_by=user["id"],
    )
    await _audit(
        "admin_attendance_override",
        user["id"],
        f"user:{emp_id}",
        {
            "date": body.date,
            "status": body.status,
            "force": body.force,
            "lock": lock,
            "has_collection": await _employee_has_collection(emp_id, body.date),
        },
    )
    return await _attendance_status_for(emp_id, body.date)


async def _apply_attendance_status(
    emp_id: str,
    d: str,
    status: str,
    *,
    source: str,
    overridden_by: Optional[str] = None,
) -> None:
    """Upsert attendance and, when marking in, clear prior walk-in flags for that day."""
    fields = {
        "status": status,
        "declared_at": _iso(_now()),
        "source": source,
    }
    if overridden_by:
        fields["overridden_by"] = overridden_by
    await attendance_col.update_one(
        {"employee_id": emp_id, "date": d},
        {
            "$set": fields,
            "$setOnInsert": {"id": secrets.token_hex(8), "employee_id": emp_id, "date": d},
        },
        upsert=True,
    )
    if status == "in":
        att_doc = await attendance_col.find_one({"employee_id": emp_id, "date": d})
        if att_doc:
            await checkins_col.update_many(
                {"employee_id": emp_id, "date": d, "is_walk_in": True},
                {"$set": {"is_walk_in": False, "attendance_id": att_doc.get("id")}},
            )


def _late_arrival_out(doc: dict, emp: Optional[dict] = None) -> LateArrivalRequestOut:
    emp = emp or {}
    return LateArrivalRequestOut(
        id=doc["id"],
        employee_id=doc["employee_id"],
        employee_name=emp.get("name") or doc.get("employee_name") or "",
        employee_code=emp.get("employee_code") or doc.get("employee_code") or "",
        date=doc["date"],
        status=doc["status"],
        reason=doc.get("reason") or "",
        admin_note=doc.get("admin_note") or "",
        requested_at=doc.get("requested_at") or "",
        decided_at=doc.get("decided_at"),
        decided_by=doc.get("decided_by"),
    )


async def _notify_admins_late_arrival(emp: dict, request_date: str, reason: str) -> None:
    """Best-effort email + push to active admins. Never raises to the request path."""
    name = emp.get("name") or "Employee"
    code = emp.get("employee_code") or ""
    try:
        admins = await users_col.find(
            {"role": "admin", "status": "active"},
            {"_id": 0, "id": 1, "email": 1, "name": 1},
        ).to_list(500)
    except PyMongoError:
        log.exception("late-arrival notify: failed to load admins")
        return
    for admin in admins:
        email = (admin.get("email") or "").strip()
        if email:
            await _dispatch_email(
                send_late_arrival_request,
                email,
                name,
                code,
                request_date,
                reason or "",
            )
    if not push_configured():
        return
    admin_ids = [a["id"] for a in admins if a.get("id")]
    if not admin_ids:
        return
    title = "Late arrival request"
    body = f"{name} asked to be marked Coming in for {request_date}"
    try:
        async for sub in push_subs_col.find({"employee_id": {"$in": admin_ids}}):
            record = await run_in_threadpool(send_push, sub, title, body, "/admin")
            if record.get("expired"):
                await push_subs_col.delete_one({"endpoint": sub.get("endpoint")})
    except Exception:
        log.exception("late-arrival notify: push fan-out failed")


@api.get(
    "/admin/late-arrival-requests",
    response_model=List[LateArrivalRequestOut],
    dependencies=[Depends(rate_limit("admin-late-arrival-list", max_requests=60))],
)
async def list_late_arrival_requests(
    status: str = "pending",
    req_date: Optional[str] = Query(None, alias="date"),
    user=Depends(require_roles("admin")),
):
    d = req_date or _today_iso()
    try:
        date.fromisoformat(d)
    except ValueError:
        raise HTTPException(400, "date must be YYYY-MM-DD")
    if status not in ("pending", "approved", "denied", "all"):
        raise HTTPException(400, "status must be pending, approved, denied, or all")
    query: dict = {"date": d}
    if status != "all":
        query["status"] = status
    docs = await late_arrival_requests_col.find(query, {"_id": 0}).sort("requested_at", 1).to_list(200)
    emp_ids = list({doc["employee_id"] for doc in docs})
    emps = {}
    if emp_ids:
        async for u in users_col.find({"id": {"$in": emp_ids}}, {"_id": 0, "id": 1, "name": 1, "employee_code": 1}):
            emps[u["id"]] = u
    return [_late_arrival_out(doc, emps.get(doc["employee_id"])) for doc in docs]


@api.post(
    "/admin/late-arrival-requests/{request_id}/decide",
    response_model=LateArrivalRequestOut,
    dependencies=[Depends(rate_limit("admin-late-arrival-decide", max_requests=30))],
)
async def decide_late_arrival_request(
    request_id: str,
    body: LateArrivalDecideIn,
    user=Depends(require_roles("admin")),
):
    doc = await late_arrival_requests_col.find_one({"id": request_id})
    if not doc:
        raise HTTPException(404, "Request not found")
    if doc.get("status") != "pending":
        raise HTTPException(400, "Request already decided")
    now_iso = _iso(_now())
    note = (body.note or "").strip()
    if body.decision == "approve":
        await _apply_attendance_status(
            doc["employee_id"],
            doc["date"],
            "in",
            source="late_arrival_approval",
            overridden_by=user["id"],
        )
        updated = await late_arrival_requests_col.find_one_and_update(
            {"id": request_id, "status": "pending"},
            {
                "$set": {
                    "status": "approved",
                    "admin_note": note,
                    "decided_at": now_iso,
                    "decided_by": user["id"],
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        await _audit(
            "late_arrival_approved",
            user["id"],
            f"user:{doc['employee_id']}",
            {"request_id": request_id, "date": doc["date"], "note": note},
        )
    else:
        updated = await late_arrival_requests_col.find_one_and_update(
            {"id": request_id, "status": "pending"},
            {
                "$set": {
                    "status": "denied",
                    "admin_note": note,
                    "decided_at": now_iso,
                    "decided_by": user["id"],
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        await _audit(
            "late_arrival_denied",
            user["id"],
            f"user:{doc['employee_id']}",
            {"request_id": request_id, "date": doc["date"], "note": note},
        )
    if not updated:
        raise HTTPException(400, "Request already decided")
    emp = await users_col.find_one({"id": doc["employee_id"]}, {"_id": 0, "name": 1, "employee_code": 1})
    return _late_arrival_out(updated, emp)


BULK_UPLOAD_MAX_BYTES = 2 * 1024 * 1024
BULK_UPLOAD_MAX_ROWS = 2000
BULK_UPLOAD_SUFFIXES = (".csv", ".xlsx", ".xlsm")


def _parse_employee_upload_rows(filename: str, content: bytes) -> list[dict]:
    """Parse CSV or Excel employee bulk-upload into normalized row dicts.

    Required headers (case-insensitive): name, employee_code, email, department.
    Optional: phone, role (employee|counter|admin).
    """
    required = {"name", "employee_code", "email", "department"}
    name = (filename or "").lower()
    if not name.endswith(BULK_UPLOAD_SUFFIXES):
        raise HTTPException(400, "Upload a .csv, .xlsx, or .xlsm file")
    rows: list[dict] = []
    if name.endswith((".xlsx", ".xlsm")):
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        ws = wb.active
        it = ws.iter_rows(values_only=True)
        header_row = next(it, None)
        if not header_row:
            raise HTTPException(400, f"File missing required columns. Need {sorted(required)}")
        headers = [(str(h).strip().lower() if h is not None else "") for h in header_row]
        if not required.issubset(set(headers)):
            raise HTTPException(400, f"File missing required columns. Need {sorted(required)}")
        for values in it:
            if values is None or all(v is None or str(v).strip() == "" for v in values):
                continue
            if len(rows) >= BULK_UPLOAD_MAX_ROWS:
                raise HTTPException(400, f"Too many rows (max {BULK_UPLOAD_MAX_ROWS})")
            row = {headers[i]: ("" if values[i] is None else str(values[i]).strip()) for i in range(len(headers))}
            rows.append(row)
    else:
        raw = content.decode("utf-8-sig", errors="ignore")
        reader = csv.DictReader(io.StringIO(raw))
        if not required.issubset({(h or "").strip().lower() for h in (reader.fieldnames or [])}):
            raise HTTPException(400, f"CSV missing required columns. Need {sorted(required)}")
        for row in reader:
            if len(rows) >= BULK_UPLOAD_MAX_ROWS:
                raise HTTPException(400, f"Too many rows (max {BULK_UPLOAD_MAX_ROWS})")
            rows.append({(k or "").strip().lower(): (v or "").strip() for k, v in row.items()})
    return rows


@api.post(
    "/admin/employees/bulk-upload",
    dependencies=[Depends(rate_limit("admin-bulk-upload", max_requests=5))],
)
async def bulk_upload(background: BackgroundTasks, file: UploadFile = File(...), user=Depends(require_roles("admin"))):
    content = await file.read()
    if len(content) > BULK_UPLOAD_MAX_BYTES:
        raise HTTPException(400, f"File too large (max {BULK_UPLOAD_MAX_BYTES // (1024 * 1024)} MB)")
    try:
        parsed = _parse_employee_upload_rows(file.filename or "", content)
    except HTTPException:
        raise
    except (ValueError, UnicodeDecodeError, OSError, KeyError, IndexError) as err:
        log.exception("employee bulk upload parse failed: %s", err)
        raise HTTPException(400, "Could not read file. Upload a .csv or .xlsx with the required columns.")
    created, updated, errors, temp_creds = [], [], [], []
    seen_emails: set[str] = set()
    seen_codes: set[str] = set()
    for i, row in enumerate(parsed, start=2):
        role_raw = (row.get("role") or "employee").strip().lower() or "employee"
        try:
            validated = EmployeeIn(
                name=row.get("name", ""),
                employee_code=row.get("employee_code", ""),
                email=row.get("email", ""),
                department=row.get("department", ""),
                phone=row.get("phone", "") or "",
                role=role_raw,
            )
        except ValidationError as err:
            msg = "; ".join(e.get("msg", "invalid") for e in err.errors()[:3])
            errors.append({"row": i, "error": msg})
            continue
        email = str(validated.email).lower()
        code = validated.employee_code.strip()
        if email in seen_emails:
            errors.append({"row": i, "error": f"duplicate email in file {email}"})
            continue
        if code in seen_codes:
            errors.append({"row": i, "error": f"duplicate employee_code in file {code}"})
            continue
        seen_emails.add(email)
        seen_codes.add(code)
        existing = await users_col.find_one({"email": email})
        if existing:
            code_clash = await users_col.find_one({"employee_code": code, "id": {"$ne": existing["id"]}})
            if code_clash:
                errors.append({"row": i, "error": f"duplicate employee_code {code}"})
                continue
            try:
                await _ensure_not_last_admin(
                    existing,
                    next_role=validated.role,
                    next_status=existing.get("status", "active"),
                )
            except HTTPException as err:
                errors.append({"row": i, "error": err.detail})
                continue
            await users_col.update_one(
                {"id": existing["id"]},
                {"$set": {
                    "name": validated.name.strip(),
                    "employee_code": code,
                    "department": validated.department.strip(),
                    "phone": (validated.phone or "").strip(),
                    "role": validated.role,
                }},
            )
            updated.append(existing["id"])
            continue
        code_taken = await users_col.find_one({"employee_code": code})
        if code_taken:
            errors.append({"row": i, "error": f"duplicate employee_code {code}"})
            continue
        temp = _random_password(10)
        uid = secrets.token_hex(8)
        try:
            await users_col.insert_one({
                "id": uid,
                "email": email,
                "name": validated.name.strip(),
                "employee_code": code,
                "department": validated.department.strip(),
                "phone": (validated.phone or "").strip(),
                "role": validated.role,
                "status": "active",
                "password_hash": hash_password(temp),
                "password_set": False,
                "temp_password": None,
                "token_version": 0,
                "created_at": _iso(_now()),
            })
        except DuplicateKeyError:
            errors.append({"row": i, "error": "email or employee_code already exists"})
            continue
        background.add_task(_dispatch_email, send_temp_password_email, email, validated.name, temp)
        created.append(uid)
        temp_creds.append({"email": email, "name": validated.name, "temp_password": temp})
    await _audit(
        "bulk_upload",
        user["id"],
        "employees",
        {"created": len(created), "updated": len(updated), "errors": len(errors)},
    )
    return {
        "created_count": len(created),
        "updated_count": len(updated),
        "errors": errors,
        "credentials": temp_creds,
    }


# ---------------- Attendance (employee daily in/out) ----------------
def _can_register(target: date, cutoff: time, now: datetime, holiday: bool) -> tuple[bool, Optional[str]]:
    if holiday:
        return False, "holiday"
    if target < now.date():
        return False, "past"
    if target == now.date() and now.time() >= cutoff:
        return False, "cutoff"
    return True, None


def _can_declare(target: date, cutoff: time, now: datetime, holiday: bool) -> tuple[bool, Optional[str]]:
    """Whether an employee may still set/change their in/out declaration for a date."""
    if target.weekday() >= 5:
        return False, "weekend"
    return _can_register(target, cutoff, now, holiday)


async def _set_attendance(emp_id: str, d: str, status: str) -> None:
    await attendance_col.update_one(
        {"employee_id": emp_id, "date": d},
        {
            "$set": {"status": status, "declared_at": _iso(_now()), "source": "web"},
            "$setOnInsert": {"id": secrets.token_hex(8), "employee_id": emp_id, "date": d},
        },
        upsert=True,
    )


async def _employee_has_collection(emp_id: str, d: str) -> bool:
    return await checkins_col.count_documents({"employee_id": emp_id, "date": d}, limit=1) > 0


async def _attendance_status_for(emp_id: str, d: str) -> AttendanceDayStatus:
    holiday = await _is_holiday(d)
    cutoff_str = await _get_attendance_cutoff_str()
    doc = await attendance_col.find_one({"employee_id": emp_id, "date": d})
    status = "undeclared"
    if doc:
        status = "in" if doc.get("status") == "in" else "out"
    can, lock = _can_declare(date.fromisoformat(d), _parse_hhmm(cutoff_str), _now_business(), holiday is not None)
    has_collection = await _employee_has_collection(emp_id, d)
    return AttendanceDayStatus(
        date=d, status=status, is_holiday=holiday is not None,
        holiday_reason=(holiday or {}).get("reason", ""),
        can_declare=can, lock_reason=lock, cutoff_time=cutoff_str,
        has_collection=has_collection,
        can_mark_out=not has_collection,
    )


@api.get("/attendance/today", response_model=AttendanceDayStatus)
async def attendance_today(user=Depends(current_user)):
    return await _attendance_status_for(user["id"], _today_iso())


@api.get(
    "/attendance/late-arrival-request/today",
    response_model=Optional[LateArrivalRequestOut],
)
async def late_arrival_request_today(user=Depends(current_user)):
    d = _today_iso()
    doc = await late_arrival_requests_col.find_one({"employee_id": user["id"], "date": d}, {"_id": 0})
    if not doc:
        return None
    return _late_arrival_out(doc, user)


@api.post(
    "/attendance/late-arrival-request",
    response_model=LateArrivalRequestOut,
    dependencies=[Depends(rate_limit("late-arrival-request", max_requests=20))],
)
async def create_late_arrival_request(
    body: LateArrivalRequestIn,
    background: BackgroundTasks,
    user=Depends(require_admin_mfa_if_admin),
):
    """Employee asks to be marked Coming in after cutoff/weekend lock."""
    d = _today_iso()
    tgt = date.fromisoformat(d)
    holiday = await _is_holiday(d)
    if holiday is not None:
        raise HTTPException(400, "Cannot request late arrival on a holiday")
    can, lock = _can_declare(tgt, await _get_attendance_cutoff(), _now_business(), False)
    if can:
        raise HTTPException(400, "Declaration is still open — mark Coming in yourself")
    if lock not in ("cutoff", "weekend"):
        raise HTTPException(400, f"Cannot request late arrival ({lock})")
    att = await attendance_col.find_one({"employee_id": user["id"], "date": d})
    if att and att.get("status") == "in":
        raise HTTPException(400, "Already marked Coming in")
    existing = await late_arrival_requests_col.find_one({"employee_id": user["id"], "date": d})
    if existing and existing.get("status") == "pending":
        raise HTTPException(400, "A late arrival request is already pending")
    if existing and existing.get("status") == "approved":
        raise HTTPException(400, "Late arrival was already approved")
    reason = (body.reason or "").strip()
    now_iso = _iso(_now())
    if existing and existing.get("status") == "denied":
        updated = await late_arrival_requests_col.find_one_and_update(
            {"id": existing["id"]},
            {
                "$set": {
                    "status": "pending",
                    "reason": reason,
                    "admin_note": "",
                    "requested_at": now_iso,
                    "decided_at": None,
                    "decided_by": None,
                    "employee_name": user.get("name") or "",
                    "employee_code": user.get("employee_code") or "",
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        doc = updated
    else:
        doc = {
            "id": secrets.token_hex(8),
            "employee_id": user["id"],
            "employee_name": user.get("name") or "",
            "employee_code": user.get("employee_code") or "",
            "date": d,
            "status": "pending",
            "reason": reason,
            "admin_note": "",
            "requested_at": now_iso,
            "decided_at": None,
            "decided_by": None,
        }
        try:
            await late_arrival_requests_col.insert_one(doc)
        except DuplicateKeyError:
            raise HTTPException(400, "A late arrival request is already pending")
    await _audit(
        "late_arrival_requested",
        user["id"],
        f"user:{user['id']}",
        {"date": d, "reason": reason, "lock": lock, "request_id": doc["id"]},
    )
    background.add_task(_notify_admins_late_arrival, dict(user), d, reason)
    return _late_arrival_out(doc, user)


@api.get("/attendance/{d}", response_model=AttendanceDayStatus)
async def attendance_day(d: str, user=Depends(current_user)):
    try:
        date.fromisoformat(d)
    except ValueError:
        raise HTTPException(400, "date must be YYYY-MM-DD")
    return await _attendance_status_for(user["id"], d)


@api.post(
    "/attendance/{d}",
    response_model=AttendanceDayStatus,
    dependencies=[Depends(rate_limit("attendance-write", max_requests=30))],
)
async def declare_in(d: str, user=Depends(require_admin_mfa_if_admin)):
    try:
        tgt = date.fromisoformat(d)
    except ValueError:
        raise HTTPException(400, "date must be YYYY-MM-DD")
    holiday = await _is_holiday(d)
    can, lock = _can_declare(tgt, await _get_attendance_cutoff(), _now_business(), holiday is not None)
    if not can:
        raise HTTPException(400, f"Cannot declare in ({lock})")
    await _set_attendance(user["id"], d, "in")
    return await _attendance_status_for(user["id"], d)


@api.delete(
    "/attendance/{d}",
    response_model=AttendanceDayStatus,
    dependencies=[Depends(rate_limit("attendance-write", max_requests=30))],
)
async def declare_out(d: str, user=Depends(require_admin_mfa_if_admin)):
    try:
        tgt = date.fromisoformat(d)
    except ValueError:
        raise HTTPException(400, "date must be YYYY-MM-DD")
    holiday = await _is_holiday(d)
    can, lock = _can_declare(tgt, await _get_attendance_cutoff(), _now_business(), holiday is not None)
    if not can:
        raise HTTPException(400, f"Cannot change declaration ({lock})")
    if await _employee_has_collection(user["id"], d):
        raise HTTPException(
            400,
            "Cannot mark not coming — you already collected a meal today. Ask an admin if this needs correcting.",
        )
    await _set_attendance(user["id"], d, "out")
    return await _attendance_status_for(user["id"], d)


@api.post(
    "/attendance/bulk",
    dependencies=[Depends(rate_limit("attendance-write", max_requests=30))],
)
async def bulk_attendance(body: BulkAttendanceIn, user=Depends(require_admin_mfa_if_admin)):
    try:
        start = date.fromisoformat(body.start_date)
        end = date.fromisoformat(body.end_date)
    except ValueError:
        raise HTTPException(400, "invalid dates")
    if end < start:
        raise HTTPException(400, "end_date before start_date")
    if (end - start).days > 62:
        raise HTTPException(400, "Range too large (max 62 days)")
    cutoff = await _get_attendance_cutoff()
    now_local = _now_business()
    holidays = {h["date"] async for h in holidays_col.find({}, {"date": 1})}
    created, skipped = 0, []
    d = start
    while d <= end:
        d_iso = d.isoformat()
        # Weekends are never self-declarable (Sat/Sun greyed out).
        if d.weekday() >= 5:
            skipped.append({"date": d_iso, "reason": "weekend"}); d += timedelta(days=1); continue
        if body.exclude_holidays and d_iso in holidays:
            skipped.append({"date": d_iso, "reason": "holiday"}); d += timedelta(days=1); continue
        can, lock = _can_declare(d, cutoff, now_local, False)
        if not can:
            skipped.append({"date": d_iso, "reason": lock}); d += timedelta(days=1); continue
        await _set_attendance(user["id"], d_iso, "in")
        created += 1
        d += timedelta(days=1)
    return {"created": created, "skipped": skipped}


@api.get("/me/history")
async def my_history(response: Response, offset: int = 0, limit: int = 500, user=Depends(current_user)):
    limit = max(1, min(limit, 500))
    offset = max(0, offset)
    total = await attendance_col.count_documents({"employee_id": user["id"]})
    docs = await attendance_col.find({"employee_id": user["id"]}, {"_id": 0}).sort("date", -1).skip(offset).limit(limit).to_list(limit)
    dates = [x["date"] for x in docs]
    ci_by_date: dict[str, list] = {}
    if dates:
        async for c in checkins_col.find({"employee_id": user["id"], "date": {"$in": dates}}, {"_id": 0}):
            ci_by_date.setdefault(c["date"], []).append(c["meal"])
    out = []
    for x in docs:
        out.append({
            "id": x.get("id"),
            "date": x["date"],
            "status": x.get("status", "out"),
            "declared_at": x.get("declared_at"),
            "collected_meals": sorted(ci_by_date.get(x["date"], [])),
        })
    _paginate(response, total, offset, limit)
    return out


# ---------------- Push notifications ----------------
@api.get("/push/vapid-public-key")
async def push_vapid_public_key():
    return {"public_key": vapid_public_key(), "enabled": push_configured()}


@api.post("/me/push-subscribe")
async def push_subscribe(body: PushSubscriptionIn, user=Depends(require_admin_mfa_if_admin)):
    await push_subs_col.update_one(
        {"endpoint": body.endpoint},
        {"$set": {
            "employee_id": user["id"],
            "endpoint": body.endpoint,
            "keys": body.keys.model_dump(),
            "created_at": _iso(_now()),
        }},
        upsert=True,
    )
    return {"ok": True}


@api.delete("/me/push-subscribe")
async def push_unsubscribe(endpoint: str, user=Depends(require_admin_mfa_if_admin)):
    r = await push_subs_col.delete_one({"employee_id": user["id"], "endpoint": endpoint})
    return {"deleted": r.deleted_count}


async def _send_cutoff_reminders():
    """Notify undeclared employees before cutoff. Claim-after-success for retry safety."""
    await settings_service.refresh_cache()
    cfg = settings_service.get()
    if not cfg.push_reminders_enabled or not push_configured():
        return
    now = _now_business()
    today = now.date()
    today_iso = today.isoformat()
    if await _is_holiday(today_iso):
        return
    hhmm = await _get_attendance_cutoff_str()
    cutoff_dt = datetime.combine(today, _parse_hhmm(hhmm), tzinfo=_business_tz())
    minutes_left = (cutoff_dt - now).total_seconds() / 60
    if not (0 < minutes_left <= cfg.push_reminder_lead_minutes):
        return
    try:
        await reminders_sent_col.insert_one({
            "date": today_iso, "meal": ATTENDANCE_REMINDER_KEY,
            "status": "pending", "sent_at": _iso(_now()),
        })
    except DuplicateKeyError:
        existing = await reminders_sent_col.find_one({"date": today_iso, "meal": ATTENDANCE_REMINDER_KEY})
        if not existing or existing.get("status") == "sent":
            return
        return
    try:
        declared_ids = {
            a["employee_id"]
            async for a in attendance_col.find({"date": today_iso, "status": "in"}, {"employee_id": 1})
        }
        async for sub in push_subs_col.find({}):
            emp_id = sub.get("employee_id")
            if emp_id in declared_ids:
                continue
            emp = await users_col.find_one({"id": emp_id, "status": "active", "role": "employee"})
            if not emp:
                continue
            subscription = {"endpoint": sub["endpoint"], "keys": sub["keys"]}
            record = await run_in_threadpool(
                send_push, subscription,
                "Mark yourself in for today",
                f"Declare 'in office' before {hhmm} to be counted for meals today.",
                "/me/today",
            )
            if record.get("config_error"):
                log.error("Push config error; clearing reminder claim for retry")
                await reminders_sent_col.delete_one({"date": today_iso, "meal": ATTENDANCE_REMINDER_KEY})
                return
            if record.get("expired"):
                await push_subs_col.delete_one({"endpoint": sub["endpoint"]})
        await reminders_sent_col.update_one(
            {"date": today_iso, "meal": ATTENDANCE_REMINDER_KEY},
            {"$set": {"status": "sent", "sent_at": _iso(_now())}},
        )
    except PyMongoError:
        log.exception("reminder job failed; clearing pending claim for retry")
        await reminders_sent_col.delete_one({"date": today_iso, "meal": ATTENDANCE_REMINDER_KEY})
    except Exception:
        log.exception("reminder job unexpected failure; clearing pending claim for retry")
        await reminders_sent_col.delete_one({"date": today_iso, "meal": ATTENDANCE_REMINDER_KEY})


# ---------------- Counter check-in ----------------
@api.get("/counter/lookup")
async def counter_lookup(q: str, user=Depends(require_roles("counter", "admin"))):
    """Manual fallback search (by name / employee_code / email)."""
    q = (q or "").strip()[:64]
    if len(q) < 2:
        return []
    escaped = re.escape(q)
    cursor = users_col.find(
        {
            "role": "employee",
            "status": "active",
            "$or": [
                {"name": {"$regex": escaped, "$options": "i"}},
                {"employee_code": {"$regex": escaped, "$options": "i"}},
                {"email": {"$regex": escaped, "$options": "i"}},
            ],
        },
        {"password_hash": 0},
    ).limit(20)
    return [_serialize(d) async for d in cursor]


async def _do_checkin(emp: dict, meal: str, d: str, actor_id: str, force_walkin: bool = False) -> CheckInResult:
    if meal not in MEAL_KEYS:
        return CheckInResult(status="invalid", message="Unknown meal")
    if emp.get("status") == "inactive":
        return CheckInResult(status="inactive", message="Employee is inactive")
    att = await attendance_col.find_one({"employee_id": emp["id"], "date": d, "status": "in"})
    existing_ci = await checkins_col.find_one({"employee_id": emp["id"], "date": d, "meal": meal})
    if existing_ci:
        return CheckInResult(
            status="duplicate", message="Already collected",
            employee={"id": emp["id"], "name": emp["name"], "employee_code": emp.get("employee_code")},
            checkin_id=existing_ci["id"], is_walk_in=existing_ci.get("is_walk_in", False),
        )
    if not att and not force_walkin:
        # Not declared in — decide whether a walk-in is allowed
        wd = date.fromisoformat(d).weekday()
        if wd in (5, 6):
            day_name = "Saturday" if wd == 5 else "Sunday"
            return CheckInResult(
                status="walkin_blocked",
                message=f"Not declared in. Walk-ins are not allowed on {day_name}. Ask an admin to mark Coming in, then collect.",
                employee={"id": emp["id"], "name": emp["name"], "employee_code": emp.get("employee_code")},
            )
        return CheckInResult(
            status="walkin_required",
            message="Not on today's headcount. Walk-in collects plates only.",
            employee={"id": emp["id"], "name": emp["name"], "employee_code": emp.get("employee_code")},
        )
    is_walk_in = att is None
    ci = {
        "id": secrets.token_hex(8),
        "employee_id": emp["id"],
        "date": d,
        "meal": meal,
        "attendance_id": (att or {}).get("id"),
        "is_walk_in": is_walk_in,
        "scanned_by": actor_id,
        "scanned_at": _iso(_now()),
    }
    try:
        await checkins_col.insert_one(ci)
    except DuplicateKeyError:
        existing_ci = await checkins_col.find_one({"employee_id": emp["id"], "date": d, "meal": meal})
        return CheckInResult(
            status="duplicate", message="Already collected",
            employee={"id": emp["id"], "name": emp["name"], "employee_code": emp.get("employee_code")},
            checkin_id=(existing_ci or {}).get("id"), is_walk_in=(existing_ci or {}).get("is_walk_in", False),
        )
    except PyMongoError:
        log.exception("check-in insert failed for emp=%s meal=%s date=%s", emp["id"], meal, d)
        return CheckInResult(status="error", message="Collection failed due to a server error. Please retry.")
    return CheckInResult(
        status="ok", message="Collected" + (" (walk-in)" if is_walk_in else ""),
        employee={"id": emp["id"], "name": emp["name"], "employee_code": emp.get("employee_code"), "department": emp.get("department")},
        checkin_id=ci["id"], is_walk_in=is_walk_in,
    )


@api.post(
    "/counter/self-collect",
    response_model=CheckInResult,
    dependencies=[Depends(rate_limit("counter-checkin", max_requests=60))],
)
async def counter_self_collect(body: SelfCollectIn, user=Depends(require_admin_mfa_if_admin)):
    """Employee self-collects a meal after scanning the static counter QR.

    Identity comes from the login session (not the QR). A logged-in employee who
    declared "in" collects normally; an undeclared employee may opt into a
    weekday walk-in via ``walk_in=True`` (blocked on weekends by _do_checkin).
    """
    return await _do_checkin(user, body.meal, _today_iso(), user["id"], force_walkin=body.walk_in)


@api.get("/counter/recent")
async def counter_recent(meal: Optional[str] = None, limit: int = 30, user=Depends(require_roles("counter", "admin"))):
    """Newest collections for today, for the counter's live 'recently collected' feed."""
    limit = max(1, min(limit, 100))
    d = _today_iso()
    query: dict = {"date": d}
    if meal:
        if meal not in MEAL_KEYS:
            raise HTTPException(400, "Unknown meal")
        query["meal"] = meal
    docs = await checkins_col.find(query, {"_id": 0}).sort("scanned_at", -1).limit(limit).to_list(limit)
    emp_ids = list({c["employee_id"] for c in docs})
    emps: dict = {}
    if emp_ids:
        async for u in users_col.find(
            {"id": {"$in": emp_ids}},
            {"_id": 0, "id": 1, "name": 1, "employee_code": 1, "department": 1},
        ):
            emps[u["id"]] = u
    out = []
    for c in docs:
        emp = emps.get(c["employee_id"], {})
        out.append({
            "id": c.get("id"),
            "name": emp.get("name", "?"),
            "employee_code": emp.get("employee_code", ""),
            "department": emp.get("department", ""),
            "meal": c.get("meal"),
            "is_walk_in": c.get("is_walk_in", False),
            "scanned_at": c.get("scanned_at"),
        })
    return out


@api.post(
    "/counter/manual",
    response_model=CheckInResult,
    dependencies=[Depends(rate_limit("counter-checkin", max_requests=60))],
)
async def counter_manual(body: ManualCheckInIn, user=Depends(require_roles("counter", "admin"))):
    emp = await users_col.find_one({"id": body.employee_id})
    if not emp:
        return CheckInResult(status="invalid", message="Employee not found")
    return await _do_checkin(emp, body.meal, _today_iso(), user["id"])


@api.post(
    "/counter/walkin",
    response_model=CheckInResult,
    dependencies=[Depends(rate_limit("counter-checkin", max_requests=60))],
)
async def counter_walkin(body: WalkInIn, user=Depends(require_roles("counter", "admin"))):
    d = body.date or _today_iso()
    try:
        wd = date.fromisoformat(d).weekday()
    except ValueError:
        return CheckInResult(status="invalid", message="Invalid date")
    if wd == 5:
        return CheckInResult(status="walkin_blocked", message="Walk-ins are not allowed on Saturday.")
    if wd == 6:
        return CheckInResult(status="walkin_blocked", message="Walk-ins are not allowed on Sunday.")
    emp = await users_col.find_one({"id": body.employee_id})
    if not emp:
        return CheckInResult(status="invalid", message="Employee not found")
    return await _do_checkin(emp, body.meal, d, user["id"], force_walkin=True)


# ---------------- Admin dashboards / reports ----------------
def _parse_iso_date(d: str) -> date:
    try:
        return date.fromisoformat(d)
    except ValueError:
        raise HTTPException(400, "date must be YYYY-MM-DD")


@api.get("/admin/counts/{d}")
async def admin_counts(d: str, user=Depends(require_roles("admin"))):
    _parse_iso_date(d)
    active_total = await users_col.count_documents({"role": "employee", "status": "active"})
    holiday = await _is_holiday(d)
    attendance_count = await attendance_col.count_documents({"date": d, "status": "in"})
    cutoff = await _get_attendance_cutoff_str()
    per_meal = []
    for m in MEALS:
        ci_count = await checkins_col.count_documents({"date": d, "meal": m["key"]})
        walkin_count = await checkins_col.count_documents({"date": d, "meal": m["key"], "is_walk_in": True})
        per_meal.append({
            "meal": m["key"],
            "name": m["name"],
            "cutoff_time": cutoff,
            "checked_in_count": ci_count,
            "walkin_count": walkin_count,
            # Declared-in employees who have not yet collected this meal.
            "no_show_count": max(attendance_count - (ci_count - walkin_count), 0),
        })
    return {
        "date": d,
        "is_holiday": holiday is not None,
        "holiday_reason": (holiday or {}).get("reason", ""),
        "total_active_employees": active_total,
        "attendance_count": attendance_count,
        "attendance_cutoff": cutoff,
        "per_meal": per_meal,
    }


async def _report_rows(d: str, meal: str) -> tuple[list, dict]:
    declared = await attendance_col.find({"date": d, "status": "in"}).to_list(5000)
    ci_docs = await checkins_col.find({"date": d, "meal": meal}).to_list(5000)
    ci_by_emp = {c["employee_id"]: c for c in ci_docs}
    emp_ids = {a["employee_id"] for a in declared} | set(ci_by_emp.keys())
    emps = {}
    if emp_ids:
        async for u in users_col.find({"id": {"$in": list(emp_ids)}}, {"password_hash": 0}):
            emps[u["id"]] = u
    rows = []
    seen = set()
    for a in sorted(declared, key=lambda x: (emps.get(x["employee_id"], {}).get("name", "").lower())):
        emp = emps.get(a["employee_id"], {})
        ci = ci_by_emp.get(a["employee_id"])
        rows.append({
            "name": emp.get("name", "?"),
            "employee_code": emp.get("employee_code", ""),
            "department": emp.get("department", ""),
            "is_walk_in": bool(ci and ci.get("is_walk_in")),
            "checked_in": bool(ci),
        })
        seen.add(a["employee_id"])
    # Add walk-ins collected by people who never declared in.
    for eid, ci in ci_by_emp.items():
        if eid in seen:
            continue
        if not ci.get("is_walk_in"):
            continue
        emp = emps.get(eid, {})
        rows.append({
            "name": emp.get("name", "?"),
            "employee_code": emp.get("employee_code", ""),
            "department": emp.get("department", ""),
            "is_walk_in": True,
            "checked_in": True,
        })
    stats = {
        "declared_in": len(declared),
        "checked_in": len(ci_docs),
        "walk_ins": sum(1 for c in ci_docs if c.get("is_walk_in")),
    }
    return rows, stats


@api.get("/admin/report/{d}/{meal}/pdf")
async def report_pdf(d: str, meal: str, user=Depends(require_roles("admin"))):
    _parse_iso_date(d)
    if meal not in MEAL_KEYS:
        raise HTTPException(404, "Unknown meal")
    rows, stats = await _report_rows(d, meal)
    cutoff = await _get_attendance_cutoff_str()
    header = f"{MEAL_NAME[meal]} \u2013 {d}"
    meta = f"Cutoff: {cutoff} \u2022 Declared in: {stats['declared_in']} \u2022 Collected: {stats['checked_in']} \u2022 Walk-ins: {stats['walk_ins']}"
    data = await run_in_threadpool(generate_pdf, rows, header, meta)
    return Response(content=data, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="report_{d}_{meal}.pdf"'
    })


@api.get("/admin/report/{d}/{meal}/excel")
async def report_excel(d: str, meal: str, user=Depends(require_roles("admin"))):
    _parse_iso_date(d)
    if meal not in MEAL_KEYS:
        raise HTTPException(404, "Unknown meal")
    rows, stats = await _report_rows(d, meal)
    cutoff = await _get_attendance_cutoff_str()
    header = f"{MEAL_NAME[meal]} \u2013 {d}"
    meta = f"Cutoff: {cutoff} | Declared in: {stats['declared_in']} | Collected: {stats['checked_in']} | Walk-ins: {stats['walk_ins']}"
    data = await run_in_threadpool(generate_excel, rows, header, meta)
    return Response(content=data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={
        "Content-Disposition": f'attachment; filename="report_{d}_{meal}.xlsx"'
    })


@api.get("/admin/report/{d}/{meal}/list")
async def report_list(d: str, meal: str, user=Depends(require_roles("admin"))):
    _parse_iso_date(d)
    if meal not in MEAL_KEYS:
        raise HTTPException(404, "Unknown meal")
    rows, stats = await _report_rows(d, meal)
    return {"rows": rows, "stats": stats}


@api.get("/admin/reconciliation/{d}")
async def reconciliation(d: str, user=Depends(require_roles("admin"))):
    _parse_iso_date(d)
    out = []
    for m in MEALS:
        rows, stats = await _report_rows(d, m["key"])
        no_shows = [r for r in rows if not r["checked_in"]]
        out.append({
            "meal": m["key"], "name": m["name"],
            "declared_in": stats["declared_in"], "checked_in": stats["checked_in"],
            "walk_ins": stats["walk_ins"], "no_show_count": len(no_shows),
            "no_shows": no_shows[:100],
        })
    return {"date": d, "per_meal": out}


@api.get("/admin/audit-log")
async def audit_log(response: Response, offset: int = 0, limit: int = 500, user=Depends(require_roles("admin"))):
    limit = max(1, min(limit, 500))
    offset = max(0, offset)
    total = await audit_col.count_documents({})
    docs = await audit_col.find({}, {"_id": 0}).sort("ts", -1).skip(offset).limit(limit).to_list(limit)
    user_ids: set[str] = set()
    for doc in docs:
        actor_id = doc.get("actor_id")
        if actor_id:
            user_ids.add(actor_id)
        entity = doc.get("entity") or ""
        if entity.startswith("user:"):
            user_ids.add(entity.split(":", 1)[1])
    users_by_id: dict[str, dict] = {}
    if user_ids:
        async for u in users_col.find(
            {"id": {"$in": list(user_ids)}},
            {"_id": 0, "id": 1, "name": 1, "email": 1, "employee_code": 1},
        ):
            users_by_id[u["id"]] = u
    for doc in docs:
        actor = users_by_id.get(doc.get("actor_id"))
        doc["actor_name"] = (actor or {}).get("name")
        doc["actor_email"] = (actor or {}).get("email")
        entity = doc.get("entity") or ""
        if entity.startswith("user:"):
            target = users_by_id.get(entity.split(":", 1)[1])
            if target:
                code = target.get("employee_code") or target.get("email") or ""
                doc["entity_label"] = f"{target.get('name')} ({code})" if code else target.get("name")
            else:
                doc["entity_label"] = "Deleted user"
        elif entity.startswith("email:"):
            doc["entity_label"] = entity.split(":", 1)[1]
        elif entity.startswith("holiday:"):
            doc["entity_label"] = f"Holiday {entity.split(':', 1)[1]}"
        elif entity.startswith("webauthn:"):
            doc["entity_label"] = "Passkey"
        else:
            doc["entity_label"] = entity or "—"
    _paginate(response, total, offset, limit)
    return docs


@api.get("/admin/emails-log")
async def emails_log(response: Response, offset: int = 0, limit: int = 100, user=Depends(require_roles("admin"))):
    limit = max(1, min(limit, 200))
    offset = max(0, offset)
    total = await emails_col.count_documents({})
    docs = await emails_col.find({}, {"_id": 0, "created_at": 0}).sort("ts", -1).skip(offset).limit(limit).to_list(limit)
    _paginate(response, total, offset, limit)
    return docs


@api.get("/admin/settings")
async def admin_get_settings(user=Depends(require_roles("admin"))):
    return await settings_service.get_public_admin()


@api.get("/admin/settings/runtime")
async def admin_get_runtime(user=Depends(require_roles("admin"))):
    return settings_service.get_runtime_digest()


@api.patch(
    "/admin/settings",
    dependencies=[Depends(require_csrf), Depends(rate_limit("admin-settings", max_requests=20))],
)
async def admin_patch_settings(body: AdminSettingsPatchIn, user=Depends(require_roles("admin"))):
    try:
        result = await settings_service.patch_settings(body.model_dump(exclude_unset=True))
    except ValueError as err:
        raise HTTPException(400, str(err)) from err
    audit_meta = result.pop("_audit_meta", {})
    await _audit("update_settings", user["id"], "app_settings", audit_meta)
    return result


@api.post(
    "/admin/settings/test-email",
    dependencies=[Depends(require_csrf), Depends(rate_limit("admin-test-email", max_requests=5))],
)
async def admin_test_email(body: AdminTestEmailIn, background: BackgroundTasks, user=Depends(require_roles("admin"))):
    await settings_service.refresh_cache()
    if not settings_service.get().sendgrid_api_key:
        raise HTTPException(400, "SendGrid API key is not configured")
    background.add_task(_dispatch_email, send_test_email, body.to.lower())
    await _audit("test_email", user["id"], f"email:{body.to.lower()}")
    return {"ok": True, "to": body.to.lower()}


@api.post(
    "/admin/settings/generate-vapid",
    dependencies=[Depends(require_csrf), Depends(rate_limit("admin-vapid", max_requests=5))],
)
async def admin_generate_vapid(user=Depends(require_roles("admin"))):
    keys = await settings_service.store_generated_vapid()
    await _audit("generate_vapid", user["id"], "app_settings", {"vapid_public_key": "rotated"})
    return keys


@api.get("/admin/audit/verify-chain")
async def audit_verify_chain(user=Depends(require_roles("admin"))):
    """Verify audit log hash-chain integrity (tamper detection)."""
    prev_hash = "0" * 64
    checked = 0
    async for doc in audit_col.find({}, {"_id": 0}).sort("ts", 1):
        checked += 1
        expected_prev = doc.get("prev_hash")
        if expected_prev != prev_hash:
            return {"ok": False, "checked": checked, "broken_at": doc.get("id"), "reason": "prev_hash mismatch"}
        payload = {
            "action": doc.get("action"),
            "actor_id": doc.get("actor_id"),
            "entity": doc.get("entity"),
            "meta": doc.get("meta") or {},
            "ts": doc.get("ts"),
            "prev_hash": doc.get("prev_hash"),
        }
        canonical = json.dumps(payload, sort_keys=True, default=str)
        expected = hashlib.sha256(f"{prev_hash}:{canonical}".encode()).hexdigest()
        if doc.get("entry_hash") != expected:
            return {"ok": False, "checked": checked, "broken_at": doc.get("id"), "reason": "entry_hash mismatch"}
        prev_hash = doc["entry_hash"]
    return {"ok": True, "checked": checked}


# ---------------- Meta / Health ----------------
@api.get("/meta/today")
async def business_today():
    """Canonical business-timezone calendar date for frontend alignment."""
    return {"date": _today_iso(), "tz": settings_service.get().business_tz}


@api.get("/")
async def root():
    return {"service": "meal-register", "status": "ok"}


@api.get("/health")
async def health():
    try:
        await mongo_client.admin.command("ping")
    except PyMongoError:
        log.exception("health check: mongo ping failed")
        return Response(
            content='{"service":"meal-register","status":"unhealthy","db":"down"}',
            media_type="application/json",
            status_code=503,
        )
    return {"service": "meal-register", "status": "ok", "db": "up"}


# ---------------- Mount ----------------
app.include_router(api)

def _cors_origins() -> List[str]:
    raw = os.environ.get("CORS_ORIGINS", "").strip()
    environment = os.environ.get("ENVIRONMENT", "development").lower()
    if not raw:
        if environment == "production":
            log.error("CORS_ORIGINS must be set explicitly when ENVIRONMENT=production")
            return []
        log.warning("CORS_ORIGINS not set; defaulting to localhost dev origins")
        return ["http://localhost:3000", "http://localhost:3010"]
    origins = [o.strip() for o in raw.split(",") if o.strip()]
    if "*" in origins:
        if environment == "production":
            log.error("CORS_ORIGINS='*' is not allowed when ENVIRONMENT=production; refusing wildcard")
            return [o for o in origins if o != "*"]
        log.warning("CORS_ORIGINS is '*'; this disables origin restrictions and is unsafe in production")
    return origins


app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=_cors_origins(),
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Total-Count", "X-Has-More"],
)


@app.on_event("shutdown")
async def _shutdown():
    if scheduler.running:
        scheduler.shutdown(wait=False)
    mongo_client.close()
