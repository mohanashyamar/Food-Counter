"""Pydantic models for the Meal Registration app."""
from pydantic import BaseModel, Field, EmailStr, ConfigDict
from typing import Optional, List, Literal
from datetime import datetime, timezone
import uuid


def _uid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


Role = Literal["admin", "counter", "employee"]
MealKey = Literal["breakfast", "lunch", "snacks"]


# ---------- Auth / User ----------
class LoginIn(BaseModel):
    """Login identifier is usually an email; provisional bootstrap uses ``admin``."""
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class TokenOut(BaseModel):
    """Auth success payload. Session is established via httpOnly cookie; no JS token."""
    role: Role
    must_reset_password: bool = False
    must_complete_setup: bool = False
    name: str
    id: str
    mfa_required: bool = False
    mfa_enrollment_required: bool = False
    # Deprecated: kept empty for older clients; do not put session secrets here.
    access_token: str = ""
    token_type: str = "session"


class PublicUserOut(BaseModel):
    """Allowlisted user fields safe to return from ``/auth/me`` (no session secrets)."""
    id: str
    email: Optional[str] = None
    name: str
    role: Role
    employee_code: Optional[str] = None
    department: Optional[str] = None
    status: Optional[str] = None
    password_set: bool = False
    must_complete_setup: bool = False
    must_reset_password: bool = False
    mfa_enabled: bool = False
    mfa_required: bool = False
    mfa_enrollment_required: bool = False


class CompleteSetupIn(BaseModel):
    """Replace provisional admin credentials with a real email + password."""
    email: EmailStr
    new_password: str = Field(min_length=8, max_length=128)
    name: Optional[str] = Field(default=None, max_length=120)


class FirstLoginIn(BaseModel):
    email: EmailStr
    temp_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=1, max_length=2048)
    new_password: str = Field(min_length=8, max_length=128)


class ResetMfaIn(BaseModel):
    token: str = Field(min_length=1, max_length=2048)


class ChangePasswordIn(BaseModel):
    old_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class MfaCodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=64)


class WebAuthnLoginOptionsIn(BaseModel):
    email: EmailStr


class WebAuthnCredentialIn(BaseModel):
    """Browser PublicKeyCredential JSON (create or get)."""
    model_config = ConfigDict(extra="allow")
    id: str
    rawId: Optional[str] = None
    type: str = "public-key"
    response: dict
    authenticatorAttachment: Optional[str] = None
    clientExtensionResults: Optional[dict] = None


class WebAuthnRegisterVerifyIn(BaseModel):
    challenge_id: str = Field(min_length=8, max_length=64)
    device_label: str = Field(min_length=1, max_length=64)
    credential: WebAuthnCredentialIn


class WebAuthnLoginVerifyIn(BaseModel):
    challenge_id: str = Field(min_length=8, max_length=64)
    email: Optional[EmailStr] = None
    credential: WebAuthnCredentialIn


# ---------- Admin settings ----------
class AdminSettingsPatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    from_email: Optional[EmailStr] = None
    from_name: Optional[str] = Field(default=None, max_length=120)
    sendgrid_sandbox: Optional[bool] = None
    sendgrid_api_key: Optional[str] = Field(default=None, max_length=256)
    clear_sendgrid_key: bool = False
    vapid_public_key: Optional[str] = Field(default=None, max_length=256)
    vapid_private_key: Optional[str] = Field(default=None, max_length=4096)
    clear_vapid_private: bool = False
    vapid_subject: Optional[str] = Field(default=None, max_length=256)
    push_reminders_enabled: Optional[bool] = None
    push_reminder_lead_minutes: Optional[int] = Field(default=None, ge=1, le=180)
    business_tz: Optional[str] = Field(default=None, max_length=64)
    passkeys_enabled: Optional[bool] = None


class AdminTestEmailIn(BaseModel):
    to: EmailStr


# ---------- Employee / User ----------
class EmployeeIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    employee_code: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")
    email: EmailStr
    department: str = Field(min_length=1, max_length=120)
    phone: Optional[str] = Field(default="", max_length=32)
    role: Role = "employee"


