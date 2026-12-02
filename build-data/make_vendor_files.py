"""Renders the five vendor responses in the shapes real vendors send:
V1 Excel in their own template, V2 PDF on letterhead (footnote discount, per-100 units),
V3 Word letter in USD per 1000 pcs (27 of 30 lines, prices partly in prose),
V4 angled phone photo of a GST-inclusive rate card (smudges, a handwritten correction),
V5 a one-line email quoting INR per kg. All names are fictional.
"""
import json, random
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from docx import Document
from docx.shared import Pt, RGBColor

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app/vendor-files"
OUT.mkdir(parents=True, exist_ok=True)
rfx = json.loads((ROOT / "app/data/rfx.json").read_text())
gt = json.loads((ROOT / "build-data/ground_truth.json").read_text())["vendors"]
L = {l["id"]: l for l in rfx["lines"]}
random.seed(7)


def size(l):
    a, b, c = l["dims_mm"]
    return f"{a}x{b}x{c}" if c else f"{a}x{b}"


# ---------------------------------------------------------------- V1 Excel
def v1_excel():
    wb = Workbook()
    ws = wb.active
    ws.title = "Quotation"
    bold = Font(bold=True)
    ws.merge_cells("A1:H1"); ws["A1"] = "SHREE BALAJI CORRUGATORS"; ws["A1"].font = Font(bold=True, size=16, color="8B0000")
    ws.merge_cells("A2:H2"); ws["A2"] = "Gat No. 214, Kharabwadi, Chakan, Pune 410501  |  GSTIN 27AAXFS0000X1Z5 (sample)"
    ws.merge_cells("A3:H3"); ws["A3"] = "QUOTATION No. SBC/Q/26-27/318   Date: 18-11-2026   Kind Attn: Ms. Priya Nair, Kaveri Home Appliances"
    hdr = ["Sr", "Our Code", "Item Description", "Size (mm) LxWxH", "Ply", "Paper Spec Offered (GSM)", "Rate / Pc (Rs.)", "MOQ (pcs)"]
    for i, h in enumerate(hdr, 1):
        c = ws.cell(row=5, column=i, value=h); c.font = bold
        c.fill = PatternFill("solid", fgColor="FFE699"); c.alignment = Alignment(wrap_text=True, vertical="center")
    order = sorted(rfx["lines"], key=lambda l: (l["ply"], -l["annual_qty"]))
    r = 6
    for n, l in enumerate(order, 1):
        e = gt["V1"][l["id"]]
        spec = e.get("offered_board_gsm", l["board_gsm"])
        short = l["description"].replace(" unit carton", "").replace(" carton", "")
        ws.cell(row=r, column=1, value=n)
        ws.cell(row=r, column=2, value=f"SBC-{l['ply']}{n:02d}")
        ws.cell(row=r, column=3, value=f"{l['ply']} Ply {l['type'].split()[0]} - {short}")
        ws.cell(row=r, column=4, value=size(l))
        ws.cell(row=r, column=5, value=l["ply"])
        ws.cell(row=r, column=6, value=spec)
        c = ws.cell(row=r, column=7, value=e["price"]); c.number_format = '"₹"#,##0.00'
        ws.cell(row=r, column=8, value=5000 if l["ply"] == 3 else 1000)
        r += 1
    r += 1
    notes = ["NOTES:", "1. GST @18% extra as applicable.", "2. Freight: included up to Chakan plant. Hosur deliveries: Rs. 2.50 per pc extra.",
             "3. Paper spec as offered above. Higher GSM on request at extra cost.", "4. Rates valid till 28-Feb-2027, subject to kraft paper price variation beyond 5%."]
    for t in notes:
        ws.cell(row=r, column=2, value=t).font = Font(italic=t != "NOTES:", bold=t == "NOTES:"); r += 1
    for col, w in zip("ABCDEFGH", [5, 11, 44, 16, 6, 24, 14, 11]):
        ws.column_dimensions[col].width = w

    t = wb.create_sheet("Commercial Terms")
    rows = [("Payment", "45 days from date of invoice"), ("Delivery", "7-8 working days from PO"), ("Price validity", "Till 28-Feb-2027"),
            ("Freight", "Included to Chakan. Hosur: Rs. 2.50/pc extra"), ("Packing", "Bundled & strapped, on pallet on request"),
            ("Insurance", "Transit insurance by us up to your gate")]
    for i, (a, b) in enumerate(rows, 1):
        t.cell(row=i, column=1, value=a).font = bold; t.cell(row=i, column=2, value=b)
    t.column_dimensions["A"].width = 18; t.column_dimensions["B"].width = 60

    q = wb.create_sheet("Vendor Assessment")
    qa = [("Monthly capacity", "600 MT, running at ~65%"), ("ISO 9001", "Yes - certificate attached (valid to Mar-2028)"),
          ("Testing lab", "Yes. BCT, ECT, Bursting, GSM, Cobb & moisture in-house"), ("Lot-wise test certificate", "Yes, with every invoice"),
          ("Lead time", "7-8 days"), ("Paper source", "Recycled kraft from 2 mills, no FSC"), ("Rejection replacement", "Within 48 hrs"),
          ("Payment terms 60 days", "Not possible. 45 days best.")]
    q.cell(row=1, column=1, value="Point").font = bold; q.cell(row=1, column=2, value="Our Response").font = bold
    for i, (a, b) in enumerate(qa, 2):
        q.cell(row=i, column=1, value=a); q.cell(row=i, column=2, value=b)
    q.column_dimensions["A"].width = 26; q.column_dimensions["B"].width = 60
    wb.save(OUT / "V1_ShreeBalaji_Quotation.xlsx")


