"""Create a searchable audit PDF from the findings and passing test evidence."""
from pathlib import Path
import json
import re
import sys
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / ".tmp-audit/manual-tools/python"))
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, LongTable, TableStyle, PageBreak, Image
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

OUT = ROOT / "docs/audits"
verification = json.loads((OUT / "calculation-audit-verification.json").read_text(encoding="utf-8"))
browser = json.loads((OUT / "calculation-browser-results.json").read_text(encoding="utf-8"))
assert verification["passed"] and browser["passed"] and verification["scenarioFailures"] == 0, "Complete the audit checks before publishing its PDF"
assert verification["countedScenarios"] == 38227 and len(browser["cases"]) == 14
for name, file in [("UI", "segoeui.ttf"), ("UI-Bold", "segoeuib.ttf")]:
    pdfmetrics.registerFont(TTFont(name, str(Path("C:/Windows/Fonts") / file)))

navy, teal, muted = HexColor("#15233C"), HexColor("#087F8C"), HexColor("#54657D")
styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="AuditBody", fontName="UI", fontSize=9.5, leading=14, textColor=navy, spaceAfter=8))
styles.add(ParagraphStyle(name="AuditTitle", fontName="UI-Bold", fontSize=27, leading=33, textColor=navy, spaceAfter=18))
styles.add(ParagraphStyle(name="AuditH2", fontName="UI-Bold", fontSize=16, leading=21, textColor=teal, spaceBefore=15, spaceAfter=9, keepWithNext=True))
styles.add(ParagraphStyle(name="AuditH3", fontName="UI-Bold", fontSize=11.5, leading=16, textColor=navy, spaceBefore=12, spaceAfter=6, keepWithNext=True))
styles.add(ParagraphStyle(name="AuditCell", fontName="UI", fontSize=8.5, leading=12, textColor=navy))
styles.add(ParagraphStyle(name="AuditCaption", fontName="UI", fontSize=8, leading=12, textColor=muted, spaceAfter=12))

def inline(text):
    text = escape(text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    return re.sub(r"`([^`]+)`", r'<font name="Courier">\1</font>', text)

output = OUT / "BSC_Calculation_Audit_2026-11-06.pdf"
doc = SimpleDocTemplate(str(output), pagesize=A4, rightMargin=42, leftMargin=42, topMargin=60, bottomMargin=48, title="BSC Calculation Audit — 6 November 2026", author="BSC System")
story = []
paragraph = []
table_lines = []

def flush_paragraph():
    if paragraph:
        story.append(Paragraph(inline(" ".join(paragraph)), styles["AuditBody"]))
        paragraph.clear()

def flush_table():
    if not table_lines:
        return
    rows = [[cell.strip() for cell in row.strip().strip("|").split("|")] for row in table_lines]
    rows = [row for row in rows if not all(re.fullmatch(r"[:\- ]+", cell) for cell in row)]
    data = [[Paragraph(inline(cell), styles["AuditCell"]) for cell in row] for row in rows]
    widths = [doc.width * fraction for fraction in [0.22, 0.64, 0.14]]
    table = LongTable(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), HexColor("#E7F5F2")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOX", (0, 0), (-1, -1), 0.5, HexColor("#DCE4EF")),
        ("INNERGRID", (0, 0), (-1, -1), 0.35, HexColor("#DCE4EF")),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.extend([table, Spacer(1, 10)])
    table_lines.clear()

for line in (OUT / "calculation-audit-2026-11-06.md").read_text(encoding="utf-8").splitlines():
    if line.startswith("|"):
        flush_paragraph()
        table_lines.append(line)
        continue
    flush_table()
    if line.startswith("#"):
        flush_paragraph()
        level = len(line) - len(line.lstrip("#"))
        story.append(Paragraph(inline(line.lstrip("# ")), styles["AuditTitle" if level == 1 else "AuditH2" if level == 2 else "AuditH3"]))
    elif line.startswith("- "):
        flush_paragraph()
        story.append(Paragraph("• " + inline(line[2:]), styles["AuditBody"]))
    elif not line.strip():
        flush_paragraph()
    else:
        paragraph.append(line)
flush_paragraph()
flush_table()

story.extend([PageBreak(), Paragraph("Browser evidence", styles["AuditH2"]), Paragraph("Screenshots show generated demonstration data from the isolated test application.", styles["AuditBody"])])
for name, caption in [("invalid-precision.png", "Excess decimal precision is identified before saving."), ("dashboard.png", "The dashboard uses the tested department and reporting period.")]:
    path = OUT / "browser" / name
    if path.exists():
        image = Image(str(path))
        factor = min(doc.width / image.imageWidth, 255 / image.imageHeight)
        image.drawWidth, image.drawHeight = image.imageWidth * factor, image.imageHeight * factor
        story.extend([image, Spacer(1, 6), Paragraph(caption, styles["AuditCaption"])])

def frame(canvas, document):
    canvas.saveState()
    canvas.setFillColor(navy)
    canvas.rect(0, A4[1] - 36, A4[0], 36, fill=1, stroke=0)
    canvas.setFillColor(HexColor("#FFFFFF"))
    canvas.setFont("UI-Bold", 9)
    canvas.drawString(42, A4[1] - 23, "BSC SYSTEM / CALCULATION AUDIT")
    canvas.setFont("UI", 8)
    canvas.setFillColor(muted)
    canvas.drawString(42, 26, "6 November 2026 · Verified calculations and implemented fixes")
    canvas.drawRightString(A4[0] - 42, 26, str(document.page))
    canvas.restoreState()

doc.build(story, onFirstPage=frame, onLaterPages=frame)
import pymupdf
pdf = pymupdf.open(output)
text = "\n".join(page.get_text() for page in pdf)
assert "38,227" in text and "Findings and implemented fixes" in text and "saved actual" in text
print(f"Created and verified {len(pdf)} searchable audit PDF pages: {output}")
pdf[0].get_pixmap(matrix=pymupdf.Matrix(1.2, 1.2), alpha=False).save(OUT / "audit-report-preview.png")
pdf.close()
