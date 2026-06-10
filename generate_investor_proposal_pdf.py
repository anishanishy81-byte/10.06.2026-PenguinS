from __future__ import annotations

import html
import re
from pathlib import Path
from typing import List

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ROOT = Path(__file__).resolve().parent
INPUT_MD = ROOT / "INVESTOR_PROPOSAL.md"
OUTPUT_PDF = ROOT / "INVESTOR_PROPOSAL.pdf"

LOGO_CANDIDATES = [
    ROOT / "public" / "penguin-logo.png",
    ROOT / "PenguinScribe.png",
    ROOT / "po-logo.png",
    ROOT / "fav icon and logo.png",
]

PAGE_W, PAGE_H = A4
LEFT = 18 * mm
RIGHT = 18 * mm
TOP = 18 * mm
BOTTOM = 16 * mm
CONTENT_W = PAGE_W - LEFT - RIGHT

COLOR_PRIMARY = colors.HexColor("#0C2D57")
COLOR_ACCENT = colors.HexColor("#1F6FEB")
COLOR_TEXT = colors.HexColor("#1F2937")
COLOR_MUTED = colors.HexColor("#4B5563")
COLOR_TABLE_HEAD = colors.HexColor("#0C2D57")
COLOR_TABLE_ALT = colors.HexColor("#F8FAFC")

FONTS = {
    "regular": "Helvetica",
    "bold": "Helvetica-Bold",
    "italic": "Helvetica-Oblique",
    "bold_italic": "Helvetica-BoldOblique",
}


def choose_logo() -> Path | None:
    for candidate in LOGO_CANDIDATES:
        if candidate.exists():
            return candidate
    return None


def setup_fonts() -> dict:
    windows_fonts = Path("C:/Windows/Fonts")
    candidates = [
        {
            "family": "PSSegoe",
            "regular": windows_fonts / "segoeui.ttf",
            "bold": windows_fonts / "segoeuib.ttf",
            "italic": windows_fonts / "segoeuii.ttf",
            "bold_italic": windows_fonts / "segoeuiz.ttf",
        },
        {
            "family": "PSArial",
            "regular": windows_fonts / "arial.ttf",
            "bold": windows_fonts / "arialbd.ttf",
            "italic": windows_fonts / "ariali.ttf",
            "bold_italic": windows_fonts / "arialbi.ttf",
        },
        {
            "family": "PSNirmala",
            "regular": windows_fonts / "Nirmala.ttf",
            "bold": windows_fonts / "NirmalaB.ttf",
            "italic": windows_fonts / "Nirmala.ttf",
            "bold_italic": windows_fonts / "NirmalaB.ttf",
        },
    ]

    for c in candidates:
        if not c["regular"].exists():
            continue

        names = {
            "regular": f"{c['family']}-Regular",
            "bold": f"{c['family']}-Bold",
            "italic": f"{c['family']}-Italic",
            "bold_italic": f"{c['family']}-BoldItalic",
        }

        try:
            pdfmetrics.registerFont(TTFont(names["regular"], str(c["regular"])))
            if c["bold"].exists():
                pdfmetrics.registerFont(TTFont(names["bold"], str(c["bold"])))
            else:
                names["bold"] = names["regular"]

            if c["italic"].exists():
                pdfmetrics.registerFont(TTFont(names["italic"], str(c["italic"])))
            else:
                names["italic"] = names["regular"]

            if c["bold_italic"].exists():
                pdfmetrics.registerFont(TTFont(names["bold_italic"], str(c["bold_italic"])))
            else:
                names["bold_italic"] = names["bold"]

            pdfmetrics.registerFontFamily(
                c["family"],
                normal=names["regular"],
                bold=names["bold"],
                italic=names["italic"],
                boldItalic=names["bold_italic"],
            )
            return names
        except Exception:
            continue

    return {
        "regular": "Helvetica",
        "bold": "Helvetica-Bold",
        "italic": "Helvetica-Oblique",
        "bold_italic": "Helvetica-BoldOblique",
    }


def inline_md_to_html(text: str) -> str:
    escaped = html.escape(text)
    escaped = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escaped)
    escaped = re.sub(r"\*(.+?)\*", r"<i>\1</i>", escaped)
    escaped = escaped.replace("---", "&#8212;")
    return escaped


