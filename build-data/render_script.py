"""Renders deliverables/Demo_Video_Script.md to a PDF that's easy to read while recording.
Same fonts and colours as the build note. Scoped to this file's shape: headings, paragraphs,
bullets (with one level of nesting) and numbered lists."""
import re
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, KeepTogether

from render_note import ROOT, INK, MUTED, BRAND, inline

import sys
NAME = sys.argv[1] if len(sys.argv) > 1 else "Demo_Video_Script"
SRC = ROOT / f"deliverables/{NAME}.md"
OUT = ROOT / f"deliverables/{NAME}.pdf"
LABEL = {"Demo_Video_Script": "Loom walkthrough script", "Video_Narration": "Loom narration"}.get(NAME, NAME)

FS = 10.5
ST = {
    "h1": ParagraphStyle("h1", fontName="BodyB", fontSize=17, leading=21, textColor=INK, spaceAfter=8),
    "h2": ParagraphStyle("h2", fontName="BodyB", fontSize=12, leading=15, textColor=BRAND, spaceBefore=12, spaceAfter=5, keepWithNext=1),
    "p": ParagraphStyle("p", fontName="Body", fontSize=FS, leading=FS * 1.4, textColor=INK, spaceAfter=5),
    "cue": ParagraphStyle("cue", fontName="Body", fontSize=9.2, leading=12.5, textColor=MUTED, spaceAfter=5, leftIndent=8),
    "li": ParagraphStyle("li", fontName="Body", fontSize=FS, leading=FS * 1.4, textColor=INK, leftIndent=13, bulletIndent=2, bulletFontName="Body", spaceAfter=4),
    "li2": ParagraphStyle("li2", fontName="Body", fontSize=FS, leading=FS * 1.4, textColor=INK, leftIndent=26, bulletIndent=15, bulletFontName="Body", spaceAfter=3),
}


def fmt(t):
    t = inline(t)
    return re.sub(r"`([^`]+)`", r"<font color='#5b616e'>\1</font>", t)


def footer(canvas, doc):
    canvas.saveState(); canvas.setFont("Body", 7.5); canvas.setFillColor(MUTED)
    canvas.drawString(16 * mm, 9 * mm, f"Quotient | {LABEL}")
    canvas.drawRightString(A4[0] - 16 * mm, 9 * mm, str(doc.page)); canvas.restoreState()


def main():
    story, section = [], []
    def close_section():
        # keep each heading with its first couple of lines
        nonlocal section
        if section:
            story.append(KeepTogether(section[:3])); story.extend(section[3:]); section = []
    for l in SRC.read_text().split("\n"):
        if not l.strip():
            continue
        if l.startswith("# "):
            story.append(Paragraph(fmt(l[2:]), ST["h1"])); continue
        if l.startswith("## "):
            close_section(); section.append(Paragraph(fmt(l[3:]), ST["h2"])); continue
        target = section if section else story
        m = re.match(r"^(\d+)\. (.*)", l)
        if m:
            target.append(Paragraph(fmt(m.group(2)), ST["li"], bulletText=m.group(1) + ".")); continue
        if l.startswith("  - "):
            target.append(Paragraph(fmt(l[4:]), ST["li2"], bulletText="◦")); continue
        if l.startswith("- "):
            target.append(Paragraph(fmt(l[2:]), ST["li"], bulletText="•")); continue
        if l.startswith("[") and l.rstrip().endswith("]"):
            target.append(Paragraph(fmt(l.strip()), ST["cue"])); continue
        target.append(Paragraph(fmt(l.strip()), ST["p"]))
    close_section()
    doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                            title=f"Quotient: {LABEL}", author="Sanjib Deka")
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
