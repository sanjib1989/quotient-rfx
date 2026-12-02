// usage: node try_copilot.mjs "message"
process.chdir(decodeURIComponent(new URL("../app/", import.meta.url).pathname));
const { default: handler } = await import("../app/api/copilot.js");
const req = { method: "POST", body: { messages: [{ role: "user", content: process.argv[2] }], draft: null } };
const res = { statusCode: 0, setHeader() {}, end(s) { this.body = s; } };
await handler(req, res);
const j = JSON.parse(res.body);
console.log(res.statusCode, j.error || "");
console.log(j.reply);
console.log(j.changes, j.readiness);
console.log((j.draft?.lines || []).slice(0, 5));
console.log(j.draft?.lines?.length, "lines;", j.draft?.questionnaire?.length, "questions");
console.log("META", JSON.stringify(j.meta));