def build_styles():
    _ = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "title",
            fontName=FONTS["bold"],
            fontSize=23,
            leading=28,
            textColor=COLOR_PRIMARY,
            spaceAfter=4,
            alignment=1,
        ),
        "subtitle": ParagraphStyle(
            "subtitle",
            fontName=FONTS["regular"],
            fontSize=11.5,
            leading=15,
            textColor=COLOR_MUTED,
            spaceAfter=10,
            alignment=1,
        ),
        "h1": ParagraphStyle(
            "h1",
            fontName=FONTS["bold"],
            fontSize=16,
            leading=21,
            textColor=COLOR_PRIMARY,
            spaceBefore=12,
            spaceAfter=6,
        ),
        "h2": ParagraphStyle(
            "h2",
            fontName=FONTS["bold"],
            fontSize=12.5,
            leading=16,
            textColor=COLOR_PRIMARY,
            spaceBefore=10,
            spaceAfter=5,
        ),
        "h3": ParagraphStyle(
            "h3",
            fontName=FONTS["bold"],
            fontSize=11,
            leading=14,
            textColor=COLOR_TEXT,
            spaceBefore=8,
            spaceAfter=4,
        ),
        "body": ParagraphStyle(
            "body",
            fontName=FONTS["regular"],
            fontSize=9.6,
            leading=14,
            textColor=COLOR_TEXT,
            spaceAfter=5,
        ),
        "bullet": ParagraphStyle(
            "bullet",
            fontName=FONTS["regular"],
            fontSize=9.6,
            leading=14,
            textColor=COLOR_TEXT,
            leftIndent=12,
            firstLineIndent=-8,
            spaceAfter=3,
        ),
        "quote": ParagraphStyle(
            "quote",
            fontName=FONTS["italic"],
            fontSize=10,
            leading=15,
            textColor=COLOR_MUTED,
            leftIndent=14,
            rightIndent=14,
            spaceBefore=6,
            spaceAfter=8,
            backColor=colors.HexColor("#F3F6FB"),
            borderPadding=7,
            borderColor=colors.HexColor("#D6E0F5"),
            borderWidth=0.5,
            borderRadius=3,
        ),
        "meta": ParagraphStyle(
            "meta",
            fontName=FONTS["regular"],
            fontSize=8.5,
            leading=11,
            textColor=COLOR_MUTED,
            alignment=1,
        ),
        "table_head": ParagraphStyle(
            "table_head",
            fontName=FONTS["bold"],
            fontSize=8.5,
            leading=11,
            textColor=colors.white,
            alignment=1,
        ),
        "table_cell": ParagraphStyle(
            "table_cell",
            fontName=FONTS["regular"],
            fontSize=8.5,
            leading=11,
            textColor=COLOR_TEXT,
            alignment=0,
        ),
    }


def parse_table_row(line: str) -> List[str]:
    row = line.strip()
    if row.startswith("|"):
        row = row[1:]
    if row.endswith("|"):
        row = row[:-1]
    return [cell.strip() for cell in row.split("|")]


def is_alignment_row(line: str) -> bool:
    row = line.strip()
    if not row.startswith("|"):
        return False
    row = row.replace("|", "").replace("-", "").replace(":", "").replace(" ", "")
    return row == ""


