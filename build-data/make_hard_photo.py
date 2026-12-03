"""Stress test: a fictional vendor's quotation, partly handwritten, photographed badly.
Steep angle, a phone shadow across it, a lamp glare hotspot, a fold crease, blur,
noise and heavy JPEG compression. True values go to a separate answer file."""
import json, random
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "deliverables/stress-test"
OUT.mkdir(parents=True, exist_ok=True)
rfx = json.loads((ROOT / "app/data/rfx.json").read_text())
random.seed(99)

# Market price model, same as the dataset
def market(l):
    rate = {3: 44.0, 5: 47.0, 7: 50.5}[l["ply"]]
    p = l["spec_weight_kg"] * rate * (1.08 if "Die" in l["type"] else 1.0)
    return p + {"Plain": 0, "1 colour flexo": 0.8, "2 colour flexo": 1.6}[l["printing"]]

pick = [l for l in rfx["lines"] if l["id"] in ("L01", "L02", "L03", "L04", "L06", "L09", "L11", "L13", "L16", "L17", "L20", "L22", "L23", "L26", "L29")]
rows, truth = [], {}
for i, l in enumerate(pick, 1):
    p = round(market(l) * random.uniform(0.93, 1.02), 2)
    unit = "per 100" if l["id"] in ("L06", "L26") else "per pc"
    shown = round(p * 100) if unit == "per 100" else p
    hand = l["id"] in ("L09", "L17", "L23")        # handwritten in pen
    struck = l["id"] == "L13"                       # printed price struck, new one written
    rows.append({"sr": i, "id": l["id"], "desc": l["description"], "size": l["dimensions"].replace(" mm", "").replace(" ", ""), "ply": l["ply"],
                 "price": shown, "unit": unit, "hand": hand, "struck": struck, "old": round(shown * 1.06, 2) if struck else None})
    truth[l["id"]] = {"price": shown, "unit": unit, "currency": "INR", "gst": "extra 18%", "handwritten": hand, "struck_out_old": round(shown * 1.06, 2) if struck else None}
truth["_commercial"] = {"gst": "18% extra", "payment": "45 days", "freight": "Chakan free, Hosur Rs 3 per box", "validity": "31 Jan 2027", "discount": "2% if paid in 15 days"}
truth["_not_quoted"] = [l["id"] for l in rfx["lines"] if l["id"] not in truth]


def font(name, size):
    for p in [f"/System/Library/Fonts/Supplemental/{name}", f"/System/Library/Fonts/{name}"]:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            pass
    return ImageFont.load_default()


W, H = 2100, 2800
card = Image.new("RGB", (W, H), (244, 240, 228))
d = ImageDraw.Draw(card)
f_h = font("Georgia Bold.ttf", 66); f_s = font("Georgia.ttf", 34); f_r = font("Arial.ttf", 38); f_b = font("Arial Bold.ttf", 38)
f_hand = font("Bradley Hand Bold.ttf", 50); f_hand2 = font("Noteworthy.ttc", 44)
d.text((W / 2, 110), "VIGHNAHARTA CORRUGATORS", fill=(110, 20, 20), font=f_h, anchor="mm")
d.text((W / 2, 185), "Plot 33, Talawade MIDC, Pune 411062  ·  GSTIN 27XXXXX0000X1Z9 (sample)", fill=(60, 60, 60), font=f_s, anchor="mm")
d.line((120, 230, W - 120, 230), fill=(110, 20, 20), width=5)
d.text((120, 270), "QUOTATION  VC/Q/1203      Date: 01/12/2026", fill=(30, 30, 30), font=f_b)
d.text((120, 325), "To: Kaveri Home Appliances, Chakan  |  Ref: your enquiry for corrugated boxes", fill=(30, 30, 30), font=f_s)
cols = [120, 210, 1010, 1330, 1420, 1720, W - 120]
y = 400
d.rectangle((cols[0], y, cols[-1], y + 70), fill=(226, 220, 200))
for x, t in zip(cols, ["Sr", "Description", "Size (mm)", "Ply", "Rate (Rs)", "Unit"]):
    d.text((x + 14, y + 16), t, fill=(0, 0, 0), font=f_b)
y += 70
rowh = 92
for r in rows:
    d.line((cols[0], y + rowh, cols[-1], y + rowh), fill=(150, 150, 150), width=2)
    d.text((cols[0] + 14, y + 24), str(r["sr"]), fill=(20, 20, 20), font=f_r)
    d.text((cols[1] + 14, y + 24), r["desc"][:34], fill=(20, 20, 20), font=f_r)
    d.text((cols[2] + 14, y + 24), r["size"], fill=(20, 20, 20), font=f_r)
    d.text((cols[3] + 14, y + 24), str(r["ply"]), fill=(20, 20, 20), font=f_r)
    price_txt = f"{r['price']:,.0f}" if r["unit"] == "per 100" else f"{r['price']:.2f}"
    if r["hand"]:
        d.text((cols[4] + 20, y + 12), price_txt, fill=(20, 40, 150), font=f_hand)
    elif r["struck"]:
        d.text((cols[4] + 20, y + 24), f"{r['old']:.2f}", fill=(20, 20, 20), font=f_r)
        d.line((cols[4] + 14, y + 48, cols[4] + 190, y + 42), fill=(20, 40, 150), width=6)
        d.text((cols[4] + 200, y + 6), f"{r['price']:.2f}", fill=(20, 40, 150), font=f_hand2)
    else:
        d.text((cols[4] + 20, y + 24), price_txt, fill=(20, 20, 20), font=f_r)
    d.text((cols[5] + 14, y + 24), "per 100 nos" if r["unit"] == "per 100" else "per pc", fill=(20, 20, 20), font=f_r)
    y += rowh