class EmployeeOut(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    employee_code: str
    email: EmailStr
    department: str
    phone: Optional[str] = ""
    role: Role
    status: Literal["active", "inactive"] = "active"
    password_set: bool = False
    created_at: datetime


class EmployeePatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    department: Optional[str] = Field(default=None, min_length=1, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=32)
    status: Optional[Literal["active", "inactive"]] = None
    role: Optional[Role] = None
    email: Optional[EmailStr] = None
    employee_code: Optional[str] = Field(
        default=None, min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$"
    )
    new_password: Optional[str] = Field(default=None, min_length=8, max_length=128)


# ---------- Meal Config ----------
class MealTypeOut(BaseModel):
    key: MealKey
    name: str
    cutoff_time: str  # HH:MM


class MealCutoffUpdate(BaseModel):
    cutoff_time: str  # HH:MM


# ---------- Holidays ----------
class HolidayIn(BaseModel):
    date: str  # YYYY-MM-DD
    reason: Optional[str] = ""


class HolidayOut(BaseModel):
    id: str
    date: str
    reason: Optional[str] = ""


# ---------- Registrations ----------
class RegistrationOut(BaseModel):
    id: str
    employee_id: str
    date: str  # YYYY-MM-DD
    meal: MealKey
    registered_at: datetime
    status: Literal["active", "cancelled"] = "active"


class BulkRegisterIn(BaseModel):
    start_date: str  # YYYY-MM-DD
    end_date: str    # YYYY-MM-DD
    meals: List[MealKey]
    exclude_holidays: bool = True
    include_weekends: bool = False  # Saturday only in some offices; keep False by default


class MealStatusForDay(BaseModel):
    meal: MealKey
    name: str
    cutoff_time: str
    registered: bool
    registration_id: Optional[str] = None
    can_register: bool  # false if cutoff passed or holiday or past date
    lock_reason: Optional[str] = None  # 'cutoff', 'holiday', 'past'


class DayStatus(BaseModel):
    date: str
    is_holiday: bool
    holiday_reason: Optional[str] = ""
    meals: List[MealStatusForDay]


# ---------- Attendance (daily in/out) ----------
AttendanceStatus = Literal["in", "out", "undeclared"]


class AttendanceDayStatus(BaseModel):
    date: str  # YYYY-MM-DD
    status: AttendanceStatus
    is_holiday: bool
    holiday_reason: Optional[str] = ""
    can_declare: bool  # false if cutoff, holiday, past, or weekend
    lock_reason: Optional[str] = None  # 'cutoff', 'holiday', 'past', 'weekend'
    cutoff_time: str  # HH:MM
    has_collection: bool = False  # true if any meal was collected this date
    can_mark_out: bool = True  # false when collection exists (self-service)


class BulkAttendanceIn(BaseModel):
    start_date: str  # YYYY-MM-DD
    end_date: str    # YYYY-MM-DD
    exclude_holidays: bool = True
    include_weekends: bool = False  # ignored: Sat/Sun are never bulk-declarable


class AttendanceCutoffUpdate(BaseModel):
    cutoff_time: str  # HH:MM


class AdminAttendanceOverrideIn(BaseModel):
    """Admin force-set of an employee's daily declaration (bypasses cutoff when force=True)."""
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    status: Literal["in", "out"]
    force: bool = True


class LateArrivalRequestIn(BaseModel):
    """Employee request to be marked Coming in after declaration is locked."""
    reason: str = Field(default="", max_length=280)


class LateArrivalDecideIn(BaseModel):
    decision: Literal["approve", "deny"]
    note: str = Field(default="", max_length=280)


class LateArrivalRequestOut(BaseModel):
    id: str
    employee_id: str
    employee_name: str = ""
    employee_code: str = ""
    date: str
    status: Literal["pending", "approved", "denied"]
    reason: str = ""
    admin_note: str = ""
    requested_at: str
    decided_at: Optional[str] = None
    decided_by: Optional[str] = None


class SelfCollectIn(BaseModel):
    meal: MealKey
    walk_in: bool = False  # explicit opt-in when not declared and weekday allows


# ---------- Check-in / QR ----------
class QRScanIn(BaseModel):
    token: str
    meal: MealKey


class ManualCheckInIn(BaseModel):
    employee_id: str
    meal: MealKey


class WalkInIn(BaseModel):
    employee_id: str
    meal: MealKey
    date: str  # YYYY-MM-DD (today usually)


class CheckInResult(BaseModel):
    status: Literal["ok", "duplicate", "walkin_required", "walkin_blocked", "invalid", "inactive", "error"]
    message: str
    employee: Optional[dict] = None
    checkin_id: Optional[str] = None
    is_walk_in: bool = False


# ---------- Push notifications ----------
class PushSubscriptionKeys(BaseModel):
    p256dh: str
    auth: str


class PushSubscriptionIn(BaseModel):
    endpoint: str
    keys: PushSubscriptionKeys


# ---------- Reports ----------
class ReconciliationRow(BaseModel):
    meal: MealKey
    name: str
    registered_count: int
    checked_in_count: int
    walkin_count: int
    no_show_count: int


class CountsOut(BaseModel):
    date: str
    total_active_employees: int
    per_meal: List[dict]