def markdown_table_to_flowable(lines: List[str], styles):
    if len(lines) < 2:
        return None

    rows = [parse_table_row(x) for x in lines]
    header = rows[0]

    data_rows = rows[1:]
    if data_rows and is_alignment_row(lines[1]):
        data_rows = rows[2:]

    col_count = max(len(header), *(len(r) for r in data_rows)) if data_rows else len(header)
    if col_count == 0:
        return None

    def norm(r: List[str]) -> List[str]:
        if len(r) < col_count:
            return r + [""] * (col_count - len(r))
        return r[:col_count]

    header = norm(header)
    data_rows = [norm(r) for r in data_rows]

    table_data = [[Paragraph(inline_md_to_html(c), styles["table_head"]) for c in header]]
    for row in data_rows:
        table_data.append([Paragraph(inline_md_to_html(c), styles["table_cell"]) for c in row])

    col_w = CONTENT_W / col_count
    table = Table(table_data, colWidths=[col_w] * col_count, hAlign="LEFT")
    table_style = [
        ("BACKGROUND", (0, 0), (-1, 0), COLOR_TABLE_HEAD),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#D1D5DB")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]

    for i in range(1, len(table_data)):
        if i % 2 == 0:
            table_style.append(("BACKGROUND", (0, i), (-1, i), COLOR_TABLE_ALT))

    table.setStyle(TableStyle(table_style))
    return table


def parse_markdown(md_text: str, styles):
    story = []
    lines = md_text.splitlines()
    i = 0

    while i < len(lines):
        raw = lines[i]
        line = raw.strip()

        if not line:
            story.append(Spacer(1, 4))
            i += 1
            continue

        if line.startswith("|"):
            table_lines = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                table_lines.append(lines[i])
                i += 1
            table = markdown_table_to_flowable(table_lines, styles)
            if table is not None:
                story.append(table)
                story.append(Spacer(1, 7))
            continue

        if line == "---":
            story.append(Spacer(1, 2))
            story.append(HRFlowable(width="100%", thickness=0.9, color=colors.HexColor("#CBD5E1")))
            story.append(Spacer(1, 6))
            i += 1
            continue

        if line.startswith("# "):
            story.append(Paragraph(inline_md_to_html(line[2:]), styles["h1"]))
            i += 1
            continue

        if line.startswith("## "):
            story.append(Paragraph(inline_md_to_html(line[3:]), styles["h1"]))
            i += 1
            continue

        if line.startswith("### "):
            story.append(Paragraph(inline_md_to_html(line[4:]), styles["h2"]))
            i += 1
            continue

        if line.startswith("#### "):
            story.append(Paragraph(inline_md_to_html(line[5:]), styles["h3"]))
            i += 1
            continue

        if line.startswith("> "):
            story.append(Paragraph(inline_md_to_html(line[2:]), styles["quote"]))
            i += 1
            continue

        bullet_match = re.match(r"^[-*]\s+(.*)$", line)
        if bullet_match:
            story.append(Paragraph("&#8226; " + inline_md_to_html(bullet_match.group(1)), styles["bullet"]))
            i += 1
            continue

        ordered_match = re.match(r"^(\d+)\.\s+(.*)$", line)
        if ordered_match:
            num = ordered_match.group(1)
            body = ordered_match.group(2)
            story.append(Paragraph(f"<b>{num}.</b> " + inline_md_to_html(body), styles["body"]))
            i += 1
            continue

        story.append(Paragraph(inline_md_to_html(line), styles["body"]))
        i += 1

    return story


def draw_page_frame(canvas_obj, doc):
    canvas_obj.saveState()

    canvas_obj.setStrokeColor(colors.HexColor("#D1D5DB"))
    canvas_obj.setLineWidth(0.5)
    canvas_obj.line(LEFT, PAGE_H - 13 * mm, PAGE_W - RIGHT, PAGE_H - 13 * mm)

    canvas_obj.setFillColor(COLOR_MUTED)
    canvas_obj.setFont(FONTS["regular"], 8)
    canvas_obj.drawString(LEFT, 10 * mm, "Penguin Scribe Investor Proposal")
    canvas_obj.drawRightString(PAGE_W - RIGHT, 10 * mm, f"Page {doc.page}")

    canvas_obj.restoreState()


def build_pdf():
    if not INPUT_MD.exists():
        raise FileNotFoundError(f"Missing input markdown: {INPUT_MD}")

    global FONTS
    FONTS = setup_fonts()

    styles = build_styles()
    logo_path = choose_logo()
    markdown_text = INPUT_MD.read_text(encoding="utf-8")

    doc = SimpleDocTemplate(
        str(OUTPUT_PDF),
        pagesize=A4,
        leftMargin=LEFT,
        rightMargin=RIGHT,
        topMargin=TOP,
        bottomMargin=BOTTOM,
        title="Penguin Scribe Investor Proposal",
        author="Penguin Scribe",
        subject="Investor Proposal",
    )

    story = []

    if logo_path is not None:
        logo = Image(str(logo_path), width=34 * mm, height=34 * mm)
        logo.hAlign = "CENTER"
        story.append(logo)
        story.append(Spacer(1, 6))

    story.append(Paragraph("Penguin Scribe", styles["title"]))
    story.append(Paragraph("Investor Proposal", styles["subtitle"]))
    story.append(Paragraph("Surgical Pathology and Healthcare Documentation Platform", styles["meta"]))
    story.append(Spacer(1, 8))
    story.append(HRFlowable(width="65%", thickness=1.1, color=COLOR_ACCENT, hAlign="CENTER"))
    story.append(Spacer(1, 14))

    story.extend(parse_markdown(markdown_text, styles))

    doc.build(story, onFirstPage=draw_page_frame, onLaterPages=draw_page_frame)

    print(f"PDF generated: {OUTPUT_PDF}")
    if logo_path is not None:
        print(f"Logo used: {logo_path}")


if __name__ == "__main__":
    build_pdf()
