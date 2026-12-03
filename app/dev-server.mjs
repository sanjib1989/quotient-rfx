// Local dev server: static files plus the three API functions on one port. Not deployed.
// Usage: node dev-server.mjs   (needs ANTHROPIC_API_KEY in the environment for the AI routes)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
process.chdir(root);
const routes = {
  "/api/extract": (await import("./api/extract.js")).default,
  "/api/ask": (await import("./api/ask.js")).default,
  "/api/copilot": (await import("./api/copilot.js")).default,
  "/api/clarify": (await import("./api/clarify.js")).default,
  "/api/negotiate": (await import("./api/negotiate.js")).default,
  "/api/terms": (await import("./api/terms.js")).default,
};
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".pdf": "application/pdf", ".svg": "image/svg+xml",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".eml": "text/plain; charset=utf-8" };
const PORT = Number(process.env.PORT || 4410);

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (routes[url.pathname]) return routes[url.pathname](req, res);
  if (url.pathname === "/__save-terms" && req.method === "POST") {
    const chunks = []; for await (const c of req) chunks.push(c);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(root, "data/terms_snapshot.json"), Buffer.concat(chunks));
    return res.end("saved");
  }
  if (url.pathname === "/__save-clarify" && req.method === "POST") {
    // dev only: saves recorded clarification reads so the demo can replay them without the API
    const chunks = []; for await (const c of req) chunks.push(c);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(root, "data/clarify_snapshot.json"), Buffer.concat(chunks));
    return res.end("saved");
  }
  let file = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  file = normalize(file);
  if (file.startsWith("..") || file.startsWith("api") || file.startsWith("node_modules")) { res.statusCode = 404; return res.end(); }
  try {
    const data = await readFile(join(root, file));
    res.setHeader("Content-Type", TYPES[extname(file)] || "application/octet-stream");
    res.end(data);
  } catch { res.statusCode = 404; res.end("Not found"); }
}).listen(PORT, () => console.log(`Quotient dev server on http://localhost:${PORT}`));
