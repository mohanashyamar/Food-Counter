"""
POC test script — validates the failure-prone parts of the Meal Registration app
in isolation before we build the full app.

Covers:
1. SendGrid email delivery (real API call)
2. QR JWT sign + verify + tamper-rejection
3. Cutoff enforcement logic (before/after)
4. Walk-in weekday rule (Mon-Fri OK, Sat blocked)
5. Bulk CSV parse
6. PDF (reportlab) + Excel (openpyxl) report generation

Run: python /app/backend/test_core.py
"""
import os
import io
import csv
import sys
import traceback
from datetime import datetime, date, time, timedelta
from pathlib import Path

from dotenv import load_dotenv
load_dotenv(Path(__file__).parent / '.env')

import jwt
import qrcode
from sendgrid import SendGridAPIClient
from sendgrid.helpers.mail import Mail, MailSettings, SandBoxMode
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors
from openpyxl import Workbook

RESULTS = {}

def record(name, ok, detail=""):
    RESULTS[name] = (ok, detail)
    status = "\u2705 PASS" if ok else "\u274c FAIL"
    print(f"{status}  {name}")
    if detail:
        print(f"        {detail}")

# ------------------------------------------------------------------
# 1. SendGrid email delivery
# ------------------------------------------------------------------
def test_sendgrid():
    api_key = os.environ.get("SENDGRID_API_KEY")
    from_email = os.environ.get("FROM_EMAIL", "noreply@example.com")
    if not api_key:
        record("sendgrid_email_send", False, "SENDGRID_API_KEY missing")
        return
    # Use a controlled test recipient. SendGrid sandbox mode lets us verify
    # the API + auth without actually delivering an email.
    message = Mail(
        from_email=from_email,
        to_emails="test@example.com",
        subject="Meal App - POC test",
        html_content="<p>Temp password: <b>Temp@1234</b></p>"
    )
    # Enable sandbox mode so no real email is sent but auth + payload are validated
    message.mail_settings = MailSettings(sandbox_mode=SandBoxMode(True))
    try:
        sg = SendGridAPIClient(api_key)
        resp = sg.send(message)
        ok = resp.status_code in (200, 201, 202)
        record("sendgrid_email_send", ok, f"status={resp.status_code}")
    except Exception as e:
        record("sendgrid_email_send", False, f"exception: {e}")

# ------------------------------------------------------------------
# 2. QR JWT sign + verify + tamper
# ------------------------------------------------------------------
def test_qr_jwt():
    secret = os.environ.get("JWT_SECRET", "dev-secret-for-tests")
    emp_id = "emp-123"
    payload = {"sub": emp_id, "typ": "qr", "iat": int(datetime.utcnow().timestamp())}
    token = jwt.encode(payload, secret, algorithm="HS256")
    try:
        decoded = jwt.decode(token, secret, algorithms=["HS256"])
        ok1 = decoded.get("sub") == emp_id and decoded.get("typ") == "qr"
    except Exception as e:
        ok1 = False
    record("qr_jwt_sign_verify", ok1, f"decoded sub matches: {ok1}")

    # Tamper the token
    tampered = token[:-4] + ("AAAA" if token[-4:] != "AAAA" else "BBBB")
    try:
        jwt.decode(tampered, secret, algorithms=["HS256"])
        ok2 = False  # should have raised
    except jwt.InvalidTokenError:
        ok2 = True
    except Exception:
        ok2 = True
    record("qr_jwt_tamper_rejected", ok2)

    # Also confirm we can render a QR image without error
    try:
        img = qrcode.make(token)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        record("qr_image_render", len(buf.getvalue()) > 100, f"png bytes: {len(buf.getvalue())}")
    except Exception as e:
        record("qr_image_render", False, f"exception: {e}")

# ------------------------------------------------------------------
# 3. Cutoff enforcement logic
# ------------------------------------------------------------------
def can_register(target_date: date, cutoff_time: time, now: datetime) -> bool:
    """Register allowed only for today (or future) AND before cutoff for that day."""
    if target_date < now.date():
        return False
    if target_date == now.date():
        return now.time() < cutoff_time
    return True  # future days always open

def test_cutoff():
    today = date.today()
    cutoff = time(10, 30)
    # simulate now = 09:00 today
    ok1 = can_register(today, cutoff, datetime.combine(today, time(9, 0))) is True
    # simulate now = 11:00 today
    ok2 = can_register(today, cutoff, datetime.combine(today, time(11, 0))) is False
    # yesterday should always be blocked
    ok3 = can_register(today - timedelta(days=1), cutoff, datetime.combine(today, time(9, 0))) is False
    # tomorrow should be allowed
    ok4 = can_register(today + timedelta(days=1), cutoff, datetime.combine(today, time(23, 0))) is True
    record("cutoff_before_allowed", ok1)
    record("cutoff_after_blocked", ok2)
    record("cutoff_past_date_blocked", ok3)
    record("cutoff_future_date_allowed", ok4)

# ------------------------------------------------------------------
# 4. Walk-in weekday rule
# ------------------------------------------------------------------
def walkin_allowed(d: date) -> bool:
    # Mon=0 .. Sun=6. Allowed Mon-Fri (0..4). Blocked Sat (5). Sun not in scope for this app.
    return d.weekday() in (0, 1, 2, 3, 4)

