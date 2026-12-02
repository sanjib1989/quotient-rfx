"""Builds the demo RFx (30 corrugated lines), last year's contract prices and the
hidden ground truth each vendor 'meant' to quote. All companies are fictional.

Outputs:
  app/data/rfx.json            the RFx the buyer sent (what the app knows)
  app/data/history.json        FY26 contract prices + vendor master docs on file
  build-data/ground_truth.json what each vendor really quoted (never deployed;
                               used to build the vendor files and to score extraction)
"""
import json, random, math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
random.seed(14)

# id, description, kind, ply, (L, W, H) mm, board GSM by layer, print colours, annual qty, plant
LINES = [
    ("L01", "Mixer grinder jar inner carton", "RSC", 3, (180, 180, 260), "150/120/150", 1, 120000, "Chakan"),
    ("L02", "Hand blender unit carton", "RSC", 3, (320, 110, 90), "150/120/150", 2, 90000, "Chakan"),
    ("L03", "Electric kettle unit carton", "RSC", 3, (230, 200, 250), "150/120/150", 2, 110000, "Hosur"),
    ("L04", "Steam iron unit carton", "RSC", 3, (300, 140, 160), "150/120/150", 2, 95000, "Hosur"),
    ("L05", "Spare jar carton (small)", "RSC", 3, (150, 150, 200), "120/100/120", 1, 60000, "Chakan"),
    ("L06", "Spare blade kit carton", "RSC", 3, (140, 100, 60), "120/100/120", 1, 80000, "Chakan"),
    ("L07", "Toaster unit carton", "RSC", 3, (300, 200, 210), "150/120/150", 2, 70000, "Hosur"),
    ("L08", "Sandwich maker unit carton", "RSC", 3, (280, 260, 110), "150/120/150", 2, 55000, "Hosur"),
    ("L09", "Induction cooktop unit carton", "RSC", 3, (390, 310, 100), "180/120/180", 2, 65000, "Chakan"),
    ("L10", "Accessory pouch outer carton", "RSC", 3, (250, 180, 120), "120/100/120", 0, 40000, "Chakan"),
    ("L11", "Mixer grinder master (4 units)", "RSC", 5, (460, 380, 320), "180/120/150/120/180", 1, 30000, "Chakan"),
    ("L12", "Mixer grinder export master (2 units)", "RSC", 5, (420, 250, 330), "200/150/150/150/200", 2, 18000, "Chakan"),
    ("L13", "Kettle shipper (6 units)", "RSC", 5, (620, 420, 270), "180/120/150/120/180", 1, 19000, "Hosur"),
    ("L14", "Iron shipper (8 units)", "RSC", 5, (610, 330, 340), "180/120/150/120/180", 1, 12500, "Hosur"),
    ("L15", "Toaster shipper (4 units)", "RSC", 5, (610, 410, 230), "180/120/150/120/180", 1, 17500, "Hosur"),
    ("L16", "Ceiling fan carton (single)", "RSC", 5, (720, 180, 180), "180/120/150/120/180", 2, 85000, "Chakan"),
    ("L17", "Pedestal fan carton", "RSC", 5, (560, 360, 230), "180/120/150/120/180", 2, 42000, "Chakan"),
    ("L18", "Table fan carton", "RSC", 5, (430, 260, 450), "180/120/150/120/180", 2, 38000, "Chakan"),
    ("L19", "Wall fan carton", "RSC", 5, (450, 210, 450), "180/120/150/120/180", 2, 26000, "Hosur"),
    ("L20", "Air cooler motor carton", "RSC", 5, (350, 300, 280), "180/120/150/120/180", 1, 22000, "Chakan"),
    ("L21", "Water heater (15L) carton", "RSC", 5, (420, 400, 540), "200/150/150/150/200", 2, 24000, "Hosur"),
    ("L22", "Microwave oven carton (20L)", "RSC", 5, (520, 420, 340), "200/150/150/150/200", 2, 30000, "Hosur"),
    ("L23", "Die-cut tray, mixer jar set", "DIECUT", 3, (440, 360, 80), "150/120/150", 0, 140000, "Chakan"),
    ("L24", "Die-cut tray, kettle base", "DIECUT", 3, (220, 200, 70), "150/120/150", 0, 110000, "Hosur"),
    ("L25", "Partition set, 4-cell (mixer master)", "PARTITION", 3, (440, 360, 300), "120/100/120", 0, 120000, "Chakan"),
    ("L26", "Corrugated pad 600x400", "PAD", 3, (600, 400, 0), "120/100/120", 0, 240000, "Chakan"),
    ("L27", "Edge protector sleeve, fan carton", "SLEEVE", 3, (700, 160, 0), "150/120/150", 0, 170000, "Chakan"),
    ("L28", "Heavy-duty 7-ply, air cooler body", "RSC", 7, (620, 450, 980), "200/150/150/150/150/150/200", 1, 14000, "Chakan"),
    ("L29", "Heavy-duty 7-ply, water heater 25L", "RSC", 7, (480, 460, 640), "200/150/150/150/150/150/200", 1, 11000, "Hosur"),
    ("L30", "Heavy-duty 7-ply, export pallet box", "RSC", 7, (1100, 900, 700), "230/150/180/150/180/150/230", 1, 2500, "Chakan"),
]

