"""
Penguin Scribe — Competitive Analysis & Capability Report
PDF Generator
"""

from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm, cm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT, TA_JUSTIFY
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    PageBreak, HRFlowable, KeepTogether
)
from reportlab.platypus.flowables import Flowable
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
import os

# ── Colour Palette ──────────────────────────────────────────────────────────
NAVY       = HexColor("#0B1220")
DARK_BLUE  = HexColor("#1D4ED8")
SKY        = HexColor("#38BDF8")
SLATE      = HexColor("#1E293B")
SLATE_MID  = HexColor("#334155")
SLATE_LIGHT= HexColor("#475569")
TEXT_MAIN  = HexColor("#1E293B")
TEXT_BODY  = HexColor("#334155")
TEXT_LIGHT = HexColor("#64748B")
WHITE      = colors.white
LIGHT_BG   = HexColor("#F1F5F9")
LIGHT_BG2  = HexColor("#E2E8F0")
GREEN      = HexColor("#16A34A")
RED        = HexColor("#DC2626")
AMBER      = HexColor("#D97706")
PURPLE     = HexColor("#7C3AED")
TEAL       = HexColor("#0D9488")

# ── Page layout constants ───────────────────────────────────────────────────
PAGE_W, PAGE_H = A4
LEFT_M = RIGHT_M = 20*mm
TOP_M  = 22*mm
BOT_M  = 22*mm
CONTENT_W = PAGE_W - LEFT_M - RIGHT_M

OUTPUT_PATH = r"c:\Users\HP\Documents\Penguin-Scribe-main\PenguinScribe_Competitive_Analysis_2026.pdf"
LOGO_PATH = r"c:\Users\HP\Documents\Penguin-Scribe-main\public\penguin-logo.png"
SIGNATURE_PATH = r"c:\Users\HP\Documents\Penguin-Scribe-main\Black and White Circle Professional Stamp Logo (1).png"

# ══════════════════════════════════════════════════════════════════════════════
# Helper Flowable — coloured horizontal rule
# ══════════════════════════════════════════════════════════════════════════════
class ColorBar(Flowable):
    def __init__(self, width, height=3, color=DARK_BLUE):
        super().__init__()
        self.width  = width
        self.height = height
        self.color  = color

    def draw(self):
        self.canv.setFillColor(self.color)
        self.canv.rect(0, 0, self.width, self.height, stroke=0, fill=1)


class SectionDivider(Flowable):
    """Full-width gradient-style section header bar."""
    def __init__(self, width, title, subtitle="", bg=SLATE):
        super().__init__()
        self.width    = width
        self.height   = 36
        self.title    = title
        self.subtitle = subtitle
        self.bg       = bg

    def draw(self):
        c = self.canv
        c.setFillColor(HexColor("#F8FAFC"))
        c.roundRect(0, 0, self.width, self.height, 4, stroke=0, fill=1)
        c.setStrokeColor(HexColor("#E2E8F0"))
        c.setLineWidth(0.7)
        c.roundRect(0, 0, self.width, self.height, 4, stroke=1, fill=0)
        c.setFillColor(DARK_BLUE)
        c.rect(0, 0, 4, self.height, stroke=0, fill=1)
        c.setFillColor(TEXT_MAIN)
        c.setFont("Helvetica-Bold", 13)
        c.drawString(14, self.height - 16, self.title)
        if self.subtitle:
            c.setFont("Helvetica", 9)
            c.setFillColor(TEXT_LIGHT)
            c.drawString(14, 9, self.subtitle)


# ══════════════════════════════════════════════════════════════════════════════
# Style Builder
# ══════════════════════════════════════════════════════════════════════════════
def build_styles():
    base = getSampleStyleSheet()

    def ps(name, **kw):
        return ParagraphStyle(name, **kw)

    return {
        "cover_title": ps("cover_title",
            fontName="Helvetica-Bold", fontSize=32, textColor=WHITE,
            spaceAfter=6, leading=40, alignment=TA_CENTER),
        "cover_sub": ps("cover_sub",
            fontName="Helvetica", fontSize=14, textColor=SKY,
            spaceAfter=4, leading=20, alignment=TA_CENTER),
        "cover_meta": ps("cover_meta",
            fontName="Helvetica", fontSize=10, textColor=HexColor("#94A3B8"),
            spaceAfter=3, leading=14, alignment=TA_CENTER),
        "h1": ps("h1",
            fontName="Helvetica-Bold", fontSize=18, textColor=DARK_BLUE,
            spaceBefore=14, spaceAfter=6, leading=24),
        "h2": ps("h2",
            fontName="Helvetica-Bold", fontSize=13, textColor=SLATE,
            spaceBefore=10, spaceAfter=4, leading=18),
        "h3": ps("h3",
            fontName="Helvetica-Bold", fontSize=11, textColor=SLATE_MID,
            spaceBefore=8, spaceAfter=3, leading=15),
        "body": ps("body",
            fontName="Helvetica", fontSize=9.5, textColor=TEXT_BODY,
            spaceAfter=5, leading=14, alignment=TA_JUSTIFY),
        "body_small": ps("body_small",
            fontName="Helvetica", fontSize=8.5, textColor=TEXT_LIGHT,
            spaceAfter=3, leading=12),
        "bullet": ps("bullet",
            fontName="Helvetica", fontSize=9.5, textColor=TEXT_BODY,
            spaceAfter=3, leading=13, leftIndent=12, firstLineIndent=-10),
        "bullet_green": ps("bullet_green",
            fontName="Helvetica", fontSize=9.5, textColor=GREEN,
            spaceAfter=3, leading=13, leftIndent=12, firstLineIndent=-10),
        "bullet_red": ps("bullet_red",
            fontName="Helvetica", fontSize=9.5, textColor=RED,
            spaceAfter=3, leading=13, leftIndent=12, firstLineIndent=-10),
        "quote": ps("quote",
            fontName="Helvetica-Oblique", fontSize=10, textColor=SLATE_MID,
            spaceAfter=6, leading=15, leftIndent=18, rightIndent=18),
        "caption": ps("caption",
            fontName="Helvetica", fontSize=8, textColor=TEXT_LIGHT,
            spaceAfter=4, alignment=TA_CENTER, leading=11),
        "tag_green": ps("tag_green",
            fontName="Helvetica-Bold", fontSize=8, textColor=GREEN,
            spaceAfter=0),
        "tag_red": ps("tag_red",
            fontName="Helvetica-Bold", fontSize=8, textColor=RED,
            spaceAfter=0),
        "tag_amber": ps("tag_amber",
            fontName="Helvetica-Bold", fontSize=8, textColor=AMBER,
            spaceAfter=0),
        "table_header": ps("table_header",
            fontName="Helvetica-Bold", fontSize=8.5, textColor=WHITE,
            alignment=TA_CENTER, leading=12),
        "table_cell": ps("table_cell",
            fontName="Helvetica", fontSize=8.5, textColor=TEXT_BODY,
            alignment=TA_CENTER, leading=12),
        "table_cell_left": ps("table_cell_left",
            fontName="Helvetica", fontSize=8.5, textColor=TEXT_BODY,
            alignment=TA_LEFT, leading=12),
        "table_feature": ps("table_feature",
            fontName="Helvetica-Bold", fontSize=8.5, textColor=SLATE,
            alignment=TA_LEFT, leading=12),
        "callout_title": ps("callout_title",
            fontName="Helvetica-Bold", fontSize=11, textColor=DARK_BLUE,
            spaceAfter=3, leading=14),
        "callout_body": ps("callout_body",
            fontName="Helvetica", fontSize=9, textColor=TEXT_BODY,
            spaceAfter=3, leading=13),
    }


# ══════════════════════════════════════════════════════════════════════════════
# Page number footer
# ══════════════════════════════════════════════════════════════════════════════
class NumberedCanvas(canvas.Canvas):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_number(num_pages)
            canvas.Canvas.showPage(self)
        canvas.Canvas.save(self)

    def draw_page_number(self, page_count):
        page_num = self._pageNumber
        if page_num <= 1:      # skip cover
            return
        self.saveState()
        self.setFillColor(TEXT_LIGHT)
        self.setFont("Helvetica", 7.5)
        self.drawCentredString(PAGE_W / 2, 14*mm,
            f"Penguin Scribe — Competitive Analysis & Capability Report 2026   |   Page {page_num} of {page_count}")
        self.setStrokeColor(LIGHT_BG2)
        self.line(LEFT_M, 17*mm, PAGE_W - RIGHT_M, 17*mm)
        self.restoreState()


