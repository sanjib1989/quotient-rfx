"""Renders deliverables/Quotient_Build_Note.md to a Word file with the same structure as the PDF:
page 1 is the one-page note, then the detail sections, then screenshots. Reuses the PDF renderer's
parser and captions so the two versions can't drift."""
import re
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.shared import Mm, Pt, RGBColor

from render_note import ROOT, SRC, SHOTS, CAPS, STRESS, STRESS_CAP, parse

OUT = ROOT / "deliverables/Quotient_Build_Note.docx"
INK, MUTED, BRAND = RGBColor(0x16, 0x18, 0x1D), RGBColor(0x5B, 0x61, 0x6E), RGBColor(0x3B, 0x4C, 0xCA)
FONT = "Arial"
TOKEN = re.compile(r"(\*\*.+?\*\*|https?://[^\s)|]+)")


def set_font(run, size, bold=False, color=INK):
    run.font.name = FONT
    run._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), FONT)
    run.font.size = Pt(size); run.font.bold = bold; run.font.color.rgb = color


def hyperlink(par, url, size):
    rid = par.part.relate_to(url, RT.HYPERLINK, is_external=True)
    h = OxmlElement("w:hyperlink"); h.set(qn("r:id"), rid)
    r = OxmlElement("w:r"); rpr = OxmlElement("w:rPr")
    for tag, val in [("w:rFonts", None), ("w:color", "3B4CCA"), ("w:sz", str(int(size * 2))), ("w:u", "single")]:
        e = OxmlElement(tag)
        if tag == "w:rFonts":
            e.set(qn("w:ascii"), FONT); e.set(qn("w:hAnsi"), FONT)
        else:
            e.set(qn("w:val"), val)
        rpr.append(e)
    t = OxmlElement("w:t"); t.text = url; t.set(qn("xml:space"), "preserve")
    r.append(rpr); r.append(t); h.append(r); par._p.append(h)


def add_inline(par, text, size, color=INK, bold=False):
    for part in TOKEN.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            set_font(par.add_run(part[2:-2]), size, True, color)
        elif part.startswith("http"):
            hyperlink(par, part, size)
        else:
            set_font(par.add_run(part), size, bold, color)


def spacing(par, before=0, after=4, line=1.15, indent=None, hang=None, keep_next=False):
    pf = par.paragraph_format
    pf.space_before, pf.space_after, pf.line_spacing = Pt(before), Pt(after), line
    if indent is not None:
        pf.left_indent = Mm(indent)
    if hang is not None:
        pf.first_line_indent = Mm(-hang)
    pf.keep_with_next = keep_next