FLUTE_TAKEUP = 1.45


def board_gsm(spec):
    layers = [int(x) for x in spec.split("/")]
    liners = layers[0::2]
    flutes = layers[1::2]
    return sum(liners) + FLUTE_TAKEUP * sum(flutes)


def area_m2(kind, L, W, H):
    if kind == "RSC":
        return (2 * L + 2 * W + 35) * (W + H) / 1e6
    if kind == "DIECUT":
        return (L + 2 * H + 20) * (W + 2 * H + 20) / 1e6
    if kind == "PARTITION":
        return (2 * L * H + 2 * W * H) / 1e6 * 1.08
    if kind in ("PAD", "SLEEVE"):
        return L * W / 1e6
    raise ValueError(kind)


RATE_PER_KG = {3: 44.0, 5: 47.0, 7: 50.5}
PRINT_ADDER = {0: 0.0, 1: 0.8, 2: 1.6}

lines = []
market = {}
for (lid, desc, kind, ply, (L, W, H), board, colours, qty, plant) in LINES:
    qty = int(round(qty * 1.25 / 500) * 500)
    w = area_m2(kind, L, W, H) * board_gsm(board) / 1000
    p = w * RATE_PER_KG[ply] * (1.08 if kind == "DIECUT" else 1.0) + PRINT_ADDER[colours]
    market[lid] = p
    dims = f"{L} x {W} x {H} mm" if H else f"{L} x {W} mm"
    lines.append({
        "id": lid, "description": desc, "type": {"RSC": "Regular slotted carton", "DIECUT": "Die-cut tray",
            "PARTITION": "Partition set", "PAD": "Flat pad", "SLEEVE": "Edge sleeve"}[kind],
        "ply": ply, "dimensions": dims, "dims_mm": [L, W, H], "board_gsm": board, "kraft": "Natural kraft, BF 18",
        "printing": ["Plain", "1 colour flexo", "2 colour flexo"][colours], "uom": "box" if kind in ("RSC",) else "piece",
        "annual_qty": qty, "plant": plant, "spec_weight_kg": round(w, 3),
    })

total = sum(market[l["id"]] * l["annual_qty"] for l in lines)

# FY26 contract prices (what the buyer paid last year), roughly 4.5% below today's market
history_prices = {lid: round(p * random.uniform(0.94, 0.97), 2) for lid, p in market.items()}
# Mahalaxmi was the incumbent on die-cut, partitions and 7-ply. They never supplied L27 (edge sleeves).
mahalaxmi_fy26 = {lid: round(market[lid] * random.uniform(0.93, 0.96), 2) for lid in ["L23", "L24", "L25", "L26", "L28", "L29", "L30"]}

VENDORS = [
    {"id": "V1", "name": "Shree Balaji Corrugators", "city": "Chakan, Pune", "contact": "Prakash Deshmukh", "email": "sales@shreebalaji-corr.example", "format": "Excel (own template)"},
    {"id": "V2", "name": "Deccan Packaging Industries", "city": "Hosur", "contact": "K. Ramesh", "email": "quotes@deccanpack.example", "format": "PDF on letterhead"},
    {"id": "V3", "name": "Pacific Fibre Packaging (India) Pvt Ltd", "city": "Sriperumbudur", "contact": "Anita Menon", "email": "anita.menon@pacificfibre.example", "format": "Word document"},
    {"id": "V4", "name": "Unnati Corrugated Boxes", "city": "Bhosari, Pune", "contact": "Sunil Jadhav", "email": "unnatiboxes@mail.example", "format": "Phone photo of rate card"},
    {"id": "V5", "name": "Mahalaxmi Packers", "city": "Chakan, Pune", "contact": "Rajesh Agarwal", "email": "rajesh@mahalaxmipackers.example", "format": "One-line email"},
]

