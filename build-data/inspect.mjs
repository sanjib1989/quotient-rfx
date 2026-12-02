// Prints the levelled comparison built from the recorded snapshot (no API calls).
import fs from "node:fs";
process.chdir(decodeURIComponent(new URL("../app/", import.meta.url).pathname));
const m = await import("../app/lib/normalize.js");
const rfx = JSON.parse(fs.readFileSync("data/rfx.json"));
const h = JSON.parse(fs.readFileSync("data/history.json"));
const s = JSON.parse(fs.readFileSync("data/snapshot.json"));
const ex = Object.fromEntries(Object.entries(s.vendors).map(([k, v]) => [k, v.extraction]));
const c = m.buildComparison({ rfx, history: h, extractions: ex });
for (const v of c.vendors) { const x = c.vendorSummary[v]; console.log(v, x.coverage, "open", x.open_items, (x.annual_landed_quoted_lines / 1e7).toFixed(2) + "Cr", x.quality.verdict, "|", x.quality.reasons.join("; ")); }
const st = {}; for (const k in c.cells) st[c.cells[k].status] = (st[c.cells[k].status] || 0) + 1; console.log(st);
for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ["V1:L01", "V2:L05", "V3:L11", "V4:L09", "V5:L11", "V5:L28", "V4:L16", "V5:L01"]) {
  const x = c.cells[id]; console.log(id, x.landed_inr, x.status, "\n   ", x.steps.join(" -> "), "\n    flags:", x.flags.join(" | "));
}
for (const q of ["any", "cleared_only"]) { const r = m.runScenario(c, rfx, h, { quality_gate: q }); console.log(q, r.total_annual_cr, r.change_vs_fy26_pct, r.by_vendor.map((b) => b.vendor_id + ":" + b.lines).join(" "), "unverified", r.unverified_cells_used); }
