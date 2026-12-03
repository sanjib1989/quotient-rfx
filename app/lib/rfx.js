// Turns a co-pilot draft into the same RFx shape the demo RFx uses, so every later step
// (extraction, levelling, analyst, award) works on it. Shared by the browser and the server.

export const EMPTY_HISTORY = { note: "New RFx: no prior contract prices on file.", fy26_contract_price: {}, vendor_fy26_prices: {}, vendor_master: {} };

const FLUTE_TAKEUP = 1.45;

// Board weight per piece from size and GSM, same formula as the demo dataset. Needed to convert per-kg quotes.
export function specWeightKg({ type = "", dims_mm = [], board_gsm = "" }) {
  const layers = String(board_gsm).split("/").map(Number).filter((x) => x > 0);
  if (!layers.length || dims_mm.length < 2) return null;
  const gsm = layers.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0) + FLUTE_TAKEUP * layers.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0);
  const [L, W, H = 0] = dims_mm;
  const t = type.toLowerCase();
  let area;
  if (/die/.test(t)) area = (L + 2 * H + 20) * (W + 2 * H + 20);
  else if (/partition/.test(t)) area = (2 * L * H + 2 * W * H) * 1.08;
  else if (/pad|sleeve|sheet/.test(t) || !H) area = L * W;
  else area = (2 * L + 2 * W + 35) * (W + H);
  return Math.round((area / 1e6) * gsm) / 1000;
}

const s = (x, n = 300) => String(x ?? "").slice(0, n);
const parseDims = (d) => (String(d || "").match(/\d+(?:\.\d+)?/g) || []).slice(0, 3).map(Number);

// Accepts either a full RFx (id/lines/questionnaire/vendors) or a co-pilot draft (header/lines/...).
// Returns a clean RFx or null. Caps sizes so a request can't balloon the prompt.
export function normaliseRfx(x) {
  if (!x || typeof x !== "object" || !Array.isArray(x.lines) || !x.lines.length) return null;
  const draft = !!x.header;
  const lines = x.lines.slice(0, 80).map((l, i) => {
    const dims = Array.isArray(l.dims_mm) && l.dims_mm.length ? l.dims_mm.map(Number) : parseDims(l.dimensions);
    const line = {
      id: /^L\d{2,3}$/.test(l.id) ? l.id : `L${String(i + 1).padStart(2, "0")}`,
      description: s(l.description, 120) || `Line ${i + 1}`, type: s(l.type, 60) || "Regular slotted carton",
      ply: Number(l.ply) || null, dimensions: s(l.dimensions, 40) || dims.join(" x ") + " mm", dims_mm: dims,
      board_gsm: s(l.board_gsm, 60), kraft: s(l.kraft, 60), printing: s(l.printing, 60) || "Plain",
      uom: l.uom === "piece" ? "piece" : "box", annual_qty: Math.max(0, Math.round(Number(l.annual_qty) || 0)), plant: s(l.plant, 40) || "Plant",
    };
    line.spec_weight_kg = Number(l.spec_weight_kg) || specWeightKg(line);
    return line;
  });
  const questionnaire = (x.questionnaire || []).slice(0, 20).map((q, i) => ({
    id: /^Q\d+$/.test(q.id) ? q.id : `Q${i + 1}`, text: s(q.text, 300), type: s(q.type || q.answer_type, 20), mandatory: !!q.mandatory, pass_rule: s(q.pass_rule, 200),
  }));
  const vendors = (x.vendors || []).slice(0, 12).map((v, i) => ({
    id: /^V\d+$/.test(v.id) ? v.id : `V${i + 1}`, name: s(v.name, 80) || `Vendor ${i + 1}`, city: s(v.city, 60), contact: s(v.contact, 60), email: s(v.email, 80), format: s(v.format, 40),
  }));
  const h = draft ? x.header : x;
  return {
    id: s(draft ? x.id || "DRAFT" : x.id, 40) || "DRAFT", title: s(h.title, 160) || "Untitled RFx", category: s(h.category, 120),
    buyer: x.buyer && typeof x.buyer === "object" ? { company: s(x.buyer.company, 80), name: s(x.buyer.name, 60), role: s(x.buyer.role, 60) } : { company: "", name: "Buyer", role: "" },
    issued: s(draft ? h.issue_date : x.issued, 20), due: s(draft ? h.due_date : x.due, 40), scope: s(h.scope, 1200),
    terms: Object.fromEntries(Object.entries(x.terms || {}).slice(0, 12).map(([k, v]) => [s(k, 40), s(v, 300)])),
    questionnaire, vendors, lines, draft,
  };
}