# ══════════════════════════════════════════════════════════════════════════════
# Cover Page Builder
# ══════════════════════════════════════════════════════════════════════════════
def build_cover(c_obj, doc):
    """Drawn on the very first page via onFirstPage."""
    c_obj.saveState()
    # White professional background
    c_obj.setFillColor(WHITE)
    c_obj.rect(0, 0, PAGE_W, PAGE_H, stroke=0, fill=1)

    # Top and bottom accent lines
    c_obj.setFillColor(DARK_BLUE)
    c_obj.rect(0, PAGE_H - 4*mm, PAGE_W, 4*mm, stroke=0, fill=1)
    c_obj.setFillColor(HexColor("#CBD5E1"))
    c_obj.rect(0, 0, PAGE_W, 2.2*mm, stroke=0, fill=1)

    # Logo block
    logo_w = 36 * mm
    logo_h = 36 * mm
    logo_x = PAGE_W / 2 - logo_w / 2
    logo_y = PAGE_H - 72 * mm
    if os.path.exists(LOGO_PATH):
        logo_img = ImageReader(LOGO_PATH)
        c_obj.drawImage(logo_img, logo_x, logo_y, width=logo_w, height=logo_h, preserveAspectRatio=True, mask='auto')
    else:
        c_obj.setStrokeColor(HexColor("#94A3B8"))
        c_obj.setLineWidth(0.8)
        c_obj.rect(logo_x, logo_y, logo_w, logo_h, stroke=1, fill=0)
        c_obj.setFont("Helvetica", 8)
        c_obj.setFillColor(TEXT_LIGHT)
        c_obj.drawCentredString(PAGE_W / 2, logo_y + logo_h / 2 - 3, "Logo")

    # Main title
    c_obj.setFillColor(TEXT_MAIN)
    c_obj.setFont("Helvetica-Bold", 28)
    c_obj.drawCentredString(PAGE_W / 2, PAGE_H - 92*mm, "Penguin Scribe")
    c_obj.setFont("Helvetica-Bold", 17)
    c_obj.setFillColor(SLATE)
    c_obj.drawCentredString(PAGE_W / 2, PAGE_H - 108*mm, "Competitive Analysis & Capability Report")

    # Divider
    c_obj.setStrokeColor(HexColor("#CBD5E1"))
    c_obj.setLineWidth(1.0)
    c_obj.line(PAGE_W/2 - 60*mm, PAGE_H - 128*mm, PAGE_W/2 + 60*mm, PAGE_H - 128*mm)

    # Subtitle block
    c_obj.setFillColor(TEXT_BODY)
    c_obj.setFont("Helvetica", 10.5)
    lines = [
        "Nuance Dragon  ·  Augnito  ·  Whisper",
        "Otter.ai  ·  Amazon Transcribe  ·  Microsoft Azure STT",
        "vs. Penguin Scribe — Head-to-Head Feature Analysis",
    ]
    y = PAGE_H - 142*mm
    for line in lines:
        c_obj.drawCentredString(PAGE_W / 2, y, line)
        y -= 13

    # Info grid
    c_obj.setFillColor(HexColor("#F8FAFC"))
    c_obj.roundRect(LEFT_M, PAGE_H - 210*mm, CONTENT_W, 60, 8, stroke=0, fill=1)
    c_obj.setStrokeColor(HexColor("#E2E8F0"))
    c_obj.setLineWidth(0.7)
    c_obj.roundRect(LEFT_M, PAGE_H - 210*mm, CONTENT_W, 60, 8, stroke=1, fill=0)

    labels = [("Prepared For", "Penguin Biotechnologies PVT LTD"),
              ("Date",         "March 2026"),
              ("Version",      "1.0 — Internal Strategic Document")]
    col_w = CONTENT_W / 3
    for i, (lbl, val) in enumerate(labels):
        x = LEFT_M + i * col_w + 10
        c_obj.setFillColor(TEXT_LIGHT)
        c_obj.setFont("Helvetica", 8)
        c_obj.drawString(x, PAGE_H - 210*mm + 42, lbl)
        c_obj.setFillColor(TEXT_MAIN)
        c_obj.setFont("Helvetica-Bold", 9)
        c_obj.drawString(x, PAGE_H - 210*mm + 24, val)

    # Founder signature / stamp block
    sig_w = 26 * mm
    sig_h = 26 * mm
    sig_x = PAGE_W - RIGHT_M - sig_w - 2
    sig_y = BOT_M + 14 * mm
    if os.path.exists(SIGNATURE_PATH):
        sig_img = ImageReader(SIGNATURE_PATH)
        c_obj.drawImage(sig_img, sig_x, sig_y, width=sig_w, height=sig_h, preserveAspectRatio=True, mask='auto')
        c_obj.setFillColor(TEXT_LIGHT)
        c_obj.setFont("Helvetica", 7)
        c_obj.drawRightString(sig_x + sig_w, sig_y - 4, "Anish Singh Rajpurohit")
    else:
        c_obj.setStrokeColor(HexColor("#94A3B8"))
        c_obj.setLineWidth(0.6)
        c_obj.rect(sig_x, sig_y, sig_w, sig_h, stroke=1, fill=0)

    # Tagline at bottom
    c_obj.setFillColor(SLATE)
    c_obj.setFont("Helvetica-Oblique", 9)
    c_obj.drawCentredString(PAGE_W/2, BOT_M + 8*mm,
        '"Born in a pathology lab — where every minute saved is a minute returned to patient care."')
    c_obj.setFont("Helvetica", 8)
    c_obj.setFillColor(HexColor("#475569"))
    c_obj.drawCentredString(PAGE_W/2, BOT_M + 3*mm, "www.penguinscribe.com  ·  hello@penguinscribe.com")

    c_obj.restoreState()


# ══════════════════════════════════════════════════════════════════════════════
# Utility table builders
# ══════════════════════════════════════════════════════════════════════════════
def check(val, st):
    """Return a coloured check/cross/partial symbol Paragraph."""
    if val == "yes":
        return Paragraph("Yes", st["tag_green"])
    elif val == "no":
        return Paragraph("No", st["tag_red"])
    elif val == "partial":
        return Paragraph("Partial", st["tag_amber"])
    else:
        return Paragraph(val, st["table_cell"])


COMP_TABLE_STYLE = TableStyle([
    ("BACKGROUND",   (0, 0), (-1, 0), SLATE),
    ("TEXTCOLOR",    (0, 0), (-1, 0), WHITE),
    ("FONTNAME",     (0, 0), (-1, 0), "Helvetica-Bold"),
    ("FONTSIZE",     (0, 0), (-1, 0), 8),
    ("ROWBACKGROUNDS",(0, 1),(-1,-1), [WHITE, LIGHT_BG]),
    ("GRID",         (0, 0), (-1,-1), 0.4, LIGHT_BG2),
    ("VALIGN",       (0, 0), (-1,-1), "MIDDLE"),
    ("TOPPADDING",   (0, 0), (-1,-1), 5),
    ("BOTTOMPADDING",(0, 0), (-1,-1), 5),
    ("LEFTPADDING",  (0, 0), (-1,-1), 6),
    ("RIGHTPADDING", (0, 0), (-1,-1), 6),
    ("FONTSIZE",     (0, 1), (-1,-1), 8.5),
    ("BACKGROUND",   (0, 1), (0,-1), LIGHT_BG),
    ("FONTNAME",     (0, 1), (0,-1), "Helvetica-Bold"),
])