QUESTIONNAIRE = [
    {"id": "Q1", "text": "Do you hold a valid ISO 9001 certificate? Attach a copy.", "type": "yes_no_doc", "mandatory": True, "pass_rule": "Yes, with a certificate valid on the award date"},
    {"id": "Q2", "text": "Do you have an in-house lab for BCT, ECT, bursting strength, GSM and moisture testing?", "type": "yes_no", "mandatory": True, "pass_rule": "Yes"},
    {"id": "Q3", "text": "Will every lot ship with a test report (BCT, bursting strength, moisture)?", "type": "yes_no", "mandatory": True, "pass_rule": "Yes"},
    {"id": "Q4", "text": "Monthly converting capacity (MT) and current utilisation?", "type": "text", "mandatory": False, "pass_rule": "Spare capacity of at least 20 MT/month"},
    {"id": "Q5", "text": "Standard lead time from PO to delivery (days)?", "type": "number", "mandatory": False, "pass_rule": "10 days or less"},
    {"id": "Q6", "text": "Is your kraft paper FSC-certified or from a documented recycled source?", "type": "text", "mandatory": False, "pass_rule": "Preferred, not mandatory"},
    {"id": "Q7", "text": "Do you replace rejected lots within 48 hours at your cost?", "type": "yes_no", "mandatory": True, "pass_rule": "Yes"},
    {"id": "Q8", "text": "Do you accept 60-day payment terms from GRN?", "type": "yes_no", "mandatory": False, "pass_rule": "Commercial, scored not gated"},
]

rfx = {
    "id": "KHA/PKG/2027/014",
    "title": "Corrugated packaging: CY2027 annual rate contract",
    "category": "Packaging > Corrugated boxes and inserts",
    "buyer": {"company": "Kaveri Home Appliances Ltd (fictional)", "name": "Priya Nair", "role": "Category Buyer, Packaging", "approver": "VP Procurement"},
    "issued": "2026-11-12", "due": "2026-11-21",
    "scope": "Annual rate contract for 30 corrugated packaging SKUs (3, 5 and 7-ply cartons, die-cut trays, partitions, pads, sleeves) for the Chakan (Pune) and Hosur plants, January to December 2027. Quantities are annual estimates, called off by monthly schedule.",
    "plants": {"Chakan": "Plot B-12, MIDC Chakan Phase II, Pune 410501", "Hosur": "SIPCOT Phase I, Hosur 635126"},
    "terms": {
        "price_basis": "INR per box/piece, excluding GST, delivered to plant (freight included)",
        "payment": "60 days from GRN",
        "validity": "Prices firm for 90 days; paper-index linked review every quarter",
        "quality": "Lots must pass BCT and bursting strength per spec; rejected lots replaced within 48 hours",
        "evaluation": "Landed cost (60%), quality questionnaire (25%), delivery capability (15%)",
    },
    "questionnaire": QUESTIONNAIRE,
    "vendors": VENDORS,
    "lines": lines,
}

history = {
    "note": "From the ERP: CY2026 rate contract prices (INR per box/piece, ex-GST, delivered) and vendor master documents on file.",
    "fy26_contract_price": history_prices,
    "vendor_fy26_prices": {"V5": mahalaxmi_fy26},
    "vendor_master": {
        "V1": {"iso_9001_valid_until": "2028-03-31", "fy26_questionnaire_on_file": False},
        "V2": {"iso_9001_valid_until": None, "fy26_questionnaire_on_file": False},
        "V3": {"iso_9001_valid_until": None, "fy26_questionnaire_on_file": False},
        "V4": {"iso_9001_valid_until": None, "fy26_questionnaire_on_file": False},
        "V5": {"iso_9001_valid_until": "2027-03-31", "fy26_questionnaire_on_file": True,
                "fy26_questionnaire": {"Q1": "Yes (ISO 9001, valid to 31-Mar-2027)", "Q2": "Yes, BCT and bursting tester; no ECT", "Q3": "Yes", "Q4": "450 MT/month, ~70% utilised", "Q5": "7 days", "Q6": "Recycled kraft, no FSC", "Q7": "Yes", "Q8": "Yes"}},
    },
}