for x in cols:
    d.line((x, 400, x, y), fill=(90, 90, 90), width=2)
y += 40
for t in ["Terms: GST 18% extra.  Payment 45 days.  Delivery free to Chakan; Hosur Rs 3/- per box.",
          "Rates valid till 31 Jan 2027.  Other items in your list: will quote separately."]:
    d.text((120, y), t, fill=(30, 30, 30), font=f_s); y += 52
d.text((1250, y + 30), "2% disc. if paid in 15 days", fill=(20, 40, 150), font=f_hand2)
d.text((120, y + 120), "for Vighnaharta Corrugators", fill=(30, 30, 30), font=f_s)
d.text((140, y + 170), "R. Kulkarni", fill=(20, 40, 150), font=f_hand)

# fold crease and a coffee ring
arr = np.array(card).astype(np.float32)
cx = int(W * 0.56)
for dx in range(-14, 15):
    arr[:, cx + dx] *= 0.84 + 0.16 * (abs(dx) / 14)
card = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
ring = Image.new("L", card.size, 0); rd = ImageDraw.Draw(ring)
rd.ellipse((1460, 1180, 1780, 1500), outline=140, width=22)
ring = ring.filter(ImageFilter.GaussianBlur(6))
card = Image.composite(Image.new("RGB", card.size, (150, 105, 55)), card, ring.point(lambda v: int(v * 0.55)))

# place on a dark desk at a steep angle
desk = Image.new("RGB", (2700, 3300), (58, 46, 38))
noise = np.random.default_rng(5).normal(0, 12, (3300, 2700, 1)).astype(np.int16)
desk = Image.fromarray(np.clip(np.array(desk).astype(np.int16) + noise, 0, 255).astype(np.uint8))


def coeffs(src, dst):
    m = []
    for (x, y), (u, v) in zip(dst, src):
        m += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
    return np.linalg.solve(np.array(m, float), np.array([c for p in src for c in p], float)).tolist()


src = [(0, 0), (W, 0), (W, H), (0, H)]
dst = [(560, 420), (2250, 160), (2530, 3080), (240, 2760)]   # strong keystone + tilt
cf = coeffs(src, dst)
warped = card.transform(desk.size, Image.PERSPECTIVE, cf, Image.BICUBIC)
mask = Image.new("L", (W, H), 255).transform(desk.size, Image.PERSPECTIVE, cf, Image.BICUBIC)
desk.paste(warped, (0, 0), mask)

# lighting: dim warm room, phone shadow diagonal across the lower half, lamp glare top-right
a = np.array(desk).astype(np.float32)
yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
light = 0.55 + 0.45 * (xx / a.shape[1]) * (1 - 0.35 * yy / a.shape[0])
a *= light[..., None]
shadow = Image.new("L", desk.size, 0); sd = ImageDraw.Draw(shadow)
sd.polygon([(0, 1850), (1750, 1350), (2300, 3300), (0, 3300)], fill=140)
shadow = np.array(shadow.filter(ImageFilter.GaussianBlur(90))).astype(np.float32) / 255
a *= (1 - 0.75 * shadow)[..., None]
glare = np.exp(-(((xx - 1780) / 300) ** 2 + ((yy - 1050) / 300) ** 2))
a = a + glare[..., None] * np.array([235, 232, 220]) * 1.05
a[..., 2] *= 0.88  # warm cast
img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
img = img.rotate(3.5, resample=Image.BICUBIC, fillcolor=(40, 32, 26))
img = img.filter(ImageFilter.GaussianBlur(3.0))
k = np.zeros((5, 5)); k[2, :] = 1 / 5          # slight horizontal hand-shake
img = img.filter(ImageFilter.Kernel((5, 5), k.flatten().tolist(), scale=1))
img = img.resize((980, 1198), Image.LANCZOS)
arr = np.array(img).astype(np.int16) + np.random.default_rng(8).normal(0, 10, (1198, 980, 3)).astype(np.int16)
img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
img.save(OUT / "V6_Vighnaharta_quote_photo.jpg", quality=30)
(ROOT / "build-data/stress_truth.json").write_text(json.dumps(truth, indent=1))
print("rows", len(rows), "->", OUT / "V6_Vighnaharta_quote_photo.jpg")
for r in rows: print(r["id"], r["price"], r["unit"], "HAND" if r["hand"] else "", "STRUCK" if r["struck"] else "")