def shade(cell, hex_fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd"); shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_fill)
    tcpr.append(shd)


def borders(table):
    tblpr = table._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for edge in ["top", "left", "bottom", "right", "insideH", "insideV"]:
        e = OxmlElement(f"w:{edge}")
        on = edge in ("insideH", "bottom")
        e.set(qn("w:val"), "single" if on else "nil"); e.set(qn("w:sz"), "4"); e.set(qn("w:color"), "DFE2EA")
        b.append(e)
    tblpr.append(b)


def add_table(doc, rows, width_mm, size):
    n = len(rows[0])
    fr = [0.26, 0.74] if n == 2 else [0.12, 0.70, 0.18]
    widths = [Mm(width_mm * f) for f in fr]
    t = doc.add_table(rows=len(rows), cols=n)
    t.alignment = WD_TABLE_ALIGNMENT.LEFT; t.autofit = False
    borders(t)
    for i, r in enumerate(rows):
        tr = t.rows[i]
        if i == 0:  # repeat the header row on each page
            trpr = tr._tr.get_or_add_trPr(); h = OxmlElement("w:tblHeader"); h.set(qn("w:val"), "true"); trpr.append(h)
        for j, txt in enumerate(r):
            c = tr.cells[j]; c.width = widths[j]
            shade(c, "3B4CCA" if i == 0 else ("FFFFFF" if i % 2 else "F5F6FA"))
            p = c.paragraphs[0]; spacing(p, 2, 2, 1.1)
            add_inline(p, txt, size, RGBColor(0xFF, 0xFF, 0xFF) if i == 0 else INK, bold=(i == 0))
    for j, col in enumerate(t.columns):
        col.width = widths[j]
    gap = doc.add_paragraph(); spacing(gap, 0, 4)


def add_blocks(doc, raw, size, width_mm, note):
    para, tbl = [], []
    def flush():
        nonlocal para
        if para:
            p = doc.add_paragraph(); spacing(p, 0, 4 if note else 6, 1.1 if note else 1.15); add_inline(p, " ".join(para), size); para = []
    for l in raw + [""]:
        if l.startswith("|"):
            flush()
            cells = [c.strip() for c in l.strip().strip("|").split("|")]
            if not all(re.fullmatch(r"-+", c) for c in cells):
                tbl.append(cells)
            continue
        if tbl:
            add_table(doc, tbl, width_mm, size - 0.5); tbl = []
        m = re.match(r"^(\d+)\. (.*)", l)
        if m or l.startswith("- "):
            flush()
            p = doc.add_paragraph(); spacing(p, 0, 3 if note else 4, 1.1 if note else 1.15, indent=6, hang=6)
            set_font(p.add_run((m.group(1) + "." if m else "•") + "\t"), size, color=INK)
            add_inline(p, m.group(2) if m else l[2:], size)
            continue
        if not l.strip():
            flush(); continue
        para.append(l.strip())


def footer(section):
    p = section.footer.paragraphs[0]; spacing(p, 0, 0)
    set_font(p.add_run("Quotient | Sanjib Deka | take-home prototype. All companies and prices in the demo are made up.\t"), 7.5, color=MUTED)
    p.paragraph_format.tab_stops.add_tab_stop(section.page_width - section.left_margin - section.right_margin, alignment=2)
    r = p.add_run(); set_font(r, 7.5, color=MUTED)
    for kind, text in [("begin", None), (None, "PAGE"), ("end", None)]:
        if kind:
            e = OxmlElement("w:fldChar"); e.set(qn("w:fldCharType"), kind)
        else:
            e = OxmlElement("w:instrText"); e.set(qn("xml:space"), "preserve"); e.text = text
        r._r.append(e)


def page_break(doc):
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


def heading(doc, text, size, before):
    p = doc.add_paragraph(); spacing(p, before, 4, keep_next=True)
    set_font(p.add_run(text), size, True, BRAND)


def main():
    title, sub, sections = parse(SRC.read_text())
    doc = Document()
    s = doc.sections[0]
    s.page_width, s.page_height = Mm(210), Mm(297)
    s.left_margin = s.right_margin = Mm(19); s.top_margin = Mm(16); s.bottom_margin = Mm(16)
    s.footer_distance = Mm(8)
    W = 210 - 38
    st = doc.styles["Normal"]; st.font.name = FONT; st.font.size = Pt(10)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    doc.core_properties.title = "Quotient: build note"; doc.core_properties.author = "Sanjib Deka"
    footer(s)

    p = doc.add_paragraph(); spacing(p, 0, 2); set_font(p.add_run(title), 16, True)
    for line in sub:
        p = doc.add_paragraph(); spacing(p, 0, 0); add_inline(p, line, 8, MUTED)
    spacing(p, 0, 6)

    first, rest = sections[0], sections[1:]
    add_blocks(doc, first[1], 10, W, note=True)
    page_break(doc)
    for t, raw in rest:
        heading(doc, t, 12.5, 10)
        add_blocks(doc, raw, 10, W, note=False)
    page_break(doc)
    heading(doc, "Screens", 12.5, 0)
    from PIL import Image as _I
    shots = [(SHOTS / f"{n}.png", c, W) for n, c in CAPS] + [(STRESS, STRESS_CAP, W * 0.55)]
    for path, cap, w in shots:
        if not path.exists():
            continue
        p = doc.add_paragraph(); spacing(p, 6, 2, keep_next=True)
        p.add_run().add_picture(str(path), width=Mm(w))
        c = doc.add_paragraph(); spacing(c, 0, 8); set_font(c.add_run(cap), 8.5, color=MUTED)
    doc.save(OUT)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
