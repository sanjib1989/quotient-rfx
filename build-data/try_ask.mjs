// usage: node try_ask.mjs "question"
import fs from "node:fs";
process.chdir(decodeURIComponent(new URL("../app/", import.meta.url).pathname));
const { default: handler } = await import("../app/api/ask.js");
const snap = JSON.parse(fs.readFileSync("data/snapshot.json"));
const extractions = Object.fromEntries(Object.entries(snap.vendors).map(([k, v]) => [k, v.extraction]));
const req = { method: "POST", body: { question: process.argv[2], history: [], state: { extractions, overrides: {}, assumptions: {} } } };
const res = { statusCode: 0, setHeader() {}, end(s) { this.body = s; } };
await handler(req, res);
const j = JSON.parse(res.body);
console.log(res.statusCode, j.error || "");
console.log(j.answer);
console.log("CAVEATS", j.caveats);
console.log("TRACE", JSON.stringify(j.trace));
for (const b of j.blocks || []) console.log("BLOCK", b.type, b.title, b.columns || b.labels, (b.data || b.datasets || []).slice(0, 4));
console.log("META", JSON.stringify(j.meta));
