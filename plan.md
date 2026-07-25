# Meal Registration & Headcount App — Status

## Phase 1: Core POC — ✅ DONE (13/13 checks pass)
`/app/backend/test_core.py` validated:
- SendGrid email delivery (sandbox)
- QR JWT sign + verify + tamper rejection + PNG render
- Cutoff enforcement (before/after/past/future)
- Walk-in weekday rule (Mon–Fri OK, Sat blocked)
- Bulk CSV parse (dedupe + validation)
- PDF (reportlab) + Excel (openpyxl) report generation

## Phase 2: Full App Build — ✅ DONE (100% test pass)
- 36/36 backend API tests passed (testing_agent_v3)
- All user stories (E1–E7, A1–A12, C1–C5) validated on both backend and UI

### Endpoints
Auth: /api/auth/login, /api/auth/first-login, /api/auth/change-password, /api/auth/forgot-password, /api/auth/reset-password, /api/auth/me
Employees (admin): /api/admin/employees (list/add/patch), /bulk-upload, /{id}/regenerate-password
Meals: /api/meal-types, /api/admin/meal-types/{meal}
Holidays: /api/holidays, /api/admin/holidays (POST/DELETE)
Registration: /api/meals/today, /api/meals/day/{d}, /api/meals/{d}/{meal}/register (POST/DELETE), /api/meals/bulk-register
QR/History: /api/me/qr-code, /api/me/history
Counter: /api/counter/scan, /api/counter/manual, /api/counter/walkin, /api/counter/lookup
Admin: /api/admin/counts/{d}, /api/admin/report/{d}/{meal}/{pdf|excel|list}, /api/admin/reconciliation/{d}, /api/admin/audit-log, /api/admin/emails-log

### Roles / Pages
- Employee: /me/today, /me/upcoming, /me/qr, /me/history
- Admin: /admin (dashboard), /admin/employees, /admin/meals-config, /admin/holidays, /admin/reports, /admin/reconciliation, /admin/audit, /admin/emails
- Counter: /counter (scanner + manual search)

### Seed accounts
- admin@demo.com / Admin@123
- counter@demo.com / Counter@123
- alice/bob/carol/david/eve @demo.com / Emp@12345

### Integrations
- SendGrid (sandbox on by default via SENDGRID_SANDBOX=true; API key provided)
- html5-qrcode (camera scan)
- react-qr-code (display)
- reportlab (PDF), openpyxl (Excel)
- PyJWT (auth JWT + QR JWT), passlib[bcrypt]

## Phase 3+ (future)
- Real email delivery (set SENDGRID_SANDBOX=false + verified sender domain)
- Native mobile wrapper (Capacitor/PWA install prompt)
- Push notifications (FCM)
- Auto-lock scheduler + reminder emails via APScheduler
