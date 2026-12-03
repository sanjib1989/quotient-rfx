// Runs the app's real extraction on the stress-test photo and scores it against the hidden answers.
// usage: node stress_test.mjs   (needs ANTHROPIC_API_KEY)
import fs from "node:fs";
const dir = decodeURIComponent(new URL("./", import.meta.url).pathname);
process.chdir(dir + "../app");
const { default: extract } = await import(dir + "../app/api/extract.js");
const photo = dir + "../deliverables/stress-test/V6_Vighnaharta_quote_photo.jpg";
const req = { method: "POST", body: { vendor_id: "V6", vendor_name: "Vighnaharta Corrugators", uploads: [{ name: "V6_Vighnaharta_quote_photo.jpg", data_b64: fs.readFileSync(photo).toString("base64") }] } };
const res = { statusCode: 0, setHeader() {}, end(s) { this.body = s; } };
await extract(req, res);
const j = JSON.parse(res.body);
fs.writeFileSync(dir + "runs/V6_stress.json", res.body);
if (j.error) { console.log("ERROR", j.error); process.exit(1); }
const truth = JSON.parse(fs.readFileSync(dir + "stress_truth.json"));
const ext = j.extraction;
const rows = [];
let exact = 0, flaggedWrongOrMissing = 0, silentWrong = 0, total = 0;
for (const [id, t] of Object.entries(truth)) {
  if (id.startsWith("_")) continue;
  total++;
  const e = ext.lines.find((l) => l.rfx_line_id === id);
  const unitOk = e && ((t.unit === "per 100") === (e.price_unit === "per_100"));
  const ok = e && e.price != null && Math.abs(e.price - t.price) < 0.006 && unitOk;
  const doubt = !e || e.basis === "unreadable" || e.value_confidence !== "high" || e.mapping_confidence !== "high";
  if (ok) exact++; else if (doubt) flaggedWrongOrMissing++; else silentWrong++;
  rows.push(`${id}  truth ${t.price} ${t.unit}${t.handwritten ? " (handwritten)" : ""}${t.struck_out_old ? ` (struck ${t.struck_out_old})` : ""}  |  read ${e ? `${e.price ?? "—"} ${e.price_unit} [${e.basis}, ${e.value_confidence}]` : "not found"}  ${ok ? "OK" : doubt ? "WRONG/MISSING but FLAGGED" : "WRONG and NOT flagged"}${e?.note ? "  · " + e.note : ""}`);
}
const nq = truth._not_quoted.filter((id) => ext.not_quoted.some((n) => n.rfx_line_id === id) || !ext.lines.some((l) => l.rfx_line_id === id)).length;
console.log(rows.join("\n"));
console.log(`\nPrices read exactly: ${exact}/${total} · wrong or missing but flagged: ${flaggedWrongOrMissing} · wrong and NOT flagged: ${silentWrong}`);
console.log(`Lines correctly treated as not quoted: ${nq}/${truth._not_quoted.length}`);
console.log("Commercial:", JSON.stringify({ payment: ext.commercial.payment_days, validity: ext.commercial.validity_text, freight: ext.commercial.freight.map((f) => `${f.plant}:${f.basis}:${f.value ?? ""}`), discounts: ext.commercial.discounts.map((d) => `${d.percent}% ${d.condition}`), gst: [...new Set(ext.lines.map((l) => l.gst_treatment))] }));
console.log("Summary:", ext.summary);
console.log("Issues:", ext.issues.map((i) => i.text).join(" | "));
console.log("Meta:", JSON.stringify({ ms: j.meta.ms, cost: j.meta.cost_usd }));