# ---------------------------------------------------------------- certificates
def cert_pdf(path, body_lines, title):
    doc = SimpleDocTemplate(str(path), pagesize=A4, topMargin=30 * mm)
    ss = getSampleStyleSheet()
    els = [Paragraph(f"<b>{title}</b>", ParagraphStyle("t", parent=ss["Title"], fontSize=20)), Spacer(1, 12)]
    for b in body_lines:
        els += [Paragraph(b, ParagraphStyle("b", parent=ss["Normal"], fontSize=12, leading=18, alignment=1)), Spacer(1, 6)]
    doc.build(els)


# ---------------------------------------------------------------- V2 PDF
def v2_pdf():
    path = OUT / "V2_Deccan_Quotation.pdf"
    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=12 * mm, bottomMargin=14 * mm)
    ss = getSampleStyleSheet()
    small = ParagraphStyle("s", parent=ss["Normal"], fontSize=7.2, leading=9)
    norm = ParagraphStyle("n", parent=ss["Normal"], fontSize=9, leading=12)
    els = []
    head = Table([[Paragraph("<font size=17 color='#1F3A68'><b>DECCAN PACKAGING INDUSTRIES</b></font><br/><font size=8>Corrugated Boxes | Die-cut | Partitions<br/>"
                             "No. 41, SIPCOT Industrial Complex Phase II, Hosur 635109 | GSTIN 33AAXFD0000X1Z2 (sample) | quotes@deccanpack.example</font>", ss["Normal"])]],
                 colWidths=[182 * mm])
    head.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 2, colors.HexColor("#1F3A68"))]))
    els += [head, Spacer(1, 6)]
    els.append(Paragraph("Ref: DPI/KHA/1126/07 &nbsp;&nbsp; Date: 19 November 2026<br/>To: Purchase Dept., Kaveri Home Appliances Ltd. &nbsp; Your RFQ: KHA/PKG/2027/014", norm))
    els.append(Spacer(1, 6))
    els.append(Paragraph("Dear Madam, with reference to your enquiry we are pleased to submit our best rates as under:", norm))
    els.append(Spacer(1, 6))
    data = [["Your\nItem", "Description", "Size (mm)", "Ply", "Rate (Rs.)", "Unit"]]
    for l in rfx["lines"]:
        e = gt["V2"][l["id"]]
        unit = "Per 100 Nos." if e["unit"] == "per 100 nos" else "Each"
        price = f"{e['price']:,.0f}" if e["unit"] == "per 100 nos" else f"{e['price']:,.2f}"
        data.append([str(int(l["id"][1:])), l["description"], size(l), str(l["ply"]), price + ("*" if l["plant"] == "Chakan" else ""), unit])
    t = Table(data, colWidths=[12 * mm, 78 * mm, 30 * mm, 10 * mm, 22 * mm, 26 * mm], repeatRows=1)
    t.setStyle(TableStyle([("FONTSIZE", (0, 0), (-1, -1), 7.6), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DCE3EE")),
                           ("GRID", (0, 0), (-1, -1), 0.3, colors.grey), ("ALIGN", (4, 1), (4, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    els += [t, Spacer(1, 4)]
    els.append(Paragraph("* Rates are ex-works Hosur. For deliveries to your Chakan plant, freight will be charged at actuals.", small))
    els.append(Paragraph("GST @ 18% extra. Rates valid for 60 days from date of quotation.", small))
    els.append(Spacer(1, 8))
    els.append(Paragraph("<b>Terms &amp; Conditions</b>", norm))
    terms = ["Payment: 60 days from GRN acceptable.", "Delivery: 10-12 days from receipt of PO and approved artwork.",
             "Quality: Every lot will be dispatched with our test certificate (BCT, Bursting, Moisture).",
             "Rejections: Rejected material will be replaced within 3 working days of intimation.",
             "Kraft: Sourced from recycled mills in Tamil Nadu. FSC material available on request at 6% premium.",
             "Capacity: 380 MT per month, approx. 75% utilised. In-house lab with BCT, Bursting and GSM testers (ECT outsourced).",
             "ISO 9001:2015 certified (copy enclosed)."]
    for x in terms:
        els.append(Paragraph("&bull; " + x, norm))
    els.append(Spacer(1, 10))
    els.append(Paragraph("Thanking you and assuring you of our best services,<br/>For Deccan Packaging Industries<br/><br/>K. Ramesh, Marketing Manager", norm))
    els.append(Spacer(1, 16))
    els.append(Paragraph("Note: Prices are subject to change in case of revision in paper prices by mills. Disputes subject to Hosur jurisdiction. "
                         "A trade discount of 3% will be extended on all invoices where the buyer's annual offtake exceeds Rs. 75 lakhs. "
                         "E&amp;OE.", ParagraphStyle("f", parent=small, fontSize=6.3, textColor=colors.HexColor("#555555"))))
    doc.build(els)
    cert_pdf(OUT / "V2_Deccan_ISO9001_Certificate.pdf",
             ["This is to certify that the Quality Management System of", "<b>DECCAN PACKAGING INDUSTRIES</b>", "No. 41, SIPCOT Phase II, Hosur",
              "has been assessed and found to conform to", "<b>ISO 9001:2015</b>", "Scope: Manufacture of corrugated boxes and packaging components",
              "Certificate No. QMS/26-1187 &nbsp; Issued: 01 September 2023", "<b>Valid until: 31 August 2026</b>", "Issued by: Example Certification Services Pvt Ltd (fictional)"],
             "CERTIFICATE OF REGISTRATION")


# ---------------------------------------------------------------- V3 Word
def v3_docx():
    d = Document()
    st = d.styles["Normal"]; st.font.name = "Calibri"; st.font.size = Pt(10.5)
    h = d.add_paragraph(); r = h.add_run("Pacific Fibre Packaging (India) Pvt Ltd"); r.bold = True; r.font.size = Pt(16); r.font.color.rgb = RGBColor(0, 90, 70)
    d.add_paragraph("Plot 7, SIPCOT Industrial Park, Sriperumbudur 602105  |  A member of the Pacific Fibre group, Singapore")
    d.add_paragraph("20 November 2026")
    d.add_paragraph("Ms. Priya Nair\nCategory Buyer, Packaging\nKaveri Home Appliances Ltd")
    d.add_paragraph("Subject: Our offer against your RFQ KHA/PKG/2027/014 (corrugated packaging, CY2027)")
    d.add_paragraph("Dear Ms. Nair,")
    d.add_paragraph(
        "Thank you for inviting Pacific Fibre to quote. As a group policy for multi-year contracts, our prices are quoted in US Dollars per thousand pieces "
        "and invoiced in INR at the RBI reference rate on the date of invoice. Prices exclude GST and include delivery to both your Chakan and Hosur plants. "
        "Our offer is valid for 90 days. We accept your 60-day payment terms from GRN, although we request 30 days for the first two purchase orders while "
        "the account is set up. Standard lead time is 12 days from PO; 6 days for repeat orders against an agreed monthly schedule.")
    d.add_paragraph("Prices for the cartons are below.")
    tbl = d.add_table(rows=1, cols=4); tbl.style = "Light Grid Accent 1"
    for i, hname in enumerate(["Item", "Description", "Board (GSM)", "USD / 1000 pcs"]):
        tbl.rows[0].cells[i].text = hname
    for l in rfx["lines"]:
        if l["id"] not in gt["V3"] or l["type"] != "Regular slotted carton":
            continue
        c = tbl.add_row().cells
        c[0].text = str(int(l["id"][1:])); c[1].text = f"{l['description']} ({size(l)})"; c[2].text = l["board_gsm"]; c[3].text = f"{gt['V3'][l['id']]['price']:,.1f}"
    d.add_paragraph()
    rest = [l for l in rfx["lines"] if l["id"] in gt["V3"] and l["type"] != "Regular slotted carton"]
    names = {"L23": "the mixer jar die-cut tray", "L24": "the kettle base tray", "L25": "the 4-cell partition set", "L26": "the 600 x 400 pads", "L27": "the fan edge sleeves"}
    parts = [f"{names[l['id']]} (item {int(l['id'][1:])}) at USD {gt['V3'][l['id']]['price']:,.1f}" for l in rest]
    d.add_paragraph("For the inserts we can offer " + ", ".join(parts[:-1]) + " and " + parts[-1] + ", all per thousand pieces on the same terms as above.")
    d.add_paragraph("We regret that we cannot quote items 28, 29 and 30 (7-ply heavy duty). Our Sriperumbudur corrugator runs up to 5-ply only.")
    d.add_paragraph(
        "On your supplier questionnaire: we are ISO 9001:2015 certified (certificate enclosed, valid to June 2028) and our kraft is FSC Mix certified "
        "(certificate enclosed). Our in-house laboratory tests BCT, ECT, bursting strength, GSM, Cobb and moisture, and every lot ships with a test report. "
        "Monthly converting capacity is 1,100 MT and we are at about 80% utilisation, so we have roughly 200 MT a month available. Rejected lots are "
        "replaced within 48 hours at our cost.")
    d.add_paragraph("We would value the opportunity to support Kaveri. Please contact me for any clarification.")
    d.add_paragraph("Warm regards,\nAnita Menon\nKey Account Manager, Pacific Fibre Packaging (India)")
    d.save(OUT / "V3_PacificFibre_Offer.docx")
    cert_pdf(OUT / "V3_PacificFibre_ISO9001.pdf",
             ["This certifies that", "<b>PACIFIC FIBRE PACKAGING (INDIA) PVT LTD</b>", "Sriperumbudur, Tamil Nadu", "operates a Quality Management System which complies with",
              "<b>ISO 9001:2015</b>", "Certificate No. IN-QMS-55120 &nbsp; Original approval: 12 June 2019", "<b>Expiry date: 11 June 2028</b>",
              "Example Assurance Ltd (fictional)"], "CERTIFICATE OF APPROVAL")
    cert_pdf(OUT / "V3_PacificFibre_FSC_Certificate.pdf",
             ["Chain of Custody certificate", "<b>PACIFIC FIBRE PACKAGING (INDIA) PVT LTD</b>", "Product group: Corrugated board and boxes, FSC Mix",
              "Certificate code: EX-COC-008812 (sample)", "<b>Valid until: 03 February 2029</b>"], "FSC CHAIN OF CUSTODY")


# ---------------------------------------------------------------- V4 photo
def font(name, sz):
    for p in [f"/System/Library/Fonts/Supplemental/{name}", f"/System/Library/Fonts/{name}", "/System/Library/Fonts/Supplemental/Courier New.ttf"]:
        try:
            return ImageFont.truetype(p, sz)
        except OSError:
            continue
    return ImageFont.load_default()


def perspective_coeffs(src, dst):
    m = []
    for (x, y), (u, v) in zip(dst, src):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    A = np.array(m, dtype=float)
    B = np.array([c for p in src for c in p], dtype=float)
    return np.linalg.solve(A, B).tolist()


def v4_photo():
    W, H = 2000, 2900
    card = Image.new("RGB", (W, H), (247, 244, 236))
    d = ImageDraw.Draw(card)
    f_title = font("Courier New Bold.ttf", 62); f_sub = font("Courier New.ttf", 34); f_row = font("Courier New.ttf", 40)
    f_hand = font("Bradley Hand Bold.ttf", 52)
    d.text((W / 2, 110), "UNNATI CORRUGATED BOXES", fill=(20, 20, 20), font=f_title, anchor="mm")
    d.text((W / 2, 180), "Bhosari MIDC, Pune  *  Ph 98xxxxxx21", fill=(40, 40, 40), font=f_sub, anchor="mm")
    d.text((W / 2, 250), "RATE LIST  w.e.f. 15-Nov-2026  (per box/pc, INCL. GST @18%)", fill=(20, 20, 20), font=f_sub, anchor="mm")
    x0, x1, x2, x3, x4 = 90, 210, 1010, 1430, 1910
    y = 320
    d.line((x0, y, x4, y), fill=(0, 0, 0), width=3)
    for x, t in [(x0 + 15, "No"), (x1 + 15, "Item"), (x2 + 15, "Size mm"), (x3 + 15, "Ply   Rate Rs")]:
        d.text((x, y + 18), t, fill=(0, 0, 0), font=f_row)
    y += 80
    d.line((x0, y, x4, y), fill=(0, 0, 0), width=3)
    row_h = 78
    rows_y = {}
    for i, l in enumerate(rfx["lines"], 1):
        e = gt["V4"][l["id"]]
        short = l["description"][:30]
        d.text((x0 + 15, y + 18), f"{i:>2}", fill=(25, 25, 25), font=f_row)
        d.text((x1 + 15, y + 18), short, fill=(25, 25, 25), font=f_row)
        d.text((x2 + 15, y + 18), size(l), fill=(25, 25, 25), font=f_row)
        d.text((x3 + 15, y + 18), f"{l['ply']}", fill=(25, 25, 25), font=f_row)
        price = e.get("printed_price_struck_out", e["price"])
        d.text((x4 - 25, y + 18), f"{price:,.2f}", fill=(25, 25, 25), font=f_row, anchor="ra")
        rows_y[l["id"]] = y
        y += row_h
        d.line((x0, y, x4, y), fill=(150, 150, 150), width=1)
    for x in (x0, x1, x2, x3, x4):
        d.line((x, 320, x, y), fill=(0, 0, 0), width=2)
    d.text((x0 + 15, y + 30), "Transport extra at actuals. Payment 30 days. Prices subject to paper rate.", fill=(30, 30, 30), font=f_sub)
    # handwritten correction on L16: strike printed price, write new one in blue
    yy = rows_y["L16"]
    d.line((x4 - 230, yy + 40, x4 - 20, yy + 36), fill=(20, 40, 160), width=6)
    d.text((x4 + 10 - 250, yy - 20), f"{gt['V4']['L16']['price']:,.2f}", fill=(25, 45, 170), font=f_hand, anchor="ra")
    card = card.convert("RGBA")
    # smudges over L09 and L21 rates (coffee ring / thumb smear)
    for lid, strength in (("L09", 230), ("L21", 170)):
        yy = rows_y[lid]
        sm = Image.new("RGBA", card.size, (0, 0, 0, 0))
        sd = ImageDraw.Draw(sm)
        sd.ellipse((x4 - 330, yy - 25, x4 + 10, yy + 105), fill=(150, 110, 60, strength))
        sm = sm.filter(ImageFilter.GaussianBlur(14))
        card = Image.alpha_composite(card, sm)
    card = card.convert("RGB")
    # place on a darker desk, angled
    desk = Image.new("RGB", (2600, 3300), (92, 74, 58))
    dn = (np.random.default_rng(3).normal(0, 9, (3300, 2600, 1))).astype(np.int16)
    desk = Image.fromarray(np.clip(np.array(desk).astype(np.int16) + dn, 0, 255).astype(np.uint8))
    src = [(0, 0), (W, 0), (W, H), (0, H)]
    dst = [(330, 250), (2310, 215), (2420, 3110), (210, 3050)]
    coeffs = perspective_coeffs(src, dst)
    warped = card.transform(desk.size, Image.PERSPECTIVE, coeffs, Image.BICUBIC)
    mask = Image.new("L", (W, H), 255).transform(desk.size, Image.PERSPECTIVE, coeffs, Image.BICUBIC)
    desk.paste(warped, (0, 0), mask)
    # uneven lighting: shadow from the phone across the top-left
    g = np.linspace(0.62, 1.05, desk.size[0])[None, :, None] * np.linspace(0.75, 1.0, desk.size[1])[:, None, None]
    arr = np.clip(np.array(desk).astype(float) * g, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr).rotate(-1.2, resample=Image.BICUBIC, fillcolor=(70, 56, 44)).filter(ImageFilter.GaussianBlur(1.1))
    img = img.resize((1560, 1980), Image.LANCZOS)
    img.save(OUT / "V4_Unnati_RateCard_photo.jpg", quality=72)


# ---------------------------------------------------------------- V5 email
def v5_email():
    body = """From: Rajesh Agarwal <rajesh@mahalaxmipackers.example>
To: Priya Nair <priya.nair@kaveri-appliances.example>
Subject: Re: RFQ KHA/PKG/2027/014 - Corrugated packaging CY2027
Date: Fri, 20 Nov 2026 21:47:12 +0530

Priya ji,

₹42/kg for the 5-ply, 38 for the 3-ply, rest same as last year, freight extra.
Quality docs same as last year.

Regards
Rajesh
Mahalaxmi Packers, Chakan
Sent from my iPhone
"""
    (OUT / "V5_Mahalaxmi_email.eml").write_text(body)


v1_excel(); v2_pdf(); v3_docx(); v4_photo(); v5_email()
cert_pdf(OUT / "V1_ShreeBalaji_ISO9001.pdf",
         ["This is to certify that", "<b>SHREE BALAJI CORRUGATORS</b>", "Chakan, Pune", "has implemented a Quality Management System conforming to",
          "<b>ISO 9001:2015</b>", "Certificate No. 26-QM-4471", "<b>Valid until: 31 March 2028</b>", "Example Registrar Pvt Ltd (fictional)"], "ISO 9001 CERTIFICATE")
print(sorted(p.name for p in OUT.iterdir()))
