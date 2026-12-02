// usage: node ../build-data/try_extract.mjs V5 V5_Mahalaxmi_email.eml [more files]
process.chdir(decodeURIComponent(new URL("../app/", import.meta.url).pathname));
const { default: handler } = await import("../app/api/extract.js");
const [vendor_id, ...files] = process.argv.slice(2);
const req = { method: "POST", body: { vendor_id, files } };
const res = { statusCode: 0, setHeader() {}, end(s) { this.body = s; } };
await handler(req, res);
const fs = await import("node:fs");
fs.writeFileSync(new URL(`./runs/${vendor_id}.json`, import.meta.url), res.body);
const j = JSON.parse(res.body);
console.log(res.statusCode, j.error || "", JSON.stringify(j.meta || {}));