# ══════════════════════════════════════════════════════════════════════════════
# Main document content builder
# ══════════════════════════════════════════════════════════════════════════════
def build_content(st):
    # Keep the first page exclusively for the cover drawn via onFirstPage.
    story = [PageBreak()]
    W = CONTENT_W

    def h1(txt):        story.append(Spacer(1, 4)); story.append(Paragraph(txt, st["h1"]))
    def h2(txt):        story.append(Paragraph(txt, st["h2"]))
    def h3(txt):        story.append(Paragraph(txt, st["h3"]))
    def body(txt):      story.append(Paragraph(txt, st["body"]))
    def small(txt):     story.append(Paragraph(txt, st["body_small"]))
    def bullet(txt, clr="normal"):
        style = {"green": "bullet_green", "red": "bullet_red"}.get(clr, "bullet")
        story.append(Paragraph(f"• {txt}", st[style]))
    def spacer(n=6):    story.append(Spacer(1, n))
    def divider(title, subtitle="", bg=SLATE):
        story.append(Spacer(1, 8))
        story.append(SectionDivider(W, title, subtitle, bg))
        story.append(Spacer(1, 8))
    def bar(color=DARK_BLUE): story.append(ColorBar(W, 2, color)); story.append(Spacer(1, 4))
    def pb(): story.append(PageBreak())
    def quote(txt): story.append(Paragraph(f'"{txt}"', st["quote"]))

    def callout(title, bullets, color=DARK_BLUE, bg=None):
        if bg is None:
            bg = LIGHT_BG
        content = [[Paragraph(title, st["callout_title"])]]
        for b in bullets:
            content.append([Paragraph(f"• {b}", st["callout_body"])])
        tbl = Table([[c[0]] for c in content], colWidths=[W])
        tbl.setStyle(TableStyle([
            ("BACKGROUND",   (0, 0), (-1,-1), bg),
            ("LEFTPADDING",  (0, 0), (-1,-1), 12),
            ("RIGHTPADDING", (0, 0), (-1,-1), 12),
            ("TOPPADDING",   (0, 0), (0, 0),  10),
            ("BOTTOMPADDING",(0,-1), (-1,-1),  10),
            ("TOPPADDING",   (0, 1), (-1,-1),  2),
            ("BOTTOMPADDING",(0, 1), (-1,-2),  2),
            ("ROUNDEDCORNERS",[6]),
            ("BOX",          (0, 0), (-1,-1), 1.2, color),
        ]))
        story.append(tbl)
        story.append(Spacer(1, 6))

    # ─────────────────────────────────────────────────────────────────────────
    # COMPARISON-ONLY INTRO
    # ─────────────────────────────────────────────────────────────────────────
    story.append(Spacer(1, 10))
    divider("COMPARISON REPORT", bg=NAVY)
    body("This document contains only product comparison content: competitor landscape, side-by-side feature matrix, and direct comparison highlights for Penguin Scribe.")
    spacer(4)

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 1 — COMPETITIVE LANDSCAPE
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 1 — COMPETITIVE LANDSCAPE OVERVIEW", bg=NAVY)

    body("The speech-to-text and dictation market is large but fragmented. Competitors range from deep-rooted clinical dictation incumbents to general-purpose AI cloud APIs. Each has a distinct profile in terms of heritage, deployment model, domain focus, and governance. The table below maps the key players.")
    spacer()

    competitors = [
        ("Nuance Dragon Medical One", "Nuance / Microsoft", "US (1999)", "Cloud + local hybrid", "Medical, clinical", "Subscription + enterprise"),
        ("Augnito",                   "Scribe Health",       "India (2021)", "Cloud SaaS",         "Medical (Indian context)", "Per-minute + subscription"),
        ("Whisper",                   "Open-source community", "Global",   "Open-source API",    "General purpose", "API pay-per-use or self-host"),
        ("Otter.ai",                  "AISense / Otter",    "US (2018)",  "Cloud SaaS",         "Meetings / notes", "Freemium + team plans"),
        ("Amazon Transcribe",         "Amazon AWS",         "US (2017)",  "Cloud API",          "General + Medical", "Pay-per-second"),
        ("Microsoft Azure STT",       "Microsoft",          "US",         "Cloud API",          "General purpose", "Pay-per-second"),
        ("Google Cloud STT",          "Google",             "US",         "Cloud API",          "General purpose", "Pay-per-second"),
        ("Verbit",                    "Verbit.ai",          "US/Israel",  "Human + AI hybrid",  "Legal / Education", "Custom enterprise"),
        ("Rev.ai / Rev",              "Rev.com",            "US",         "Cloud API + humans", "General + media", "Per-minute"),
        ("Penguin Scribe",            "Penguin Biotech",    "India (2025)","Web + Desktop + Android","Clinical / Legal / Enterprise","Subscription (SaaS)"),
    ]

    comp_cols = ["Product", "Company / Origin", "Founded", "Deployment", "Primary Domain", "Pricing Model"]
    comp_data = [[Paragraph(c, st["table_header"]) for c in comp_cols]]
    for row in competitors:
        style = TableStyle([("BACKGROUND", (0, 0), (-1, 0), DARK_BLUE)])
        cells = [Paragraph(v, st["table_cell_left"] if i == 0 else st["table_cell"]) for i, v in enumerate(row)]
        # Highlight Penguin Scribe row
        comp_data.append(cells)

    col_widths = [44*mm, 36*mm, 22*mm, 30*mm, 40*mm, 34*mm]
    comp_tbl = Table(comp_data, colWidths=col_widths)
    comp_tbl.setStyle(TableStyle([
        ("BACKGROUND",   (0, 0), (-1, 0), SLATE),
        ("TEXTCOLOR",    (0, 0), (-1, 0), WHITE),
        ("FONTNAME",     (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE",     (0, 0), (-1, 0), 8),
        ("ROWBACKGROUNDS",(0, 1),(-1,-1), [WHITE, LIGHT_BG]),
        ("BACKGROUND",   (0,-1),(-1,-1), HexColor("#EFF6FF")),  # highlight PS row
        ("FONTNAME",     (0,-1),(0,-1),  "Helvetica-Bold"),
        ("GRID",         (0, 0), (-1,-1), 0.4, LIGHT_BG2),
        ("VALIGN",       (0, 0), (-1,-1), "MIDDLE"),
        ("TOPPADDING",   (0, 0), (-1,-1), 4),
        ("BOTTOMPADDING",(0, 0), (-1,-1), 4),
        ("LEFTPADDING",  (0, 0), (-1,-1), 5),
        ("RIGHTPADDING", (0, 0), (-1,-1), 5),
        ("FONTSIZE",     (0, 1), (-1,-1), 8),
    ]))
    story.append(comp_tbl)
    story.append(Paragraph("▲ Penguin Scribe row highlighted in blue. All others are established or well-funded products.", st["caption"]))
    spacer(6)

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 3 — DEEP FEATURE COMPARISON
    # ─────────────────────────────────────────────────────────────────────────
    pb()
    divider("SECTION 3 — DEEP FEATURE COMPARISON MATRIX", bg=NAVY)
    body("The matrix below compares Penguin Scribe against the six most relevant competitors across 30 dimensions critical to clinical, legal, and enterprise users. Ratings: ✓ Yes = fully supported  ~  = partial/limited  ✗ = not available.")
    spacer()

    # Headers: Feature | Dragon | Augnito | Whisper | Otter | AWS Trans | PS
    headers = ["Feature", "Dragon\nMedical", "Augnito", "Whisper\n(API)", "Otter.ai", "AWS\nTranscribe", "Penguin\nScribe"]

    Y = "yes"; N = "no"; P = "partial"

    features = [
        # [Feature name, Dragon, Augnito, Whisper, Otter, AWS, PS]
        # ── DEPLOYMENT & ACCESS ──
        ("── DEPLOYMENT & ACCESS ──", "──", "──", "──", "──", "──", "──"),
        ("Browser-based (no install)", N, P, N, Y, N, Y),
        ("Desktop app (Windows)",      Y, N, N, N, N, Y),
        ("Native Android app",         Y, Y, N, Y, N, Y),
        ("On-premise / self-host",     Y, N, Y, N, Y, N),

        # ── TRANSCRIPTION FEATURES ──
        ("── TRANSCRIPTION FEATURES ──", "──", "──", "──", "──", "──", "──"),
        ("AI speech-to-text engine",   Y, Y, Y, Y, Y, Y),
        ("Medical terminology support",Y, Y, P, N, Y, Y),
        ("Legal terminology support",  P, N, P, N, P, Y),
        ("Domain calibration",         Y, Y, N, N, Y, Y),
        ("Accuracy >95% (claimed)",    Y, Y, P, P, P, Y),
        ("Real-time streaming STT",    Y, Y, N, N, Y, P),

        # ── HANDS-FREE & CLINICAL ──
        ("── HANDS-FREE & CLINICAL ──", "──", "──", "──", "──", "──", "──"),
        ("Hands-free voice commands",  Y, P, N, N, N, Y),
        ("Voice command isolation\n(Start/Stop/Finish separate from dictation)",
                                       P, N, N, N, N, Y),
        ("Gloved-hands clinical design",Y, P, N, N, N, Y),
        ("Pathology/grossing workflow", N, P, N, N, N, Y),
        ("Grossing Desktop Assistant (Windows)", N, N, N, N, N, Y),
        ("Realtime AI voice chat for grossing", N, N, N, N, N, Y),

        # ── ENTERPRISE GOVERNANCE ──
        ("── ENTERPRISE GOVERNANCE ──", "──", "──", "──", "──", "──", "──"),
        ("Multi-tenant architecture",  Y, Y, N, P, Y, Y),
        ("3-tier RBAC (SA/Admin/User)", P, P, N, P, P, Y),
        ("Granular per-module permissions", N, N, N, N, N, Y),
        ("Immutable audit logs",       P, N, N, N, N, Y),
        ("Single-device session enforcement", N, N, N, N, N, Y),
        ("CSRF + CSP + Rate Limiting", N, N, N, N, Y, Y),
        ("Superadmin console (cross-tenant)", N, N, N, N, N, Y),
        ("Tenant usage tracking & limits", N, N, N, N, Y, Y),

        # ── WORKFLOW & PLATFORM ──
        ("── WORKFLOW & PLATFORM ──", "──", "──", "──", "──", "──", "──"),
        ("In-platform transcript editing", Y, Y, N, Y, N, Y),
        ("AI post-transcription formatting", P, N, N, N, N, Y),
        ("In-app support messaging",    N, N, N, Y, N, Y),
        ("In-app notifications feed",   N, P, N, Y, N, Y),
        ("Built-in recordings library", Y, Y, N, Y, N, Y),

        # ── PRICING & ECONOMICS ──
        ("── PRICING & ECONOMICS ──", "──", "──", "──", "──", "──", "──"),
        ("Transparent pricing tiers",   N, P, Y, Y, Y, Y),
        ("No per-minute overage fees",  N, N, Y, P, N, Y),
        ("India-first pricing strategy",N, Y, N, N, N, Y),
    ]

    feat_data = [[Paragraph(h.replace("\n", "<br/>"), st["table_header"]) for h in headers]]
    section_bg = HexColor("#1E3A5F")

    for row in features:
        feat_name = row[0]
        vals = row[1:]
        is_section = all(v == "──" for v in vals)
        if is_section:
            feat_data.append([
                Paragraph(feat_name, ParagraphStyle("sec",
                    fontName="Helvetica-Bold", fontSize=8,
                    textColor=HexColor("#94A3B8"), alignment=TA_LEFT)),
                *[Paragraph("", st["table_cell"]) for _ in range(6)]
            ])
        else:
            # Multi-line feature names
            fp = Paragraph(feat_name.replace("\n","<br/>"), st["table_feature"])
            cells = [fp] + [check(v, st) for v in vals]
            feat_data.append(cells)

    feat_col_widths = [60*mm, 18*mm, 18*mm, 18*mm, 18*mm, 21*mm, 22*mm]
    feat_tbl = Table(feat_data, colWidths=feat_col_widths, repeatRows=1)
    feat_tbl.setStyle(TableStyle([
        ("BACKGROUND",   (0, 0), (-1, 0), SLATE),
        ("ROWBACKGROUNDS",(0, 1),(-1,-1), [WHITE, LIGHT_BG]),
        ("GRID",         (0, 0), (-1,-1), 0.4, LIGHT_BG2),
        ("VALIGN",       (0, 0), (-1,-1), "MIDDLE"),
        ("TOPPADDING",   (0, 0), (-1,-1), 5),
        ("BOTTOMPADDING",(0, 0), (-1,-1), 5),
        ("LEFTPADDING",  (0, 0), (-1,-1), 5),
        ("RIGHTPADDING", (0, 0), (-1,-1), 5),
        # Highlight PS column (column 6)
        ("BACKGROUND",   (6, 1), (6,-1), HexColor("#EFF6FF")),
        ("FONTNAME",     (6, 1), (6,-1), "Helvetica-Bold"),
        # Section rows
    ]))
    story.append(feat_tbl)
    story.append(Spacer(1, 6))
    story.append(Paragraph("✓ Yes = Fully supported   ~  Partial = Limited/optional/requires add-on   ✗ No = Not available", st["caption"]))

    spacer(10)
    divider("SECTION 3 — COMPARISON HIGHLIGHTS", bg=NAVY)
    highlights_data = [
        [Paragraph("Comparison Area", st["table_header"]), Paragraph("Penguin Scribe Position", st["table_header"]), Paragraph("Relative Status", st["table_header"])],
        [Paragraph("Hands-free clinical workflow", st["table_feature"]), Paragraph("Voice command control + grossing workflow coverage", st["table_cell_left"]), Paragraph("Stronger", st["tag_green"])],
        [Paragraph("Governance and audit", st["table_feature"]), Paragraph("Multi-tenant controls, RBAC, and audit visibility", st["table_cell_left"]), Paragraph("Stronger", st["tag_green"])],
        [Paragraph("Cross-tenant administration", st["table_feature"]), Paragraph("Superadmin-style operational oversight", st["table_cell_left"]), Paragraph("Stronger", st["tag_green"])],
        [Paragraph("Brand recognition", st["table_feature"]), Paragraph("Newer market entrant versus established incumbents", st["table_cell_left"]), Paragraph("Weaker", st["tag_red"])],
        [Paragraph("Legacy hospital integrations", st["table_feature"]), Paragraph("Smaller integration footprint than long-standing vendors", st["table_cell_left"]), Paragraph("Weaker", st["tag_red"])],
        [Paragraph("Pricing transparency", st["table_feature"]), Paragraph("Structured tiered approach with clear plan framing", st["table_cell_left"]), Paragraph("Competitive", st["tag_amber"])],
    ]
    highlights_tbl = Table(highlights_data, colWidths=[52*mm, 88*mm, 36*mm])
    highlights_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), SLATE),
        ("TEXTCOLOR", (0, 0), (-1, 0), WHITE),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [WHITE, LIGHT_BG]),
        ("GRID", (0, 0), (-1, -1), 0.4, LIGHT_BG2),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(highlights_tbl)
    spacer(8)

    divider("SECTION 4 — SCORE BOARD", bg=NAVY)
    score_headers = ["Dimension", "Dragon", "Augnito", "Whisper", "Penguin Scribe"]
    score_rows = [
        ("Clinical Accuracy", "9", "8", "7", "8"),
        ("Hands-Free Clinical Use", "7", "5", "1", "9"),
        ("Governance & Controls", "6", "4", "1", "9"),
        ("Audit & Traceability", "7", "4", "1", "9"),
        ("Pathology/Grossing Fit", "3", "4", "1", "10"),
        ("India Market Fit", "4", "8", "3", "9"),
        ("Price-to-Value", "3", "6", "9", "8"),
        ("End-to-End Workflow", "5", "5", "1", "9"),
    ]

    score_data = [[
        Paragraph(score_headers[0], st["table_header"]),
        Paragraph(score_headers[1], st["table_header"]),
        Paragraph(score_headers[2], st["table_header"]),
        Paragraph(score_headers[3], st["table_header"]),
        Paragraph(score_headers[4], st["table_header"]),
    ]]

    for row in score_rows:
        score_data.append([
            Paragraph(row[0], st["table_feature"]),
            Paragraph(row[1], st["table_cell"]),
            Paragraph(row[2], st["table_cell"]),
            Paragraph(row[3], st["table_cell"]),
            Paragraph(row[4], ParagraphStyle("ps_score", fontName="Helvetica-Bold", fontSize=9, textColor=DARK_BLUE, alignment=TA_CENTER)),
        ])

    totals = [
        sum(int(r[1]) for r in score_rows),
        sum(int(r[2]) for r in score_rows),
        sum(int(r[3]) for r in score_rows),
        sum(int(r[4]) for r in score_rows),
    ]
    score_data.append([
        Paragraph("TOTAL / 80", ParagraphStyle("total_lbl", fontName="Helvetica-Bold", fontSize=9, textColor=SLATE)),
        Paragraph(str(totals[0]), ParagraphStyle("total_v", fontName="Helvetica-Bold", fontSize=10, textColor=SLATE, alignment=TA_CENTER)),
        Paragraph(str(totals[1]), ParagraphStyle("total_v2", fontName="Helvetica-Bold", fontSize=10, textColor=SLATE, alignment=TA_CENTER)),
        Paragraph(str(totals[2]), ParagraphStyle("total_v3", fontName="Helvetica-Bold", fontSize=10, textColor=SLATE, alignment=TA_CENTER)),
        Paragraph(str(totals[3]), ParagraphStyle("total_ps", fontName="Helvetica-Bold", fontSize=12, textColor=GREEN, alignment=TA_CENTER)),
    ])

    score_tbl = Table(score_data, colWidths=[70*mm, 24*mm, 24*mm, 24*mm, 38*mm])
    score_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), SLATE),
        ("TEXTCOLOR", (0, 0), (-1, 0), WHITE),
        ("ROWBACKGROUNDS", (0, 1), (-1, -2), [WHITE, LIGHT_BG]),
        ("BACKGROUND", (4, 1), (4, -1), HexColor("#EFF6FF")),
        ("BACKGROUND", (0, -1), (-1, -1), HexColor("#F8FAFC")),
        ("GRID", (0, 0), (-1, -1), 0.4, LIGHT_BG2),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(score_tbl)
    story.append(Spacer(1, 6))
    story.append(Paragraph("Scoring scale: 1 = weak, 5 = moderate, 10 = strong (comparison benchmark only).", st["caption"]))
    spacer(8)

    body("Comparison-only report ends here by design. Non-comparison sections were intentionally removed.")
    return story

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 4 — INDIVIDUAL COMPETITOR PROFILES
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 4 — INDIVIDUAL COMPETITOR DEEP DIVES", bg=NAVY)
    body("Below is a frank, genuine assessment of each major competitor — their real strengths, their genuine weaknesses, and where Penguin Scribe stands clearly apart.")
    spacer()

    # Nuance Dragon
    h2("4.1  Nuance Dragon Medical One (Microsoft)")
    body("Dragon has been the gold standard for clinical dictation since the late 1990s. Microsoft's 2021 acquisition gave it deep EMR integrations and cloud muscle. It is the reference platform every hospital administrator already knows.")
    h3("What Dragon does well:")
    for b in [
        "Unmatched clinical vocabulary depth — over 80 specialties, 200,000+ medical terms.",
        "Mature EHR/EMR integration — Epic, Cerner, Oracle Health, and dozens more.",
        "Very high accuracy in quiet clinical environments.",
        "Ambient AI documentation (Nuance DAX) that listens to patient-doctor conversations and auto-generates notes.",
        "Enterprise-grade SLA and Microsoft Azure backing.",
        "30+ years of customer trust in clinical settings.",
    ]:
        bullet(b)
    h3("What Dragon genuinely lacks or is weak at:")
    for b in [
        "Brutally expensive — pricing routinely runs $500–$800/user/year for mid-tier features, plus implementation fees.",
        "Desktop-heavy — requires thick client installation; browser-native workflows are a second-class citizn.",
        "No in-product team governance layer — audit trails and RBAC are delegated to the connected EHR.",
        "Not designed for the grossing table — no gloved hands-free flow built specifically for pathology.",
        "Opaque pricing — no public tier table; forces procurement cycles.",
        "No built-in AI post-transcription formatting, report structuring, or document workflow.",
        "No multi-tenant Superadmin console for non-hospital enterprise deployments.",
        "Zero traction in the Indian mid-market and cost-sensitive healthcare segment.",
    ]:
        bullet(b, "red")
    spacer(4)

    # Augnito
    h2("4.2  Augnito (Scribe Health — India)")
    body("Augnito is the closest Indian competitor. Built specifically for Indian medical context, with an accent model for Indian English and clinical vernacular. It is a genuine competitor in the Indian hospital market.")
    h3("What Augnito does well:")
    for b in [
        "Strong Indian English accent model — this is a real, meaningful differentiator in India.",
        "Medical vocabulary calibrated for Indian clinical practice.",
        "Intuitive mobile and web interfaces — doctors have quick on-ramp.",
        "Growing EMR integration ecosystem in India.",
        "Reasonable per-minute pricing attractive to Indian hospitals.",
    ]:
        bullet(b)
    h3("What Augnito genuinely lacks:")
    for b in [
        "No multi-tenant enterprise governance — no cross-tenant Superadmin, no granular per-module permissions.",
        "No built-in full audit trail — compliance teams in regulated environments have to solve this elsewhere.",
        "No purpose-built grossing/pathology workflow — no hands-free command isolation.",
        "No Grossing Desktop Assistant — no Windows WPF client with AI realtime voice chat.",
        "No AI post-transcription document formatting module.",
        "No in-app support, notifications, or lifecycle management tooling.",
        "Consumer-ish UX — good for individual doctors, not designed for team governance.",
        "No transparent Starter/Pro/Enterprise tier public pricing.",
    ]:
        bullet(b, "red")
    spacer(4)

    pb()
    # Whisper
    h2("4.3  Whisper")
    body("Whisper is an open-source speech recognition model released in 2022. It is not a product; it is a model. But it is widely used as a foundation layer by developers building transcription tools, and its API is available through multiple providers.")
    h3("What Whisper does well:")
    for b in [
        "Exceptional multilingual accuracy — trained on 680,000 hours of multilingual audio.",
        "Free to self-host on appropriate hardware — no per-minute cost if you run it yourself.",
        "Developer-friendly API availability for quick integration.",
        "Strong general-purpose accuracy, particularly on clean audio.",
        "Powers many downstream products (including potentially Penguin Scribe's transcription engine).",
    ]:
        bullet(b)
    h3("What Whisper genuinely lacks:")
    for b in [
        "It is not a product — it provides no UI, no governance, no roles, no audit, no recordings management.",
        "No clinical hands-free mode, no voice command control.",
        "Domain-specific accuracy can degrade on specialist jargon without fine-tuning.",
        "Self-hosting requires GPU infrastructure — not accessible to non-technical organisations.",
        "No enterprise tenant isolation, no admin console, no per-user permissions.",
        "Privacy risk if using cloud API — audio leaves the organisation's control.",
        "No formatting, no document structure, no post-transcription workflow.",
    ]:
        bullet(b, "red")
    spacer(4)

    # Otter.ai
    h2("4.4  Otter.ai")
    body("Otter is primarily a meeting transcription and note-taking product. It is excellent at what it does — capturing meetings, producing summaries, allowing collaboration on notes. But its design context is the boardroom, not the operating room.")
    h3("What Otter does well:")
    for b in [
        "Real-time meeting transcription with speaker identification.",
        "Clean, consumer-friendly UX — extremely easy for non-technical users.",
        "Calendar integrations — Zoom, Microsoft Teams, Google Meet.",
        "Team sharing and collaborative note editing.",
        "Reasonable free tier with transparent paid plans.",
    ]:
        bullet(b)
    h3("What Otter genuinely lacks:")
    for b in [
        "No medical or legal domain vocabulary — not designed for specialist dictation.",
        "No hands-free voice command control for clinical/industrial environments.",
        "No enterprise RBAC, no Superadmin console, no immutable audit logs.",
        "No multi-tenant architecture with isolated data boundaries.",
        "No AI post-transcription formatting or document structuring.",
        "No in-app support or governance tooling.",
        "Audio storage and processing outside user control — significant HIPAA/DPDP concern.",
        "Not suitable for pathology, surgical dictation, or legal professional workflows.",
    ]:
        bullet(b, "red")
    spacer(4)

    # AWS / Azure
    h2("4.5  Amazon Transcribe / Microsoft Azure Speech (API-layer competitors)")
    body("Both are raw cloud API services — they accept audio and return JSON transcripts. They are infrastructure, not products. These power other products (including potentially Penguin Scribe's backend) but are not directly comparable as end-user tools.")
    h3("AWS / Azure do well:")
    for b in [
        "Massive scale — billions of hours of capacity, global data centres.",
        "Medical-specific models available (Amazon Transcribe Medical).",
        "Developer-first — extremely flexible for custom integrations.",
        "Enterprise SLA and compliance certifications (HIPAA BAA available for AWS).",
        "Real-time streaming transcription.",
    ]:
        bullet(b)
    h3("AWS / Azure genuinely lack:")
    for b in [
        "Zero end-user experience — no UI, no governance, no workflow, no audit.",
        "Requires significant engineering to build anything usable on top.",
        "Pay-per-second pricing at scale becomes very expensive.",
        "No hands-free command model, no clinical workflow.",
        "Governance, RBAC, audit — 100% on the customer to implement.",
    ]:
        bullet(b, "red")
    spacer(4)

    pb()

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 5 — WHAT PENGUIN SCRIBE CAN DO THAT OTHERS CAN'T
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 5 — WHAT PENGUIN SCRIBE DOES THAT NOBODY ELSE DOES", bg=HexColor("#0D3D20"))

    body("This section is the honest core of the document. These are not marketing claims — they are genuine capabilities that the competitive field either (a) has never attempted, (b) has built poorly, or (c) cannot offer due to their architecture and heritage.")
    spacer()

    unique_capabilities = [
        ("The Grossing Desktop Assistant",
         "No competitor has a standalone Windows WPF desktop application designed specifically for the pathology grossing room with a built-in real-time AI voice chat assistant. The GrossingDesktop.Client (built in .NET 8 + NAudio) captures audio at 16 kHz, performs adaptive noise-floor estimation, detects speech segments, sends turns to an AI speech engine API, and replies via Windows Speech Synthesis — all locally, with machine-code-based hardware fingerprinting and device attestation for security. Nuance Dragon has a Windows app, but it is a dictation-only tool, not an AI conversation partner for the grossing table."),
        ("Voice Command Isolation in Hands-Free Mode",
         "Penguin Scribe's hands-free mode separates the command detection layer from the dictation capture layer. This means 'patient is stable, stop the bleeding' does NOT trigger the Stop command — only an unambiguous 'Stop' at the right silence boundary does. Nuance has voice commands but no context-separation safety. Augnito's hands-free is rudimentary. Everyone else has nothing."),
        ("Full End-to-End Documentation Workflow — Single Platform",
         "Record → AI Transcribe → Inline Edit → AI Format → Governed Storage → Audit Trail. Every step, one platform. No competitor offers the full chain. Dragon handles the first two steps and kicks you to an EHR. Whisper handles step one only. Otter handles steps one and two. Augnito goes to step two. Penguin Scribe closes the loop with AI formatting, producing a structured report draft without the pathologist touching a keyboard."),
        ("Immutable Audit Trail on Every Plan",
         "Every plan — including Starter — carries full audit logging with actor, action, timestamp, resource ID, and outcome, for every consequential event, permanently. No competitor offers this as a standard feature at the entry tier. Dragon leaves audit to the EHR. Augnito has minimal session logging. Otter has none. AWS/Azure have CloudTrail/Monitor which are API logs, not document-workflow audit trails."),
        ("Granular Per-Module Permissions at Action Level",
         "The permission model goes below role to per-module action. An admin can grant a user the ability to submit transcriptions but not edit them. To record but not view the library. This granularity — distinct from basic RBAC — is not available in any competitor at this price point. Dragon delegates to Active Directory. Augnito has role-based, not action-based. Otter has admin/member only."),
        ("Cross-Tenant Superadmin Console",
         "The Superadmin Console gives a single operator platform-wide visibility across all tenants — real-time stats (company count, user count, recording volume, transcription volume), company creation/management, platform-wide audit stream, cross-company support management, custom mail utility. This is an enterprise platform operations layer that no competitor at Penguin Scribe's price point comes close to offering."),
        ("India-Born Clinical Intelligence",
         "Both the founding team and the origin clinical partner are Indian. The product was calibrated against Indian pathology practice, Indian English clinical dictation patterns, and Indian healthcare compliance expectations (DPDP Act 2023). Augnito is the only competitor that shares Indian heritage, but it is narrowly medical, lacks governance depth, and lacks the grossing-specific stack."),
        ("Device Attestation + Machine Fingerprinting for Desktop",
         "The Grossing Desktop Client uses machine code fingerprinting, DPAPI-encrypted local activation state, a challenge/signature device attestation flow, TLS certificate pinning, and short-lived server-issued desktop session tokens with heartbeat validation. This is a security posture comparable to enterprise endpoint management tools, in a sub-23-year-old startup's first desktop product."),
    ]

    for i, (title, text) in enumerate(unique_capabilities):
        n = str(i + 1)
        # Row with number badge
        badge_tbl = Table([[
            Paragraph(f"<b>{n}</b>", ParagraphStyle("badge",
                fontName="Helvetica-Bold", fontSize=11, textColor=WHITE,
                alignment=TA_CENTER)),
            Paragraph(f"<b>{title}</b>", ParagraphStyle("cap_title",
                fontName="Helvetica-Bold", fontSize=11, textColor=DARK_BLUE)),
        ]], colWidths=[10*mm, W - 10*mm])
        badge_tbl.setStyle(TableStyle([
            ("BACKGROUND",  (0, 0), (0, 0), DARK_BLUE),
            ("VALIGN",      (0, 0), (-1,-1), "MIDDLE"),
            ("TOPPADDING",  (0, 0), (-1,-1), 6),
            ("BOTTOMPADDING",(0,0), (-1,-1), 6),
            ("LEFTPADDING", (0, 0), (0, 0), 0),
            ("LEFTPADDING", (1, 0), (1, 0), 10),
        ]))
        story.append(KeepTogether([badge_tbl, Paragraph(text, st["body"]), Spacer(1, 8)]))

    pb()

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 6 — GROSSING ASSISTANT (CURRENT + FUTURE)
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 6 — THE GROSSING ASSISTANT: TODAY & TOMORROW", bg=HexColor("#3B1F6B"))

    body("The Grossing Assistant is one of Penguin Scribe's most distinctive and defensible product bets. It is a dedicated Windows desktop application (GrossingDesktop.Client, .NET 8 + WPF) designed for the pathology grossing table — the point in clinical workflow where a pathologist examines a fresh surgical specimen and must capture detailed macroscopic observations while wearing gloves, holding instruments, and thinking diagnostically.")
    spacer()

    h2("What Exists Today (Current Implementation)")

    current = [
        ("Machine Activation System", "First-run activation with server-side validation, DPAPI-encrypted local persistence (activation-state.json in %APPDATA%), machine code fingerprinting (MachineFingerprintService), and auto-migration from legacy plaintext format to encrypted format. Ensures each desktop installation is uniquely registered."),
        ("Device Attestation + TLS Pinning", "Challenge/signature device attestation flow before login, TLS certificate pinning (configurable thumbprint allowlist), short-lived server-issued desktop session token with heartbeat validation every 20 seconds (MachineValidationTimer). Comparable security posture to enterprise endpoint tools."),
        ("Firebase Auth + Backend Session Integration", "Firebase Identity Toolkit REST sign-in, Bearer token carriage, backend session registration, session conflict detection (409 handling), backend-side profile enrichment (role, tenantId, tenantName)."),
        ("Sessions Page — Recording Hub", "Native Windows audio capture (WaveInEvent, NAudio, 16 kHz 16-bit mono PCM), multi-microphone device selection, multi-segment recording logic (segments stitched to a merged WAV on save), WPF playback integration, session list management, 15-second machine validation heartbeat, 12-second sessions list auto-refresh, session locking for concurrent access safety."),
        ("Realtime AI Voice Assistant Page", "Continuous microphone capture with adaptive noise-floor estimation (noise floor × 3.2 adaptive threshold), speech segment detection (350ms end-silence, 250ms minimum segment), segment-by-segment turn processing sent to the AI engine via backend API, Windows Speech Synthesizer reply at rate=0 volume=95, animated wave UI (three concentric ellipses pulsing with speech energy), graceful mic-unavailable fallback."),
        ("Navigation & Security Controls", "Activation → Login → Home → Sessions ↔ AI Assistant navigation flow, Escape key back navigation, single-device session enforcement via heartbeat, foreground-safe shutdown cleanup."),
    ]

    for title, desc in current:
        story.append(KeepTogether([
            Paragraph(f"▸  {title}", st["h3"]),
            Paragraph(desc, st["body"]),
            Spacer(1, 4),
        ]))

    spacer()
    h2("What the Grossing Assistant Can Become (Future Vision)")
    body("The current implementation is an early functional foundation. The platform architecture — multi-tenant backend, Firebase Auth + session system, AI engine integration, NAudio real-time capture — provides the scaffolding for a dramatically expanded grossing-room tool. The following are grounded, buildable futures:")
    spacer()

    future = [
        ("Specimen-Aware AI Grossing Guide",
         "Feed the AI assistant the patient's requisition form (specimen type, clinical history, diagnosis suspicion) and have it actively guide the grossing workflow: 'This is a Whipple specimen — I recommend beginning with duct margin sampling.' Currently the AI is a general voice assistant; adding specimen context makes it a clinical intelligence layer."),
        ("Real-Time Measurement & Weight Capture",
         "Integration with Bluetooth-connected weighing scales and digital calipers (via COM port or BLE) to auto-populate dimensions and weights into the report as the pathologist dictates. No competitor has attempted this hardware-software bridge for the grossing table."),
        ("Structured Gross Description Templates",
         "Organ-specific and specimen-specific structured report templates that the AI populates from dictation. Instead of free text, the pathologist gets a pre-structured form output: 'Specimen: right mastectomy. Dimensions: X × Y × Z cm. Weight: Xg. Skin ellipse: present...' — pulled from the dictation automatically."),
        ("Auto-Generated Cassette Map",
         "Based on the gross description dictation, automatically suggest cassette labeling and sampling strategy. 'You've described a 2.1 cm lesion 3 cm from the anterior margin — recommend 3 sections of the lesion with anterior margin representation.' This is genuinely useful, AI-driven pathology assistance that does not currently exist in any product."),
        ("Offline-First Recordings with Background Sync",
         "Record even without internet connectivity; queue recordings locally (encrypted), and sync to the backend when connectivity returns. Critical for hospital networks with intermittent uptime."),
        ("Multi-Pathologist Session Mode",
         "Two-pathologist workflows where one grosses and dictates while the other reviews the live transcription on a second screen, annotating in real-time, before the final version is submitted."),
        ("DICOM & LIS Integration",
         "Link grossing sessions directly to the Laboratory Information System (LIS) or DICOM imaging system by case accession number. Recording, transcription, and formatted report automatically attach to the LIS case record."),
        ("Anonymised Pathology Knowledge Base",
         "With consent and anonymisation, grossing observations aggregated across cases and institutions to build a pathology-specific language model with better accuracy on rare tumour descriptors, unusual specimen types, and uncommon abbreviations."),
        ("iOS Desktop Companion (macOS + iOS)",
         "Extend the desktop client to macOS (.NET MAUI or Electron) and iOS for hospitals running Apple hardware. Same session security model, same AI assistant, broader deployment footprint."),
    ]

    for title, desc in future:
        title_para = Paragraph(f"→  {title}", ParagraphStyle("ft",
            fontName="Helvetica-Bold", fontSize=10, textColor=PURPLE,
            spaceBefore=6, spaceAfter=2))
        desc_para = Paragraph(desc, ParagraphStyle("fdesc",
            fontName="Helvetica", fontSize=9.5, textColor=TEXT_BODY,
            leading=14, spaceAfter=6, leftIndent=14, alignment=TA_JUSTIFY))
        story.append(title_para)
        story.append(desc_para)

    pb()

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 7 — WHAT WE CAN'T DO YET (BUT CAN)
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 7 — HONEST GAPS: WHAT WE CAN'T DO YET (BUT HAVE THE POWER TO DO)", bg=HexColor("#7C1D1D"))

    body("This section is deliberately honest. These are not capability gaps caused by deep technical debt or wrong architecture — they are features that haven't been built yet, or builds that haven't been completed. The foundation is all there. Every item below is achievable without a rewrite.")
    spacer()

    gaps = [
        ("Real-Time Streaming Transcription",
         "AMBER — CLOSE",
         "The current architecture processes audio as completed recordings. Nuance DAX and Amazon Transcribe Medical offer streaming (transcription words appear as the doctor speaks). The web platform already has a realtime-pcm-worklet.js and WebSocket-ready infrastructure (public/realtime-pcm-worklet.js, vad-processor.js). The missing piece is connecting the live audio stream to a streaming-capable STT endpoint. This can be built without architecture changes."),
        ("EHR/EMR Integration (Epic, Cerner)",
         "RED — REQUIRES PARTNERSHIP",
         "Dragon's biggest moat is Epic/Cerner integration. Penguin Scribe currently operates as a standalone documentation platform — output is text/document. Exporting or auto-populating into an EHR requires either FHIR API integration (Epic SMART on FHIR, Cerner Ignite) or HL7 messaging. The backend architecture (Next.js API routes, Firestore) is not inherently EHR-hostile — a FHIR export module is buildable. The blocker is regulatory approval and hospital IT integration cycles, not technical capability."),
        ("Android App in Production State",
         "AMBER — BUILD RESUMPTION PRIORITY",
         "The Android app (Kotlin + Jetpack Compose) is architecturally sound and well-specified but is not in a build-green state due to compile errors in AppRoot.kt (unresolved animation symbol) and a missing saveRecording() method in AuthViewModel. These are hours-of-work fixes, not weeks. Once resolved, the app delivers full feature parity with the web platform including hands-free recording, session management, transcription, and push notifications. This is one of the most high-impact near-term build tasks."),
        ("HIPAA BAA Formal Certification",
         "AMBER — PROCESS WORK",
         "The platform's technical posture (tenant isolation, audit logs, CSRF, encrypted storage, session enforcement) aligns with HIPAA Security Rule requirements. What is missing is the formal Business Associate Agreement process and a HIPAA compliance audit. Firebase (Google Cloud) already supports HIPAA BAA. This is legal/process work, not engineering."),
        ("Offline Mode for Web + Desktop",
         "RED — ENGINEERING REQUIRED",
         "If the network drops during a recording session, recordings are buffered locally. But the full offline-first mode with local-first storage and background sync queue (like the Android build spec describes) is not yet implemented on web or fully on desktop. The desktop client does write to local temp paths — the gap is encrypted queuing and reliable background sync on reconnect."),
        ("Speaker Diarisation (Who Said What)",
         "AMBER — MODEL INTEGRATION",
         "In multi-pathologist or multi-doctor sessions, identifying which speaker said which text is a standard feature of Otter.ai, Verbit, and Amazon Transcribe. Penguin Scribe currently produces a single transcript without speaker labels. Adding diarisation (e.g., via AssemblyAI, Deepgram, or PyAnnotate) is a single-module addition to the transcription pipeline — the upload path and storage model already accommodate enriched transcript metadata."),
        ("Transcription Confidence Scores & Review Flagging",
         "GREEN — QUICK WIN",
         "Most ML transcription models output per-word confidence scores. Penguin Scribe currently shows the raw transcript. Surfacing confidence flags — highlighting low-confidence words in the editor for priority human review — is a UI feature that can be built on top of the existing transcription edit page within the existing data model. No new API or backend changes required."),
        ("iOS Native App",
         "RED — PLATFORM BUILD REQUIRED",
         "An iOS companion app is not yet underway. The Android spec is comprehensive, the API contract is clean, and the auth/session model is platform-agnostic (Firebase Auth + Bearer token). An iOS app in Swift + SwiftUI would mirror the Android scope. The most clinically pressing version would be: login, record (including hands-free), upload, view transcriptions."),
        ("Multi-Language Transcription",
         "AMBER — MODEL SELECTION",
         "India has 22 scheduled languages and significant clinical use of Hindi, Tamil, Telugu, Kannada, and Marathi. The current platform's transcription is English-primary. Whisper-class models support many languages with reasonable accuracy. Enabling multi-language mode is largely a model-selection and UI configuration problem — the pipeline already supports configurable AI provider/model settings."),
        ("Usage Analytics Dashboard for Admins",
         "GREEN — QUICK WIN",
         "The Superadmin Console has platform-wide stats. Individual tenant admins need a richer view: recording volume over time, transcription turnaround trend, user activity heatmaps, limit consumption graphs. The data exists in Firestore. The gap is a visualisation layer — charts and time-series summaries on the Admin portal. Libraries like Recharts (already in the Next.js ecosystem) make this a front-end sprint."),
    ]

    for title, status_label, text in gaps:
        status_color = {"AMBER": AMBER, "RED": RED, "GREEN": GREEN}.get(status_label.split(" — ")[0], SLATE)
        status_text  = status_label

        header_tbl = Table([[
            Paragraph(f"<b>{title}</b>", ParagraphStyle("gap_t",
                fontName="Helvetica-Bold", fontSize=10.5, textColor=SLATE)),
            Paragraph(status_text, ParagraphStyle("gap_s",
                fontName="Helvetica-Bold", fontSize=8, textColor=status_color,
                alignment=TA_RIGHT)),
        ]], colWidths=[W * 0.7, W * 0.3])
        header_tbl.setStyle(TableStyle([
            ("VALIGN",      (0, 0), (-1,-1), "MIDDLE"),
            ("TOPPADDING",  (0, 0), (-1,-1), 6),
            ("BOTTOMPADDING",(0,0), (-1,-1), 4),
            ("LEFTPADDING", (0, 0), (0, 0), 10),
            ("RIGHTPADDING",(1, 0), (1, 0), 10),
            ("BACKGROUND",  (0, 0), (-1,-1), LIGHT_BG),
            ("LINEBELOW",   (0, 0), (-1,-1), 1, status_color),
        ]))
        story.append(KeepTogether([
            header_tbl,
            Paragraph(text, st["body"]),
            Spacer(1, 8),
        ]))

    pb()

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 8 — PLATFORM ARCHITECTURE SUMMARY
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 8 — PLATFORM ARCHITECTURE OVERVIEW", bg=NAVY)

    body("Penguin Scribe is a three-surface deployment: Web, Desktop, and Android. All share the same backend API, the same Firebase Auth + Firestore data layer, and the same security model. Each surface has native optimisations for its context.")
    spacer()

    arch_data = [
        [Paragraph("Surface", st["table_header"]),
         Paragraph("Technology", st["table_header"]),
         Paragraph("Status", st["table_header"]),
         Paragraph("Primary Use", st["table_header"])],
        [Paragraph("Web App", st["table_feature"]),
         Paragraph("Next.js 14 (App Router) + React + TypeScript + Tailwind CSS + Firebase", st["table_cell_left"]),
         Paragraph("Production-ready", ParagraphStyle("g", fontName="Helvetica-Bold", fontSize=8.5, textColor=GREEN)),
         Paragraph("All users, all features, any browser/OS", st["table_cell_left"])],
        [Paragraph("Desktop (Grossing)", st["table_feature"]),
         Paragraph(".NET 8 WPF + NAudio + AI speech API + Windows DPAPI + TLS pinning", st["table_cell_left"]),
         Paragraph("Functional MVP\n(early prod)", ParagraphStyle("a", fontName="Helvetica-Bold", fontSize=8.5, textColor=AMBER)),
         Paragraph("Pathologists at Windows PCs in grossing rooms", st["table_cell_left"])],
        [Paragraph("Android App", st["table_feature"]),
         Paragraph("Kotlin + Jetpack Compose + Firebase Auth + OkHttp + SpeechRecognizer", st["table_cell_left"]),
         Paragraph("Near-complete MVP\n(build fix needed)", ParagraphStyle("r", fontName="Helvetica-Bold", fontSize=8.5, textColor=RED)),
         Paragraph("Mobile recording + transcription for clinical & field users", st["table_cell_left"])],
        [Paragraph("Backend API", st["table_feature"]),
         Paragraph("Next.js API Routes + Firebase Admin SDK + AI SDK + FFmpeg + Nodemailer", st["table_cell_left"]),
         Paragraph("Production-ready", ParagraphStyle("g2", fontName="Helvetica-Bold", fontSize=8.5, textColor=GREEN)),
         Paragraph("All surfaces — auth, recording, transcription, governance", st["table_cell_left"])],
        [Paragraph("Optional Python API", st["table_feature"]),
         Paragraph("FastAPI/Flask + PyDub/FFmpeg — Cloud Run deployment", st["table_cell_left"]),
         Paragraph("Optional / configured", ParagraphStyle("o", fontName="Helvetica-Bold", fontSize=8.5, textColor=TEAL)),
         Paragraph("Heavy audio preprocessing (silence trim, normalization)", st["table_cell_left"])],
    ]

    arch_tbl = Table(arch_data, colWidths=[30*mm, 65*mm, 30*mm, 50*mm])
    arch_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0, 0), (-1, 0), SLATE),
        ("ROWBACKGROUNDS",(0, 1),(-1,-1), [WHITE, LIGHT_BG]),
        ("GRID",          (0, 0), (-1,-1), 0.4, LIGHT_BG2),
        ("VALIGN",        (0, 0), (-1,-1), "MIDDLE"),
        ("TOPPADDING",    (0, 0), (-1,-1), 6),
        ("BOTTOMPADDING", (0, 0), (-1,-1), 6),
        ("LEFTPADDING",   (0, 0), (-1,-1), 6),
        ("RIGHTPADDING",  (0, 0), (-1,-1), 6),
    ]))
    story.append(arch_tbl)
    spacer()

    h2("Security Posture Summary")
    sec_items = [
        ("Session Layer",   "Firebase Auth tokens + server-issued session tokens; single-device enforcement; heartbeat validation; session conflict detection + forced logout"),
        ("Transport Layer", "CSRF origin/fetch-site validation; configurable rate limiting per tier; CSP headers; TLS certificate pinning on desktop client"),
        ("Data Layer",      "Firestore deny-by-default rules with explicit scoped allow-lists; tenant boundary enforcement at API layer; EncryptedSharedPreferences on Android; DPAPI on Windows desktop"),
        ("Audit Layer",     "Immutable-style action records: actor, action type, timestamp, resource ID, outcome — on every plan, every tenant"),
        ("Desktop Layer",   "Machine fingerprinting; DPAPI activation state encryption; device attestation challenge/signature; heartbeat machine validation every 20 seconds"),
    ]
    sec_data = [[Paragraph("Layer", st["table_header"]), Paragraph("Implementation", st["table_header"])]]
    for layer, impl in sec_items:
        sec_data.append([Paragraph(layer, st["table_feature"]), Paragraph(impl, st["table_cell_left"])])

    sec_tbl = Table(sec_data, colWidths=[35*mm, CONTENT_W - 35*mm])
    sec_tbl.setStyle(COMP_TABLE_STYLE)
    story.append(sec_tbl)

    pb()

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 9 — STRATEGIC POSITIONING & RECOMMENDATIONS
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 9 — STRATEGIC POSITIONING & GENUINE RECOMMENDATIONS", bg=NAVY)

    h2("Where Penguin Scribe Wins Right Now")
    body("These are the honest current competitive advantages — durable, defensible, and not based on projection:")
    spacer(3)
    wins = [
        "Pathology-first complete workflow — the only platform with a purpose-built grossing workflow, hands-free voice command isolation, and a Windows AI Grossing Assistant.",
        "Full-stack governance at startup pricing — 3-tier RBAC, granular per-module permissions, immutable audit logs, Superadmin console, and single-device session enforcement that enterprise tools charge 5-10× more for.",
        "India-native clinical context — both founders and origin clinical partner are Indian. DPDP Act alignment, Indian English accent reality, Indian mid-market pricing appetite are lived experience, not market research.",
        "Built enterprise-first, not enterprise-bolted-on — security, audit, and governance were day-one requirements, not v3 additions. The architecture reflects this.",
        "Speed of output — from observed clinical deployment, 50%+ turnaround reduction is the lead. That is a headline metric no competitor can credibly challenge in the same pathology context.",
    ]
    for w in wins:
        bullet(w, "green")
    spacer()

    h2("Where Competitors Have Genuine Advantages Today")
    body("Intellectual honesty matters. These gaps are real:")
    spacer(3)
    honest_gaps = [
        "Nuance Dragon has 30 years of EHR integrations and clinical trust. Enterprise procurement teams default to it. Breaking that inertia takes clinical evidence, not feature lists.",
        "Augnito has a larger Indian medical customer base and name recognition in Indian hospitals. Penguin Scribe is unknown to procurement teams outside its early adopters.",
        "Amazon Transcribe Medical has HIPAA BAA and enterprise compliance certifications that Penguin Scribe has not yet formally obtained.",
        "Otter.ai has a significantly larger consumer user base and brand recognition that creates bottom-up enterprise adoption pressure.",
        "All competitors have larger teams, more funding, and longer sales cycles in their favour.",
    ]
    for g in honest_gaps:
        bullet(g, "red")
    spacer()

    h2("Recommended Priority Actions (Genuine Advice)")
    body("Based on the platform's current state, these are the highest-leverage near-term moves:")
    spacer(3)

    actions = [
        ("Fix the Android build — TODAY", "The compile errors in AppRoot.kt and missing saveRecording() are hours-of-work fixes. A working Android app dramatically expands the addressable clinical user base. This is the single highest-leverage unfixed item."),
        ("Formalise the HIPAA / DPDP compliance story", "The technical foundation is largely there. Engage a compliance consultant to document it formally. A formal HIPAA BAA eligibility statement removes the biggest procurement objection in US healthcare."),
        ("A second clinical case study beyond Phoenix Oncopathology", "One clinical partner, however strong, is an anecdote. Two is a trend. Three is a sales tool. Target a radiology department or surgical unit where the 50%+ turnaround claim can be replicated and documented."),
        ("Build transcription confidence flagging (quick win)", "Low-confidence words highlighted in the transcript editor — a two-sprint feature — signals clinical accuracy seriousness that no competitor has at the UI level."),
        ("Ship real-time streaming transcription for the web", "The infrastructure (PCM worklet, VAD processor) is already in /public. Connecting it to a streaming STT endpoint changes the product from 'fast transcription' to 'live transcription' — a category upgrade."),
        ("Activate the multi-language model configuration", "India is a multilingual market. Whisper already handles Hindi, Tamil, Kannada with reasonable accuracy. Turning on language selection in the platform's existing configurable AI model settings is among the lowest-effort, highest-market-expansion moves available."),
    ]

    for title, text in actions:
        callout(title, [text], color=DARK_BLUE, bg=HexColor("#EFF6FF"))

    pb()

    # ─────────────────────────────────────────────────────────────────────────
    # SECTION 10 — CLOSING & SUMMARY SCORECARD
    # ─────────────────────────────────────────────────────────────────────────
    divider("SECTION 10 — CLOSING SUMMARY SCORECARD", bg=NAVY)

    body("The table below scores Penguin Scribe and its top three competitors across eight strategically critical dimensions on a 1–10 scale. Scores are the authors' honest assessment based on publicly available information and the Penguin Scribe codebase analysis. They are not marketing numbers.")
    spacer()

    score_headers = ["Dimension", "Dragon\nMedical", "Augnito", "Whisper\n(API)", "Penguin\nScribe"]
    scorecard = [
        ("Clinical Accuracy",        "9", "8", "7", "8"),
        ("Hands-Free / Clinical UX", "7", "5", "1", "9"),
        ("Enterprise Governance",    "6", "4", "1", "9"),
        ("Audit & Compliance",       "7", "4", "1", "9"),
        ("Grossing-Specific Design", "3", "4", "1", "10"),
        ("India Market Fit",         "4", "8", "3", "9"),
        ("Price / Value Ratio",      "3", "6", "9", "8"),
        ("Full Workflow (End-to-End)","5", "5", "1", "9"),
    ]

    def score_cell(val, is_ps=False):
        n = int(val)
        if n >= 9:
            clr = GREEN
        elif n >= 7:
            clr = DARK_BLUE
        elif n >= 5:
            clr = AMBER
        else:
            clr = RED
        style = ParagraphStyle("sc",
            fontName="Helvetica-Bold", fontSize=10,
            textColor=clr if not is_ps else WHITE,
            alignment=TA_CENTER)
        return Paragraph(val, style)

    sc_data = [[Paragraph(h.replace("\n","<br/>"), st["table_header"]) for h in score_headers]]
    for row in scorecard:
        feat_name = row[0]
        scores = row[1:]
        sc_data.append([
            Paragraph(feat_name, st["table_feature"]),
            score_cell(scores[0]),
            score_cell(scores[1]),
            score_cell(scores[2]),
            score_cell(scores[3], is_ps=False),
        ])
    # Totals
    def total(scores_list):
        return str(sum(int(scorecard[i][scores_list]) for i in range(len(scorecard))))

    sc_data.append([
        Paragraph("TOTAL / 80", ParagraphStyle("tot",
            fontName="Helvetica-Bold", fontSize=9, textColor=SLATE)),
        Paragraph(total(1), ParagraphStyle("tot2", fontName="Helvetica-Bold", fontSize=11, textColor=DARK_BLUE, alignment=TA_CENTER)),
        Paragraph(total(2), ParagraphStyle("tot3", fontName="Helvetica-Bold", fontSize=11, textColor=DARK_BLUE, alignment=TA_CENTER)),
        Paragraph(total(3), ParagraphStyle("tot4", fontName="Helvetica-Bold", fontSize=11, textColor=RED, alignment=TA_CENTER)),
        Paragraph(total(4), ParagraphStyle("tot5", fontName="Helvetica-Bold", fontSize=13, textColor=GREEN, alignment=TA_CENTER)),
    ])

    sc_col_widths = [65*mm, 28*mm, 28*mm, 28*mm, 28*mm]
    sc_tbl = Table(sc_data, colWidths=sc_col_widths)
    sc_tbl.setStyle(TableStyle([
        ("BACKGROUND",    (0, 0), (-1, 0), SLATE),
        ("ROWBACKGROUNDS",(0, 1),(-1,-2), [WHITE, LIGHT_BG]),
        ("BACKGROUND",    (0,-1),(-1,-1), HexColor("#F0FDF4")),
        ("BACKGROUND",    (4, 1),(4,-1),  HexColor("#EFF6FF")),
        ("GRID",          (0, 0), (-1,-1), 0.4, LIGHT_BG2),
        ("VALIGN",        (0, 0), (-1,-1), "MIDDLE"),
        ("TOPPADDING",    (0, 0), (-1,-1), 6),
        ("BOTTOMPADDING", (0, 0), (-1,-1), 6),
        ("LEFTPADDING",   (0, 0), (-1,-1), 6),
        ("RIGHTPADDING",  (0, 0), (-1,-1), 6),
        ("LINEABOVE",     (0,-1),(-1,-1),  1.5, DARK_BLUE),
        ("FONTNAME",      (0,-1),(0,-1),   "Helvetica-Bold"),
    ]))
    story.append(sc_tbl)
    story.append(Paragraph("Scoring: 1 = absent/minimal  |  5 = adequate  |  10 = best-in-class. Scores reflect the dimension relevant to clinical/enterprise use, not general consumer use.", st["caption"]))
    spacer(10)

    # Closing
    bar(SKY)
    story.append(Spacer(1, 8))
    story.append(Paragraph(
        "Penguin Scribe is genuinely early. But it is not thin. A 22-year-old team that identified a real clinical bottleneck, built a production-grade enterprise platform in months, shipped a Windows Grossing Assistant with real-time AI voice chat, passed CSRF/CSP/rate-limit security hardening, and produced measured 50%+ turnaround improvement — they have earned the right to be taken seriously in a market that usually requires 10 years and $10 million to get a seat at the table.",
        st["body"]))
    spacer(6)
    story.append(Paragraph(
        "The next twelve months will be defined by three moves: fix the Android build, publish a second clinical case study, and formalise the HIPAA/DPDP compliance documentation. If those three happen, the competitive gap in the Indian mid-market clinical and legal transcription space will be very difficult for incumbents to close.",
        st["body"]))
    spacer(10)
    quote("Penguin Scribe was born in a pathology lab — where every minute saved in documentation is a minute returned to patient care.")
    spacer(4)
    story.append(Paragraph(
        "Penguin Biotechnologies PVT LTD  ·  Bangalore, India  ·  www.penguinscribe.com  ·  hello@penguinscribe.com",
        ParagraphStyle("footer_link",
            fontName="Helvetica", fontSize=8.5, textColor=TEXT_LIGHT,
            alignment=TA_CENTER)))

    return story


# ══════════════════════════════════════════════════════════════════════════════
# Main — build PDF
# ══════════════════════════════════════════════════════════════════════════════
def main():
    doc = SimpleDocTemplate(
        OUTPUT_PATH,
        pagesize=A4,
        leftMargin=LEFT_M, rightMargin=RIGHT_M,
        topMargin=TOP_M,   bottomMargin=BOT_M,
        title="Penguin Scribe — Competitive Analysis & Capability Report 2026",
        author="Penguin Biotechnologies PVT LTD",
        subject="Competitive Analysis: Penguin Scribe vs Nuance Dragon, Augnito, Whisper, Otter.ai, AWS",
    )

    st = build_styles()
    story = build_content(st)

    doc.build(
        story,
        onFirstPage=build_cover,
        onLaterPages=lambda c, d: None,
        canvasmaker=NumberedCanvas,
    )

    print(f"\n✓ PDF generated successfully:")
    print(f"  {OUTPUT_PATH}")
    size_kb = os.path.getsize(OUTPUT_PATH) / 1024
    print(f"  Size: {size_kb:.1f} KB\n")


if __name__ == "__main__":
    main()
