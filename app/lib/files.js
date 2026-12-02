// Turns whatever a vendor sent into (a) content blocks Claude can read and
// (b) a plain-text copy used to check that quoted evidence really is in the source.
import { readFile } from "node:fs/promises";
import { join, extname, basename } from "node:path";
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

export const VENDOR_DIR = join(process.cwd(), "vendor-files");

const MIME = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xls": "application/vnd.ms-excel",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".eml": "message/rfc822", ".txt": "text/plain", ".csv": "text/csv" };

export async function loadDemoFile(name) {
  const safe = basename(name);
  const buf = await readFile(join(VENDOR_DIR, safe));
  return { name: safe, buf };
}

function xlsxToText(buf) {
  const wb = XLSX.read(buf, { type: "buffer" });
  const parts = [];
  for (const sn of wb.SheetNames) {
    const ws = wb.Sheets[sn];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: "", raw: false });
    parts.push(`=== Sheet: ${sn} ===`);
    const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
    let r = range.s.r;
    for (const row of XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: true, defval: "", raw: false })) {
      r++;
      if (row.some((c) => String(c).trim() !== "")) parts.push(`[${sn} row ${r}] ` + row.map((c) => String(c).trim()).join(" | "));
    }
    void rows;
  }
  return parts.join("\n");
}

function htmlToText(html) {
  return html
    .replace(/<\/(td|th)>/g, " | ")
    .replace(/<\/tr>/g, "\n")
    .replace(/<\/(p|h\d|li)>/g, "\n")
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Returns { blocks, text, kind } for one file.
export async function toClaude({ name, buf }) {
  const ext = extname(name).toLowerCase();
  const header = { type: "text", text: `--- FILE: ${name} ---` };
  if (ext === ".pdf") {
    let text = "";
    try {
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const res = await extractText(pdf, { mergePages: false });
      text = res.text.map((t, i) => `[page ${i + 1}]\n${t}`).join("\n");
    } catch { text = ""; }
    return { kind: "pdf", text, blocks: [header, { type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") }, title: name }] };
  }
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) {
    return { kind: "image", text: null, blocks: [header, { type: "image", source: { type: "base64", media_type: MIME[ext], data: buf.toString("base64") } }] };
  }
  if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
    const text = ext === ".csv" ? buf.toString("utf8") : xlsxToText(buf);
    return { kind: "spreadsheet", text, blocks: [header, { type: "text", text: `Spreadsheet contents (one line per non-empty row, cells separated by |):\n${text}` }] };
  }
  if (ext === ".docx") {
    const { value } = await mammoth.convertToHtml({ buffer: buf });
    const text = htmlToText(value);
    return { kind: "word", text, blocks: [header, { type: "text", text: `Word document contents (tables flattened, cells separated by |):\n${text}` }] };
  }
  const text = buf.toString("utf8");
  return { kind: ext === ".eml" ? "email" : "text", text, blocks: [header, { type: "text", text }] };
}

const norm = (s) => String(s || "").toLowerCase().replace(/[₹,]/g, "").replace(/\s+/g, " ").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim();

// Checks the model's quoted evidence against the source text. Images cannot be checked.
export function checkEvidence(quote, priceText, fileTexts, fileName) {
  if (!quote) return "missing";
  const candidates = fileName && fileTexts[fileName] !== undefined ? [fileTexts[fileName]] : Object.values(fileTexts);
  const checkable = candidates.filter((t) => t != null);
  if (!checkable.length) return "not_checkable";
  const q = norm(quote);
  const pieces = q.split(/\s*(?:\.\.\.|…)\s*/).filter((p) => p.length >= 3);
  const found = checkable.some((t) => { const n = norm(t); return pieces.length && pieces.every((p) => n.includes(p)); });
  if (!found) return "not_found";
  if (priceText) {
    const digits = norm(priceText).replace(/[^0-9.]/g, "");
    if (digits && !checkable.some((t) => norm(t).replace(/\s/g, "").includes(digits))) return "not_found";
  }
  return "found";
}
