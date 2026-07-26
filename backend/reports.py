"""PDF (reportlab) and Excel (openpyxl) report generators."""
import io
from typing import Dict, List

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

_FORMULA_PREFIXES = ("=", "+", "-", "@")


def sanitize_spreadsheet_cell(value: object) -> str:
    """Neutralize Excel/CSV formula injection on user-influenced text cells."""
    text = "" if value is None else str(value)
    if text.startswith(_FORMULA_PREFIXES):
        return f"'{text}"
    return text


def generate_pdf(rows: List[Dict], header: str, meta: str = "") -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=36, bottomMargin=36, leftMargin=36, rightMargin=36)
    styles = getSampleStyleSheet()
    story = [
        Paragraph(f"<b>{header}</b>", styles["Title"]),
    ]
    if meta:
        story += [Paragraph(meta, styles["Normal"])]
    story += [Spacer(1, 12)]
    data = [["#", "Name", "Emp ID", "Department", "Walk-in?", "Checked-in?"]]
    for i, r in enumerate(rows, start=1):
        data.append([
            str(i),
            sanitize_spreadsheet_cell(r.get("name", "")),
            sanitize_spreadsheet_cell(r.get("employee_code", "")),
            sanitize_spreadsheet_cell(r.get("department", "")),
            "Yes" if r.get("is_walk_in") else "No",
            "Yes" if r.get("checked_in") else "No",
        ])
    t = Table(data, repeatRows=1, colWidths=[30, 150, 80, 120, 60, 80])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#003763")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#C8C8C8")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#EAEAEA")]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    story.append(t)
    story += [Spacer(1, 12), Paragraph(f"Total: {len(rows)}", styles["Normal"])]
    doc.build(story)
    return buf.getvalue()


def generate_excel(rows: List[Dict], header: str, meta: str = "") -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Report"
    ws["A1"] = header
    ws["A1"].font = Font(bold=True, size=14)
    ws.merge_cells("A1:F1")
    if meta:
        ws["A2"] = meta
        ws.merge_cells("A2:F2")
    header_row = ["#", "Name", "Emp ID", "Department", "Walk-in?", "Checked-in?"]
    ws.append([""])
    ws.append(header_row)
    header_fill = PatternFill("solid", fgColor="003763")
    for c in ws[ws.max_row]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = header_fill
        c.alignment = Alignment(horizontal="center")
    for i, r in enumerate(rows, start=1):
        ws.append([
            i,
            sanitize_spreadsheet_cell(r.get("name", "")),
            sanitize_spreadsheet_cell(r.get("employee_code", "")),
            sanitize_spreadsheet_cell(r.get("department", "")),
            "Yes" if r.get("is_walk_in") else "No",
            "Yes" if r.get("checked_in") else "No",
        ])
    for col_letter, width in zip("ABCDEF", [6, 30, 14, 22, 12, 14]):
        ws.column_dimensions[col_letter].width = width
    ws.append([""])
    ws.append([f"Total: {len(rows)}"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
