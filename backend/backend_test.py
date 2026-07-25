"""Comprehensive backend API tests for Meal Registration & Headcount App.

Tests all user stories from US-E1 to US-C5 plus role guarding.
"""
import requests
import sys
from datetime import date, timedelta
from typing import Optional

BASE_URL = "https://counter-meals.preview.emergentagent.com/api"

class APITester:
    def __init__(self):
        self.tests_run = 0
        self.tests_passed = 0
        self.tests_failed = 0
        self.admin_token = None
        self.counter_token = None
        self.employee_token = None
        self.employee_id = None
        self.failures = []

    def test(self, name: str, fn):
        """Run a single test"""
        self.tests_run += 1
        print(f"\n{'='*60}")
        print(f"TEST {self.tests_run}: {name}")
        print('='*60)
        try:
            fn()
            self.tests_passed += 1
            print(f"✅ PASSED: {name}")
            return True
        except AssertionError as e:
            self.tests_failed += 1
            self.failures.append({"test": name, "error": str(e)})
            print(f"❌ FAILED: {name}")
            print(f"   Error: {e}")
            return False
        except Exception as e:
            self.tests_failed += 1
            self.failures.append({"test": name, "error": f"Exception: {str(e)}"})
            print(f"❌ FAILED: {name}")
            print(f"   Exception: {e}")
            return False

    def login(self, email: str, password: str) -> tuple[str, dict]:
        """Login and return token + user data"""
        resp = requests.post(f"{BASE_URL}/auth/login", json={"email": email, "password": password})
        assert resp.status_code == 200, f"Login failed: {resp.status_code} {resp.text}"
        data = resp.json()
        assert "access_token" in data, "No access_token in response"
        return data["access_token"], data

    def get(self, endpoint: str, token: Optional[str] = None, expected_status: int = 200):
        """GET request"""
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        resp = requests.get(f"{BASE_URL}{endpoint}", headers=headers)
        assert resp.status_code == expected_status, f"GET {endpoint} returned {resp.status_code}, expected {expected_status}. Body: {resp.text}"
        return resp.json() if resp.status_code == 200 else resp

    def post(self, endpoint: str, data: dict, token: Optional[str] = None, expected_status: int = 200):
        """POST request"""
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        resp = requests.post(f"{BASE_URL}{endpoint}", json=data, headers=headers)
        assert resp.status_code == expected_status, f"POST {endpoint} returned {resp.status_code}, expected {expected_status}. Body: {resp.text}"
        return resp.json() if resp.status_code in (200, 201) else resp

    def delete(self, endpoint: str, token: Optional[str] = None, expected_status: int = 200):
        """DELETE request"""
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        resp = requests.delete(f"{BASE_URL}{endpoint}", headers=headers)
        assert resp.status_code == expected_status, f"DELETE {endpoint} returned {resp.status_code}, expected {expected_status}. Body: {resp.text}"
        return resp.json() if resp.status_code == 200 else resp

    def patch(self, endpoint: str, data: dict, token: Optional[str] = None, expected_status: int = 200):
        """PATCH request"""
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        resp = requests.patch(f"{BASE_URL}{endpoint}", json=data, headers=headers)
        assert resp.status_code == expected_status, f"PATCH {endpoint} returned {resp.status_code}, expected {expected_status}. Body: {resp.text}"
        return resp.json() if resp.status_code == 200 else resp

    # ========== US-E1: Auth ==========
    def test_auth_employee(self):
        """US-E1: Login as employee alice@demo.com"""
        token, data = self.login("alice@demo.com", "Emp@12345")
        assert data["role"] == "employee", f"Expected role employee, got {data['role']}"
        assert data["must_reset_password"] == False, "Employee should not need password reset"
        self.employee_token = token
        self.employee_id = data["id"]
        print(f"   Employee token obtained, ID: {self.employee_id}")

    def test_auth_admin(self):
        """US-E1: Login as admin@demo.com"""
        token, data = self.login("admin@demo.com", "Admin@123")
        assert data["role"] == "admin", f"Expected role admin, got {data['role']}"
        self.admin_token = token
        print(f"   Admin token obtained")

    def test_auth_counter(self):
        """US-E1: Login as counter@demo.com"""
        token, data = self.login("counter@demo.com", "Counter@123")
        assert data["role"] == "counter", f"Expected role counter, got {data['role']}"
        self.counter_token = token
        print(f"   Counter token obtained")

    # ========== US-E2: Today view ==========
    def test_today_view(self):
        """US-E2: GET /meals/today returns 3 meals with correct structure"""
        data = self.get("/meals/today", self.employee_token)
        assert "meals" in data, "No meals field in response"
        assert len(data["meals"]) == 3, f"Expected 3 meals, got {len(data['meals'])}"
        meal_keys = {m["meal"] for m in data["meals"]}
        assert meal_keys == {"breakfast", "lunch", "snacks"}, f"Unexpected meal keys: {meal_keys}"
        for m in data["meals"]:
            assert "cutoff_time" in m, f"Missing cutoff_time in meal {m['meal']}"
            assert "registered" in m, f"Missing registered in meal {m['meal']}"
            assert "can_register" in m, f"Missing can_register in meal {m['meal']}"
        print(f"   Today view OK: {data['date']}, holiday={data['is_holiday']}")

    def test_register_meal(self):
        """US-E2: Register for lunch today"""
        today = date.today().isoformat()
        data = self.post(f"/meals/{today}/lunch/register", {}, self.employee_token)
        assert "id" in data, "No registration ID returned"
        print(f"   Registered for lunch: {data['id']}")

    def test_cancel_meal(self):
        """US-E2: Cancel lunch registration"""
        today = date.today().isoformat()
        data = self.delete(f"/meals/{today}/lunch/register", self.employee_token)
        assert data.get("cancelled") >= 0, "Cancel response invalid"
        print(f"   Cancelled lunch registration")

    # ========== US-E3: Cutoff enforcement ==========
    def test_cutoff_past_date(self):
        """US-E3: Try to register for yesterday's lunch → 400"""
        yesterday = (date.today() - timedelta(days=1)).isoformat()
        resp = requests.post(
            f"{BASE_URL}/meals/{yesterday}/lunch/register",
            headers={"Authorization": f"Bearer {self.employee_token}"}
        )
        assert resp.status_code == 400, f"Expected 400 for past date, got {resp.status_code}"
        assert "past" in resp.text.lower(), f"Expected 'past' in error message, got: {resp.text}"
        print(f"   Correctly blocked past date registration")

    # ========== US-E4: Bulk register ==========
    def test_bulk_register(self):
        """US-E4: Bulk register for next 4 days, lunch only"""
        start = (date.today() + timedelta(days=1)).isoformat()
        end = (date.today() + timedelta(days=4)).isoformat()
        data = self.post("/meals/bulk-register", {
            "start_date": start,
            "end_date": end,
            "meals": ["lunch"],
            "exclude_holidays": True,
            "include_weekends": False
        }, self.employee_token)
        assert "created" in data, "No created count in bulk register response"
        print(f"   Bulk registered: {data['created']} meals, skipped: {len(data.get('skipped', []))}")

    def test_history_after_bulk(self):
        """US-E4: Verify /me/history shows new registrations"""
        data = self.get("/me/history", self.employee_token)
        assert isinstance(data, list), "History should be a list"
        assert len(data) > 0, "History should have at least one entry after bulk register"
        print(f"   History has {len(data)} entries")

    # ========== US-E5: My QR ==========
    def test_my_qr(self):
        """US-E5: GET /me/qr-code returns token"""
        data = self.get("/me/qr-code", self.employee_token)
        assert "token" in data, "No token in QR response"
        assert "employee_id" in data, "No employee_id in QR response"
        print(f"   QR token obtained for employee {data['employee_id']}")

    # ========== US-E6: History ==========
    def test_history(self):
        """US-E6: GET /me/history returns registrations"""
        data = self.get("/me/history", self.employee_token)
        assert isinstance(data, list), "History should be a list"
        print(f"   History retrieved: {len(data)} entries")

    # ========== US-E7: Forgot password ==========
    def test_forgot_password(self):
        """US-E7: POST /auth/forgot-password with admin@demo.com"""
        data = self.post("/auth/forgot-password", {"email": "admin@demo.com"})
        assert data.get("ok") == True, "Forgot password should return ok:true"
        print(f"   Forgot password email sent (sandbox mode)")

    # ========== US-A1: Admin dashboard ==========
    def test_admin_counts(self):
        """US-A1: GET /admin/counts/{today} returns KPIs"""
        today = date.today().isoformat()
        data = self.get(f"/admin/counts/{today}", self.admin_token)
        assert "total_active_employees" in data, "Missing total_active_employees"
        assert "per_meal" in data, "Missing per_meal"
        assert len(data["per_meal"]) == 3, f"Expected 3 meals in per_meal, got {len(data['per_meal'])}"
        for m in data["per_meal"]:
            assert "registered_count" in m, f"Missing registered_count in {m['meal']}"
            assert "checked_in_count" in m, f"Missing checked_in_count in {m['meal']}"
        print(f"   Admin counts OK: {data['total_active_employees']} active employees")

    # ========== US-A2: Employees page ==========
    def test_admin_employees_list(self):
        """US-A2: GET /admin/employees returns list"""
        data = self.get("/admin/employees", self.admin_token)
        assert isinstance(data, list), "Employees should be a list"
        assert len(data) >= 7, f"Expected at least 7 seeded users, got {len(data)}"
        print(f"   Employees list: {len(data)} users")

    # ========== US-A3: Add single employee ==========
    def test_admin_add_employee(self):
        """US-A3: POST /admin/employees to add Test User"""
        import random
        rand = random.randint(1000, 9999)
        data = self.post("/admin/employees", {
            "name": f"Test User {rand}",
            "employee_code": f"TEST{rand}",
            "email": f"test{rand}@corp.com",
            "department": "QA",
            "phone": ""
        }, self.admin_token)
        assert "id" in data, "No ID returned for new employee"
        assert "temp_password" in data, "No temp_password returned"
        print(f"   Added employee: {data['id']}, temp_password: {data['temp_password']}")
        self.test_employee_id = data["id"]

    # ========== US-A4: Deactivate employee ==========
    def test_admin_deactivate_employee(self):
        """US-A4: PATCH /admin/employees/{id} to deactivate"""
        if not hasattr(self, 'test_employee_id'):
            print("   Skipping: no test employee created")
            return
        data = self.patch(f"/admin/employees/{self.test_employee_id}", {"status": "inactive"}, self.admin_token)
        assert data.get("ok") == True, "Deactivate should return ok:true"
        print(f"   Deactivated employee {self.test_employee_id}")

    def test_admin_reactivate_employee(self):
        """US-A4: PATCH /admin/employees/{id} to reactivate"""
        if not hasattr(self, 'test_employee_id'):
            print("   Skipping: no test employee created")
            return
        data = self.patch(f"/admin/employees/{self.test_employee_id}", {"status": "active"}, self.admin_token)
        assert data.get("ok") == True, "Reactivate should return ok:true"
        print(f"   Reactivated employee {self.test_employee_id}")

    # ========== US-A5: Regenerate password ==========
    def test_admin_regenerate_password(self):
        """US-A5: POST /admin/employees/{id}/regenerate-password"""
        # Use alice's ID
        employees = self.get("/admin/employees", self.admin_token)
        alice = next((e for e in employees if e["email"] == "alice@demo.com"), None)
        assert alice, "Alice not found in employees list"
        data = self.post(f"/admin/employees/{alice['id']}/regenerate-password", {}, self.admin_token)
        assert "temp_password" in data, "No temp_password in regenerate response"
        print(f"   Regenerated password for Alice: {data['temp_password']}")

    # ========== US-A6: CSV bulk upload ==========
    def test_admin_csv_upload(self):
        """US-A6: POST /admin/employees/bulk-upload with CSV"""
        import random
        rand = random.randint(1000, 9999)
        csv_content = f"""name,employee_code,email,department
CSV User {rand},CSV{rand},csv{rand}@corp.com,Engineering"""
        files = {"file": ("test.csv", csv_content, "text/csv")}
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        resp = requests.post(f"{BASE_URL}/admin/employees/bulk-upload", files=files, headers=headers)
        assert resp.status_code == 200, f"CSV upload failed: {resp.status_code} {resp.text}"
        data = resp.json()
        assert data.get("created_count", 0) >= 1, f"Expected at least 1 created, got {data.get('created_count')}"
        print(f"   CSV upload: {data['created_count']} created, {len(data.get('errors', []))} errors")

    # ========== US-A7: Meal Config ==========
    def test_admin_meal_config(self):
        """US-A7: PATCH /admin/meal-types/lunch to change cutoff"""
        data = self.patch("/admin/meal-types/lunch", {"cutoff_time": "22:00"}, self.admin_token)
        assert data["cutoff_time"] == "22:00", f"Expected cutoff 22:00, got {data['cutoff_time']}"
        print(f"   Updated lunch cutoff to 22:00")

    # ========== US-A8: Holidays ==========
    def test_admin_add_holiday(self):
        """US-A8: POST /admin/holidays to add a holiday"""
        future_date = (date.today() + timedelta(days=2)).isoformat()
        data = self.post("/admin/holidays", {"date": future_date, "reason": "Test Holiday"}, self.admin_token)
        assert "id" in data, "No ID returned for holiday"
        print(f"   Added holiday: {data['id']} on {data['date']}")
        self.test_holiday_id = data["id"]

    def test_admin_list_holidays(self):
        """US-A8: GET /holidays returns list"""
        data = self.get("/holidays", self.admin_token)
        assert isinstance(data, list), "Holidays should be a list"
        print(f"   Holidays list: {len(data)} entries")

    def test_admin_delete_holiday(self):
        """US-A8: DELETE /admin/holidays/{id}"""
        if not hasattr(self, 'test_holiday_id'):
            print("   Skipping: no test holiday created")
            return
        data = self.delete(f"/admin/holidays/{self.test_holiday_id}", self.admin_token)
        assert data.get("deleted", 0) >= 0, "Delete holiday response invalid"
        print(f"   Deleted holiday {self.test_holiday_id}")

    # ========== US-A9: Reports ==========
    def test_admin_report_list(self):
        """US-A9: GET /admin/report/{date}/{meal}/list"""
        today = date.today().isoformat()
        data = self.get(f"/admin/report/{today}/lunch/list", self.admin_token)
        assert "rows" in data, "No rows in report"
        assert "stats" in data, "No stats in report"
        print(f"   Report list: {len(data['rows'])} rows")

    def test_admin_report_pdf(self):
        """US-A9: GET /admin/report/{date}/{meal}/pdf returns PDF"""
        today = date.today().isoformat()
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        resp = requests.get(f"{BASE_URL}/admin/report/{today}/lunch/pdf", headers=headers)
        assert resp.status_code == 200, f"PDF download failed: {resp.status_code}"
        assert len(resp.content) > 0, "PDF content is empty"
        print(f"   PDF download OK: {len(resp.content)} bytes")

    def test_admin_report_excel(self):
        """US-A9: GET /admin/report/{date}/{meal}/excel returns Excel"""
        today = date.today().isoformat()
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        resp = requests.get(f"{BASE_URL}/admin/report/{today}/lunch/excel", headers=headers)
        assert resp.status_code == 200, f"Excel download failed: {resp.status_code}"
        assert len(resp.content) > 0, "Excel content is empty"
        print(f"   Excel download OK: {len(resp.content)} bytes")

    # ========== US-A10: Reconciliation ==========
    def test_admin_reconciliation(self):
        """US-A10: GET /admin/reconciliation/{date}"""
        today = date.today().isoformat()
        data = self.get(f"/admin/reconciliation/{today}", self.admin_token)
        assert "per_meal" in data, "No per_meal in reconciliation"
        assert len(data["per_meal"]) == 3, f"Expected 3 meals, got {len(data['per_meal'])}"
        for m in data["per_meal"]:
            assert "no_show_count" in m, f"Missing no_show_count in {m['meal']}"
        print(f"   Reconciliation OK for {data['date']}")

    # ========== US-A11: Audit log ==========
    def test_admin_audit_log(self):
        """US-A11: GET /admin/audit-log"""
        data = self.get("/admin/audit-log", self.admin_token)
        assert isinstance(data, list), "Audit log should be a list"
        print(f"   Audit log: {len(data)} entries")

    # ========== US-A12: Emails log ==========
    def test_admin_emails_log(self):
        """US-A12: GET /admin/emails-log"""
        data = self.get("/admin/emails-log", self.admin_token)
        assert isinstance(data, list), "Emails log should be a list"
        print(f"   Emails log: {len(data)} entries")

    # ========== US-C1: Counter role redirect (tested via login) ==========
    # Already tested in test_auth_counter

    # ========== US-C2: Counter Scanner page (UI test, skip in backend) ==========
    # Will be tested in frontend

    # ========== US-C3: Manual search ==========
    def test_counter_lookup(self):
        """US-C3: GET /counter/lookup?q=alice"""
        data = self.get("/counter/lookup?q=alice", self.counter_token)
        assert isinstance(data, list), "Lookup should return a list"
        assert len(data) > 0, "Expected at least one result for 'alice'"
        print(f"   Counter lookup: {len(data)} results for 'alice'")

    def test_counter_manual_checkin(self):
        """US-C3: POST /counter/manual to check in alice"""
        # First, register alice for lunch today
        today = date.today().isoformat()
        self.post(f"/meals/{today}/lunch/register", {}, self.employee_token)
        
        # Now manual check-in
        data = self.post("/counter/manual", {"employee_id": self.employee_id, "meal": "lunch"}, self.counter_token)
        assert data["status"] in ["ok", "duplicate"], f"Unexpected status: {data['status']}"
        print(f"   Manual check-in: {data['status']} - {data['message']}")

    # ========== US-C4: Walk-in blocked on Saturday ==========
    def test_counter_walkin_saturday(self):
        """US-C4: POST /counter/walkin with next Saturday → walkin_blocked"""
        # Find next Saturday
        today = date.today()
        days_ahead = (5 - today.weekday()) % 7
        if days_ahead == 0:
            days_ahead = 7
        next_saturday = (today + timedelta(days=days_ahead)).isoformat()
        
        data = self.post("/counter/walkin", {
            "employee_id": self.employee_id,
            "meal": "lunch",
            "date": next_saturday
        }, self.counter_token)
        assert data["status"] == "walkin_blocked", f"Expected walkin_blocked, got {data['status']}"
        print(f"   Walk-in correctly blocked on Saturday: {data['message']}")

    # ========== US-C5: Invalid QR token ==========
    def test_counter_scan_invalid(self):
        """US-C5: POST /counter/scan with tampered token → invalid"""
        data = self.post("/counter/scan", {"token": "invalid_token_12345", "meal": "lunch"}, self.counter_token)
        assert data["status"] == "invalid", f"Expected invalid status, got {data['status']}"
        print(f"   Invalid QR token correctly rejected: {data['message']}")

    # ========== Role guarding ==========
    def test_role_guard_employee_cannot_access_admin(self):
        """Role guard: employee token cannot access /admin/employees → 403"""
        resp = requests.get(f"{BASE_URL}/admin/employees", headers={"Authorization": f"Bearer {self.employee_token}"})
        assert resp.status_code == 403, f"Expected 403, got {resp.status_code}"
        print(f"   Employee correctly blocked from /admin/employees")

    def test_role_guard_counter_cannot_access_admin(self):
        """Role guard: counter token cannot access /admin/counts → 403"""
        today = date.today().isoformat()
        resp = requests.get(f"{BASE_URL}/admin/counts/{today}", headers={"Authorization": f"Bearer {self.counter_token}"})
        assert resp.status_code == 403, f"Expected 403, got {resp.status_code}"
        print(f"   Counter correctly blocked from /admin/counts")

    def test_role_guard_admin_can_access_admin(self):
        """Role guard: admin token can access /admin/counts → 200"""
        today = date.today().isoformat()
        data = self.get(f"/admin/counts/{today}", self.admin_token, expected_status=200)
        assert "total_active_employees" in data, "Admin should access counts"
        print(f"   Admin correctly allowed to access /admin/counts")

    def run_all(self):
        """Run all tests in order"""
        print("\n" + "="*60)
        print("MEAL REGISTRATION & HEADCOUNT APP - BACKEND API TESTS")
        print("="*60)
        
        # Auth tests (must run first to get tokens)
        self.test("US-E1: Employee login", self.test_auth_employee)
        self.test("US-E1: Admin login", self.test_auth_admin)
        self.test("US-E1: Counter login", self.test_auth_counter)
        
        # Employee tests
        self.test("US-E2: Today view", self.test_today_view)
        self.test("US-E2: Register meal", self.test_register_meal)
        self.test("US-E2: Cancel meal", self.test_cancel_meal)
        self.test("US-E3: Cutoff enforcement (past date)", self.test_cutoff_past_date)
        self.test("US-E4: Bulk register", self.test_bulk_register)
        self.test("US-E4: History after bulk", self.test_history_after_bulk)
        self.test("US-E5: My QR code", self.test_my_qr)
        self.test("US-E6: History", self.test_history)
        self.test("US-E7: Forgot password", self.test_forgot_password)
        
        # Admin tests
        self.test("US-A1: Admin counts/dashboard", self.test_admin_counts)
        self.test("US-A2: Admin employees list", self.test_admin_employees_list)
        self.test("US-A3: Admin add employee", self.test_admin_add_employee)
        self.test("US-A4: Admin deactivate employee", self.test_admin_deactivate_employee)
        self.test("US-A4: Admin reactivate employee", self.test_admin_reactivate_employee)
        self.test("US-A5: Admin regenerate password", self.test_admin_regenerate_password)
        self.test("US-A6: Admin CSV bulk upload", self.test_admin_csv_upload)
        self.test("US-A7: Admin meal config", self.test_admin_meal_config)
        self.test("US-A8: Admin add holiday", self.test_admin_add_holiday)
        self.test("US-A8: Admin list holidays", self.test_admin_list_holidays)
        self.test("US-A8: Admin delete holiday", self.test_admin_delete_holiday)
        self.test("US-A9: Admin report list", self.test_admin_report_list)
        self.test("US-A9: Admin report PDF", self.test_admin_report_pdf)
        self.test("US-A9: Admin report Excel", self.test_admin_report_excel)
        self.test("US-A10: Admin reconciliation", self.test_admin_reconciliation)
        self.test("US-A11: Admin audit log", self.test_admin_audit_log)
        self.test("US-A12: Admin emails log", self.test_admin_emails_log)
        
        # Counter tests
        self.test("US-C3: Counter lookup", self.test_counter_lookup)
        self.test("US-C3: Counter manual check-in", self.test_counter_manual_checkin)
        self.test("US-C4: Counter walk-in blocked on Saturday", self.test_counter_walkin_saturday)
        self.test("US-C5: Counter scan invalid token", self.test_counter_scan_invalid)
        
        # Role guarding
        self.test("Role guard: Employee cannot access admin endpoints", self.test_role_guard_employee_cannot_access_admin)
        self.test("Role guard: Counter cannot access admin endpoints", self.test_role_guard_counter_cannot_access_admin)
        self.test("Role guard: Admin can access admin endpoints", self.test_role_guard_admin_can_access_admin)
        
        # Summary
        print("\n" + "="*60)
        print("TEST SUMMARY")
        print("="*60)
        print(f"Total tests: {self.tests_run}")
        print(f"Passed: {self.tests_passed} ✅")
        print(f"Failed: {self.tests_failed} ❌")
        print(f"Success rate: {self.tests_passed/self.tests_run*100:.1f}%")
        
        if self.failures:
            print("\n" + "="*60)
            print("FAILED TESTS:")
            print("="*60)
            for f in self.failures:
                print(f"❌ {f['test']}")
                print(f"   {f['error']}")
        
        return 0 if self.tests_failed == 0 else 1

if __name__ == "__main__":
    tester = APITester()
    sys.exit(tester.run_all())