def test_walkin_rule():
    # find a Monday and a Saturday deterministically
    d = date(2026, 1, 5)  # 2026-01-05 is a Monday
    assert d.weekday() == 0, "expected Monday reference date"
    saturday = date(2026, 1, 10)  # Saturday
    assert saturday.weekday() == 5
    record("walkin_monday_allowed", walkin_allowed(d) is True)
    record("walkin_saturday_blocked", walkin_allowed(saturday) is False)

# ------------------------------------------------------------------
# 5. Bulk CSV parse
# ------------------------------------------------------------------
def parse_employees_csv(csv_text: str):
    """Return list of dicts, deduped by email, with basic validation."""
    reader = csv.DictReader(io.StringIO(csv_text))
    seen_emails = set()
    rows = []
    errors = []
    required = {"name", "employee_code", "email", "department"}
    if not required.issubset({h.strip().lower() for h in (reader.fieldnames or [])}):
        raise ValueError(f"CSV missing required columns. Need {required}")
    for i, row in enumerate(reader, start=2):
        row = {k.strip().lower(): (v or "").strip() for k, v in row.items()}
        if not row.get("email") or "@" not in row["email"]:
            errors.append(f"row {i}: invalid email")
            continue
        if row["email"] in seen_emails:
            errors.append(f"row {i}: duplicate email {row['email']}")
            continue
        seen_emails.add(row["email"])
        rows.append(row)
    return rows, errors

def test_csv_parse():
    csv_text = (
        "name,employee_code,email,department,phone\n"
        "Alice,E001,alice@corp.com,Engineering,9999999999\n"
        "Bob,E002,bob@corp.com,Sales,\n"
        "Alice Dup,E003,alice@corp.com,Engineering,\n"  # duplicate email
        "Bad,E004,not-an-email,HR,\n"                    # bad email
    )
    rows, errors = parse_employees_csv(csv_text)
    ok = len(rows) == 2 and len(errors) == 2
    record("csv_bulk_parse", ok, f"rows={len(rows)} errors={len(errors)}")

# ------------------------------------------------------------------
# 6. PDF + Excel report generation
# ------------------------------------------------------------------
def generate_pdf(path, rows, header):
    doc = SimpleDocTemplate(path, pagesize=A4)
    styles = getSampleStyleSheet()
    story = [Paragraph(header, styles["Title"]), Spacer(1, 12)]
    data = [["#", "Name", "Emp ID", "Dept", "Walk-in?", "Checked-in?"]]
    for i, r in enumerate(rows, start=1):
        data.append([str(i), r["name"], r["employee_code"], r["department"],
                     "Yes" if r.get("is_walk_in") else "No",
                     "Yes" if r.get("checked_in") else "No"])
    t = Table(data, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f97316")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
    ]))
    story.append(t)
    doc.build(story)

def generate_excel(path, rows, header):
    wb = Workbook()
    ws = wb.active
    ws.title = "Report"
    ws.append([header])
    ws.append(["#", "Name", "Emp ID", "Dept", "Walk-in?", "Checked-in?"])
    for i, r in enumerate(rows, start=1):
        ws.append([i, r["name"], r["employee_code"], r["department"],
                   "Yes" if r.get("is_walk_in") else "No",
                   "Yes" if r.get("checked_in") else "No"])
    wb.save(path)

def test_reports():
    rows = [
        {"name": "Alice", "employee_code": "E001", "department": "Eng", "is_walk_in": False, "checked_in": True},
        {"name": "Bob",   "employee_code": "E002", "department": "Sales", "is_walk_in": True,  "checked_in": True},
        {"name": "Carol", "employee_code": "E003", "department": "HR",   "is_walk_in": False, "checked_in": False},
    ]
    header = "Lunch \u2013 2026-01-15 (cutoff 10:30, total registered: 3)"
    pdf_path = "/tmp/meal_report.pdf"
    xlsx_path = "/tmp/meal_report.xlsx"
    try:
        generate_pdf(pdf_path, rows, header)
        record("pdf_generation", os.path.getsize(pdf_path) > 500, f"size={os.path.getsize(pdf_path)}")
    except Exception as e:
        record("pdf_generation", False, f"exception: {e}")
    try:
        generate_excel(xlsx_path, rows, header)
        record("excel_generation", os.path.getsize(xlsx_path) > 500, f"size={os.path.getsize(xlsx_path)}")
    except Exception as e:
        record("excel_generation", False, f"exception: {e}")

# ------------------------------------------------------------------
# Runner
# ------------------------------------------------------------------
if __name__ == "__main__":
    print("\n=== Meal Registration App - Core POC ===\n")
    for fn in (test_sendgrid, test_qr_jwt, test_cutoff, test_walkin_rule, test_csv_parse, test_reports):
        try:
            fn()
        except Exception as e:
            traceback.print_exc()
            record(fn.__name__, False, f"exception: {e}")

    print("\n=== SUMMARY ===")
    failed = [k for k, (ok, _) in RESULTS.items() if not ok]
    if failed:
        print(f"FAILED: {failed}")
        sys.exit(1)
    else:
        print(f"ALL {len(RESULTS)} CHECKS PASSED")
        sys.exit(0)
