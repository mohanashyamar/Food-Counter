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
    password: str


class TokenOut(BaseModel):
    """Auth success payload. Session is established via httpOnly cookie; no JS token."""
    role: Role
    must_reset_password: bool = False
    must_complete_setup: bool = False
    name: str
    id: str
    mfa_required: bool = False
    # Deprecated: kept empty for older clients; do not put session secrets here.
    access_token: str = ""
    token_type: str = "session"


class CompleteSetupIn(BaseModel):
    """Replace provisional admin credentials with a real email + password."""
    email: EmailStr
    new_password: str = Field(min_length=8, max_length=128)
    name: Optional[str] = Field(default=None, max_length=120)


class FirstLoginIn(BaseModel):
    email: EmailStr
    temp_password: str
    new_password: str


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str
    new_password: str


class ChangePasswordIn(BaseModel):
    old_password: str
    new_password: str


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


# ---------- Employee / User ----------
class EmployeeIn(BaseModel):
    name: str
    employee_code: str
    email: EmailStr
    department: str
    phone: Optional[str] = ""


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
    name: Optional[str] = None
    department: Optional[str] = None
    phone: Optional[str] = None
    status: Optional[Literal["active", "inactive"]] = None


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
    can_declare: bool  # false if cutoff passed or holiday or past date
    lock_reason: Optional[str] = None  # 'cutoff', 'holiday', 'past'
    cutoff_time: str  # HH:MM


class BulkAttendanceIn(BaseModel):
    start_date: str  # YYYY-MM-DD
    end_date: str    # YYYY-MM-DD
    exclude_holidays: bool = True
    include_weekends: bool = False  # Saturday only when True; Sunday always skipped


class AttendanceCutoffUpdate(BaseModel):
    cutoff_time: str  # HH:MM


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
