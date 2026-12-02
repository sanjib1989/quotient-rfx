// Scores extracted values against the hidden ground truth (raw values as the vendor wrote them).
import fs from "node:fs";
const dir = decodeURIComponent(new URL("./", import.meta.url).pathname);
const runDir = dir + (process.argv[2] || "runs") + "/";
const gt = JSON.parse(fs.readFileSync(dir + "ground_truth.json")).vendors;
let tot = 0, ok = 0, cost = 0;
const misses = [];
for (const v of ["V1", "V2", "V3", "V4", "V5"]) {
  const f = runDir + `${v}.json`;
  if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f));
  cost += j.meta?.cost_usd || 0;
  const ext = j.extraction;
  let vt = 0, vo = 0;
  for (const [lid, g] of Object.entries(gt[v])) {
    const e = ext.lines.find((l) => l.rfx_line_id === lid);
    let expect, got;
    if (g.rate_per_kg != null) { expect = g.rate_per_kg; got = e?.rate_per_kg ?? e?.price; }
    else if (String(g.basis || "").startsWith("same")) { expect = "prev"; got = e?.basis === "reference_to_previous_rates" ? "prev" : e?.rate_per_kg ? `perkg ${e.rate_per_kg}` : e?.price; }
    else if (g.price == null) { expect = "unresolved"; got = e?.basis === "reference_to_previous_rates" ? "unresolved" : e?.rate_per_kg ? `perkg ${e.rate_per_kg}` : e?.price; }
    else { expect = g.price; got = e?.price; }
    vt++;
    const hit = expect === got || (typeof expect === "number" && typeof got === "number" && Math.abs(expect - got) < 0.006);
    if (hit) vo++;
    else misses.push(`${v} ${lid}: expected ${expect} got ${got} [${e?.basis}, conf ${e?.value_confidence}] ${g.smudged ? "(smudged)" : ""}${g.handwritten ? "(handwritten)" : ""}`);
  }
  const units = [...new Set(ext.lines.map((l) => `${l.price_unit}/${l.currency}/${l.gst_treatment}`))];
  console.log(v, `${vo}/${vt} values`, "units:", units.join(", "),
    "| not quoted:", ext.not_quoted.map((n) => n.rfx_line_id).join(","),
    "| disc:", JSON.stringify(ext.commercial.discounts.map((d) => [d.percent, d.conditional])),
    "| freight:", ext.commercial.freight.map((x) => `${x.plant}:${x.basis}:${x.value ?? ""}`).join(" "),
    "| evidence not found:", ext.lines.filter((l) => l.evidence_check !== "found").map((l) => `${l.rfx_line_id}:${l.evidence_check}`).join(" "),
    "| Q:", ext.questionnaire.map((q) => `${q.qid}:${q.status}`).join(" "),
    "| docs:", ext.documents.map((d) => `${d.doc_type}:${d.valid_until}`).join(" "));
  tot += vt; ok += vo;
}
console.log(`TOTAL ${ok}/${tot}  cost $${cost.toFixed(3)}`);
misses.forEach((m) => console.log("  miss", m));
