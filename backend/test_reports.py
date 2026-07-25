"""Unit tests for report export sanitization."""
from __future__ import annotations

from openpyxl import load_workbook

from reports import generate_excel, sanitize_spreadsheet_cell


def test_sanitize_prefixes_formula_chars() -> None:
    assert sanitize_spreadsheet_cell("=cmd|/c calc") == "'=cmd|/c calc"
    assert sanitize_spreadsheet_cell("+1") == "'+1"
    assert sanitize_spreadsheet_cell("-1") == "'-1"
    assert sanitize_spreadsheet_cell("@sum") == "'@sum"
    assert sanitize_spreadsheet_cell("Alice") == "Alice"


def test_excel_export_sanitizes_name_cell() -> None:
    payload = generate_excel(
        [{"name": "=HYPERLINK(\"http://evil\")", "employee_code": "E1", "department": "Eng"}],
        "Daily report",
    )
    wb = load_workbook(filename=__import__("io").BytesIO(payload))
    ws = wb.active
    names = [row[1].value for row in ws.iter_rows(min_row=1, max_col=2) if row[1].value]
    assert any(isinstance(v, str) and v.startswith("'=") for v in names)
