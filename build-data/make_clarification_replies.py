"""Vendor replies to the buyer's clarification emails (fictional demo data).
Each one answers some open items, resolves others in an unexpected way, and leaves a little open,
like real replies do."""
from pathlib import Path
import importlib.util

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app/vendor-files/clarify"
OUT.mkdir(parents=True, exist_ok=True)

replies = {
"V1_ShreeBalaji_clarification.eml": """From: Prakash Deshmukh <sales@shreebalaji-corr.example>
To: Priya Nair <priya.nair@kaveri-appliances.example>
Subject: Re: RFQ KHA/PKG/2027/014: clarifications needed before award
Date: Thu, 3 Dec 2026 11:20:41 +0530

Dear Ms. Nair,

Noted your point on board spec. Revised rates at your RFx specification (per pc, GST extra, other terms same):

Item 3  Electric kettle carton 230x200x250, 150/120/150  - Rs 9.65
Item 7  Toaster carton 300x200x210, 150/120/150          - Rs 10.40
Item 14 Iron shipper 610x330x340, 180/120/150/120/180    - Rs 51.50
Item 18 Table fan carton 430x260x450, 180/120/150/120/180 - Rs 42.20

Hosur freight: for item 24 (kettle base tray) we will ship 40 trays per bundle, so freight works out to Rs 0.25 per tray, not Rs 2.50. For cartons Rs 2.50 per pc stays.

Payment: 60 days is possible with a 1% increase on all rates. At 45 days, rates as quoted.

Regards,
Prakash Deshmukh
Shree Balaji Corrugators
""",
"V4_Unnati_clarification.eml": """From: Sunil Jadhav <unnatiboxes@mail.example>
To: Priya Nair <priya.nair@kaveri-appliances.example>
Subject: Re: RFQ KHA/PKG/2027/014: clarifications needed before award
Date: Thu, 3 Dec 2026 15:02:10 +0530

Madam,

Sorry for the tea stain on the rate list.
Item no 9 induction cooktop box rate is Rs 16.50 (incl GST).
Item no 21 water heater box rate is Rs 84.75 (incl GST).
Item 16 ceiling fan box, corrected rate Rs 30.50 is final.

Transport: free delivery to Chakan for 500 boxes or more per drop. Hosur Rs 1.50 per box.

Your questions:
- ISO 9001:2015 - yes, valid till Jan 2028, will send copy.
- Lab - we have BCT and bursting tester. GSM we check. ECT not available.
- Test report with every lot - yes.
- Capacity 220 MT per month, about 70% used.
- Lead time 6 days.
- Kraft from Maharashtra recycled mills, no FSC.
- Rejected lot replaced in 48 hours, our cost.
- Payment 60 days not possible, 30 days only.

Thanks
Sunil Jadhav, Unnati Corrugated Boxes
""",
"V5_Mahalaxmi_clarification.eml": """From: Rajesh Agarwal <rajesh@mahalaxmipackers.example>
To: Priya Nair <priya.nair@kaveri-appliances.example>
Subject: Re: RFQ KHA/PKG/2027/014: clarifications needed before award
Date: Thu, 3 Dec 2026 19:41:55 +0530

Priya ji,

Trays, partitions and pads (items 23 to 26) at last year rates only, not per kg.
Edge sleeve item 27 is new for us, Rs 2.20 each.
38 and 42 per kg is on your spec weight, billing on actual weight with +/- 3% tolerance.
Freight Rs 0.90 per box to Chakan, Rs 2.40 per box to Hosur.
Payment 60 days ok. ISO renewed, valid to Mar 2028.
Quality answers same as last year, no change.

Rajesh
Sent from my iPhone
""",
"V2_Deccan_clarification.eml": """From: K. Ramesh <quotes@deccanpack.example>
To: Priya Nair <priya.nair@kaveri-appliances.example>
Subject: Re: RFQ KHA/PKG/2027/014: clarifications needed before award
Date: Thu, 3 Dec 2026 12:05:30 +0530

Dear Madam,

1. Our ISO 9001 certificate was renewed on 28 August 2026. Copy of the renewed certificate is attached.
2. Freight to your Chakan plant: Rs 1.80 per piece for all items.
3. Rejections: we can replace rejected lots within 48 hours at our cost from January 2027.
4. The 3% trade discount stands if annual offtake exceeds Rs 75 lakhs.

Regards,
K. Ramesh, Deccan Packaging Industries
""",
}
for name, text in replies.items():
    (OUT / name).write_text(text)

# Deccan's renewed certificate, rendered with the same helper as the original files
spec = importlib.util.spec_from_file_location("mvf", ROOT / "build-data/make_vendor_files.py")
src = (ROOT / "build-data/make_vendor_files.py").read_text()
helpers = src.split("# ---------------------------------------------------------------- V1 Excel")[0]
cert_src = src[src.index("def cert_pdf"):src.index("# ---------------------------------------------------------------- V2 PDF")]
ns = {"__file__": str(ROOT / "build-data/make_vendor_files.py")}
exec(helpers + cert_src, ns)
ns["cert_pdf"](OUT / "V2_Deccan_ISO9001_Renewed.pdf",
    ["This is to certify that the Quality Management System of", "<b>DECCAN PACKAGING INDUSTRIES</b>", "No. 41, SIPCOT Phase II, Hosur",
     "has been assessed and found to conform to", "<b>ISO 9001:2015</b>", "Scope: Manufacture of corrugated boxes and packaging components",
     "Certificate No. QMS/26-1187-R1 &nbsp; Issued: 28 August 2026", "<b>Valid until: 27 August 2029</b>", "Issued by: Example Certification Services Pvt Ltd (fictional)"],
    "CERTIFICATE OF REGISTRATION")
print(sorted(p.name for p in OUT.iterdir()))
