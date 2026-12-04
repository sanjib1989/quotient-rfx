"""Renders deliverables/Quotient_Build_Note.md to a PDF: page 1 is the one-page note,
then what was built, edge cases, measurements and screenshots. Scoped to this file's shape."""
import re
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Image, KeepTogether)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "deliverables/Quotient_Build_Note.md"
OUT = ROOT / "deliverables/Quotient_Build_Note.pdf"
SHOTS = ROOT / "deliverables/shots"

# Arial Unicode has the rupee sign
for name, path in [("Body", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"), ("BodyB", "/System/Library/Fonts/Supplemental/Arial Bold.ttf")]:
    pdfmetrics.registerFont(TTFont(name, path))
pdfmetrics.registerFontFamily("Body", normal="Body", bold="BodyB", italic="Body", boldItalic="BodyB")

INK, MUTED, BRAND = colors.HexColor("#16181d"), colors.HexColor("#5b616e"), colors.HexColor("#3b4cca")


def styles(note):
    fs = 8.9 if note else 9.4
    lead = fs * 1.32
    return {
        "h1": ParagraphStyle("h1", fontName="BodyB", fontSize=15 if note else 17, leading=19 if note else 21, textColor=INK, spaceAfter=2),
        "sub": ParagraphStyle("sub", fontName="Body", fontSize=7.8, leading=10, textColor=MUTED, spaceAfter=5),
        "h2": ParagraphStyle("h2", fontName="BodyB", fontSize=10.5 if note else 12, leading=14, textColor=BRAND, spaceBefore=4 if note else 10, spaceAfter=3),
        "p": ParagraphStyle("p", fontName="Body", fontSize=fs, leading=lead, textColor=INK, spaceAfter=3.2 if note else 5),
        "li": ParagraphStyle("li", fontName="Body", fontSize=fs, leading=lead, textColor=INK, leftIndent=11, bulletIndent=0, spaceAfter=2.2 if note else 3),
        "cell": ParagraphStyle("cell", fontName="Body", fontSize=8.2, leading=10.6, textColor=INK),
        "cellh": ParagraphStyle("cellh", fontName="BodyB", fontSize=8.2, leading=10.6, textColor=colors.white),
        "cap": ParagraphStyle("cap", fontName="Body", fontSize=8, leading=10, textColor=MUTED, spaceAfter=10),
    }


def inline(t):
    t = t.replace("₹/", "INR/").replace("₹", "INR ")  # no installed PDF font has the rupee glyph
    t = t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    t = re.sub(r"(https?://[^\s)]+)", r'<link href="\1" color="#3b4cca">\1</link>', t)
    return t


def table(rows, st, widths):
    data = [[Paragraph(inline(c), st["cellh"] if i == 0 else st["cell"]) for c in r] for i, r in enumerate(rows)]
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), BRAND), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f5f6fa")]),
                           ("LINEBELOW", (0, 0), (-1, -1), 0.3, colors.HexColor("#dfe2ea")),
                           ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
    return t


def parse(md):
    lines = md.split("\n")
    sections = []  # (title, [blocks])
    title, sub, cur = None, [], None
    for l in lines:
        if l.startswith("# "):
            title = l[2:].strip(); continue
        if l.startswith("## "):
            cur = [l[3:].strip(), []]; sections.append(cur); continue
        if cur is None:
            if l.strip(): sub.append(l.strip())
            continue
        cur[1].append(l)
    return title, sub, sections


def blocks(raw, st, width):
    out, para, tbl = [], [], []
    def flush():
        nonlocal para
        if para: out.append(Paragraph(inline(" ".join(para)), st["p"])); para = []
    for l in raw + [""]:
        if l.startswith("|"):
            flush()
            cells = [c.strip() for c in l.strip().strip("|").split("|")]
            if not all(re.fullmatch(r"-+", c) for c in cells): tbl.append(cells)
            continue
        if tbl:
            n = len(tbl[0]); w = [width * 0.18] + [width * 0.82 / (n - 1)] * (n - 1) if n == 2 else [width * 0.12, width * 0.70, width * 0.18]
            if n == 2: w = [width * 0.26, width * 0.74]
            out.append(table(tbl, st, w)); out.append(Spacer(1, 6)); tbl = []
        m = re.match(r"^(\d+)\. (.*)", l)
        if m:
            flush(); out.append(Paragraph(inline(m.group(2)), st["li"], bulletText=m.group(1) + ".")); continue
        if l.startswith("- "):
            flush(); out.append(Paragraph(inline(l[2:]), st["li"], bulletText="•")); continue
        if not l.strip(): flush(); continue
        para.append(l.strip())
    return out


def footer(canvas, doc):
    canvas.saveState(); canvas.setFont("Body", 7); canvas.setFillColor(MUTED)
    canvas.drawString(16 * mm, 9 * mm, "Quotient · Sanjib Deka · take-home prototype · all companies and prices in the demo are fictional")
    canvas.drawRightString(A4[0] - 16 * mm, 9 * mm, str(doc.page)); canvas.restoreState()


def main():
    title, sub, sections = parse(SRC.read_text())
    doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=12 * mm, bottomMargin=14 * mm,
                            title="Quotient: build note", author="Sanjib Deka")
    W = A4[0] - 32 * mm
    st1, st = styles(True), styles(False)
    story = [Paragraph(inline(title), st1["h1"]), Paragraph("<br/>".join(inline(s) for s in sub), st1["sub"])]
    first, rest = sections[0], sections[1:]
    story += blocks(first[1], st1, W)
    story.append(PageBreak())
    for t, raw in rest:
        story.append(Paragraph(inline(t), st["h2"]))
        story += blocks(raw, st, W)
    story.append(PageBreak())
    story.append(Paragraph("Screens", st["h2"]))
    caps = [("rfx", "The RFx that went out: 30 lines, terms, questionnaire, five vendors. A second tab drafts a new RFx with the co-pilot."),
            ("responses", "Five replies in five shapes. Each is read live by Claude, or replayed from a recorded run. Any file can be uploaded."),
            ("compare", "The levelled comparison: INR per piece, ex-GST, landed. Status dots show what's verified, in review, a spec deviation or missing."),
            ("drawer", "Click any price: what the vendor wrote, where, the conversion steps (code, not the model), the flags, and the source."),
            ("clarify", "Clarification round: each vendor's reply is read against only its open items and shown as a before/after diff the buyer approves. A should-cost and negotiation tab sits next to it."),
            ("term", "Will these prices hold for 12 months? Each vendor's price-hold terms in its own words, the 12-month cost of every award under four market cases, and the clause to write into the contract."),
            ("award", "Award decision: scenario totals, a 'can I defend this?' checklist, award by line, clarification emails and the award pack.")]
    for name, cap in caps:
        p = SHOTS / f"{name}.png"
        if p.exists():
            from PIL import Image as _I
            iw, ih = _I.open(p).size
            img = Image(str(p), width=W, height=W * ih / iw)
            story.append(KeepTogether([img, Paragraph(cap, st["cap"])]))
    stress = ROOT / "deliverables/stress-test/V6_Vighnaharta_quote_photo.jpg"
    if stress.exists():
        from PIL import Image as _I
        iw, ih = _I.open(stress).size
        sw = W * 0.55
        story.append(KeepTogether([Image(str(stress), width=sw, height=sw * ih / iw),
            Paragraph("Stress test: the deliberately degraded photo exactly as the model received it (980 x 1198, JPEG quality 30). 11 of 15 prices read exactly; the other 4 were all flagged.", st["cap"])]))
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