# ---------------- ground truth per vendor ----------------
def noise():
    return random.uniform(-0.045, 0.045)

USDINR = 88.0
gt = {"USDINR_used_by_vendor_V3": USDINR, "vendors": {}}

v1 = {}
for l in lines:
    p = market[l["id"]] * (1.0 + noise())
    entry = {"price": round(p, 2), "unit": "per box", "currency": "INR", "gst": "extra"}
    if l["id"] in ("L03", "L07", "L14", "L18"):
        entry["price"] = round(p * 0.92, 2)
        layers = l["board_gsm"].split("/")
        entry["offered_board_gsm"] = "/".join(str(int(int(x) * 0.8 // 10 * 10)) for x in layers)
        entry["spec_deviation"] = True
    v1[l["id"]] = entry
gt["vendors"]["V1"] = v1

v2 = {}
for l in lines:
    p = market[l["id"]] * (0.975 + noise())
    if l["id"] in ("L05", "L06", "L10", "L25", "L26", "L27"):
        v2[l["id"]] = {"price": round(p * 100, 0), "unit": "per 100 nos", "currency": "INR", "per_unit_inr": round(p * 100, 0) / 100}
    else:
        v2[l["id"]] = {"price": round(p, 2), "unit": "per box" if l["uom"] == "box" else "per piece", "currency": "INR"}
gt["vendors"]["V2"] = v2

v3 = {}
for l in lines:
    if l["ply"] == 7:
        continue
    p = market[l["id"]] * (1.05 + noise())
    usd_per_1000 = round(p / USDINR * 1000 * 2) / 2
    v3[l["id"]] = {"price": usd_per_1000, "unit": "per 1000 pcs", "currency": "USD", "per_unit_inr_at_88": round(usd_per_1000 / 1000 * USDINR, 3)}
gt["vendors"]["V3"] = v3

v4 = {}
for l in lines:
    p = market[l["id"]] * (0.95 + noise())
    incl = round(p * 1.18 * 4) / 4
    v4[l["id"]] = {"price": incl, "unit": "per box", "currency": "INR", "gst": "included 18%", "ex_gst": round(incl / 1.18, 2)}
v4["L16"]["printed_price_struck_out"] = round(v4["L16"]["price"] * 1.045 * 4) / 4
v4["L16"]["handwritten"] = True
v4["L09"]["smudged"] = True
v4["L21"]["smudged"] = True
gt["vendors"]["V4"] = v4

v5 = {}
for l in lines:
    if l["ply"] == 3 and l["type"] == "Regular slotted carton":
        v5[l["id"]] = {"rate_per_kg": 38, "derived_per_box": round(38 * l["spec_weight_kg"], 2), "currency": "INR", "basis": "₹38/kg (3-ply)"}
    elif l["ply"] == 5:
        v5[l["id"]] = {"rate_per_kg": 42, "derived_per_box": round(42 * l["spec_weight_kg"], 2), "currency": "INR", "basis": "₹42/kg (5-ply)"}
    elif l["id"] in mahalaxmi_fy26:
        v5[l["id"]] = {"price": mahalaxmi_fy26[l["id"]], "currency": "INR", "basis": "same as last year (FY26 contract)"}
    else:
        v5[l["id"]] = {"price": None, "basis": "'same as last year' but no FY26 price on file: unresolved"}
gt["vendors"]["V5"] = v5

(ROOT / "app/data").mkdir(parents=True, exist_ok=True)
(ROOT / "app/data/rfx.json").write_text(json.dumps(rfx, indent=1, ensure_ascii=False))
(ROOT / "app/data/history.json").write_text(json.dumps(history, indent=1, ensure_ascii=False))
(ROOT / "build-data/ground_truth.json").write_text(json.dumps(gt, indent=1, ensure_ascii=False))

print(f"Market annual spend: ₹{total/1e7:.2f} Cr across {len(lines)} lines")
for l in lines:
    print(l["id"], l["ply"], l["spec_weight_kg"], round(market[l["id"]], 2), l["annual_qty"], f"{market[l['id']]*l['annual_qty']/1e5:.1f}L")
