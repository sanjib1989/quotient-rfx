// POST { messages: [{ role, content }], draft }
// The RFx co-pilot: the buyer talks, Claude edits the draft RFx through tools, code applies the edits
// and runs a deterministic readiness check. Returns the reply, the new draft and a change log.
import { client, MODEL, readBody, send, noKey, costUsd, addUsage, apiError } from "../lib/claude.js";

const LINE_PROPS = {
  id: { type: "string", description: "Existing id to update (e.g. L04). Omit to add a new line." },
  description: { type: "string" }, type: { type: "string", description: "e.g. Regular slotted carton, Die-cut tray, Partition set, Flat pad" },
  ply: { type: "integer", enum: [3, 5, 7] }, dimensions: { type: "string", description: "L x W x H mm (inner)" },
  board_gsm: { type: "string", description: "GSM by layer, e.g. 150/120/150" }, printing: { type: "string" },
  uom: { type: "string", enum: ["box", "piece"] }, annual_qty: { type: "integer" }, plant: { type: "string" }, notes: { type: "string" },
};

const TOOLS = [
  { name: "set_header", description: "Set or change RFx header fields. Only pass the fields that change.",
    input_schema: { type: "object", additionalProperties: false, properties: {
      title: { type: "string" }, category: { type: "string" }, scope: { type: "string" }, plants: { type: "array", items: { type: "string" } },
      issue_date: { type: "string" }, due_date: { type: "string" }, contract_period: { type: "string" }, currency: { type: "string" } } } },
  { name: "upsert_lines", description: "Add new line items or update existing ones (match by id). Send many lines in one call.",
    input_schema: { type: "object", additionalProperties: false, required: ["lines"], properties: { lines: { type: "array", items: { type: "object", additionalProperties: false, properties: LINE_PROPS } } } } },
  { name: "remove_lines", description: "Remove line items by id.",
    input_schema: { type: "object", additionalProperties: false, required: ["ids"], properties: { ids: { type: "array", items: { type: "string" } } } } },
  { name: "set_questionnaire", description: "Replace the supplier questionnaire. Each question has a pass rule the evaluation will use.",
    input_schema: { type: "object", additionalProperties: false, required: ["questions"], properties: { questions: { type: "array", items: { type: "object", additionalProperties: false,
      required: ["text", "mandatory", "pass_rule"], properties: { text: { type: "string" }, mandatory: { type: "boolean" }, pass_rule: { type: "string" }, answer_type: { type: "string", enum: ["yes_no", "yes_no_doc", "number", "text"] } } } } } } },
  { name: "set_terms", description: "Set commercial and quality terms. Only pass the fields that change.",
    input_schema: { type: "object", additionalProperties: false, properties: {
      price_basis: { type: "string" }, payment: { type: "string" }, validity: { type: "string" }, delivery: { type: "string" }, quality: { type: "string" },
      evaluation: { type: "string", description: "How responses will be evaluated, with weights" }, response_format: { type: "string", description: "What we ask vendors to send" } } } },
  { name: "set_vendors", description: "Set the vendors to invite.",
    input_schema: { type: "object", additionalProperties: false, required: ["vendors"], properties: { vendors: { type: "array", items: { type: "object", additionalProperties: false,
      required: ["name"], properties: { name: { type: "string" }, email: { type: "string" }, city: { type: "string" } } } } } } },
];

const SYSTEM = `You are the RFx co-pilot inside Quotient. A category buyer at a manufacturer is drafting an RFx (request for quotation) by talking to you. You edit the draft with tools; the draft is shown next to the chat and the buyer sees every change.

How to work:
- Turn what the buyer says into concrete edits right away. Fill sensible defaults for a buyer in India (INR, GST extra, delivered to plant, 60-day payment) and say which defaults you assumed.
- Line items must be specific enough for a vendor to quote without calling back: type, ply, inner dimensions, board GSM by layer, printing, unit, annual quantity, delivery plant. If the buyer gives a range or a vague list, propose concrete lines and tell them to correct anything wrong.
- Propose a supplier questionnaire with clear pass rules when none exists (certifications, testing, capacity, lead time, rejection handling). Mark only the deal-breakers mandatory.
- Ask at most 2 short questions per turn, and only for things that change the RFx materially (volumes, plants, spec you cannot infer). Never block on a question: draft first, ask second.
- Replies are short: 2 to 5 sentences, plain English, no em dashes. Say what you changed and what still needs the buyer.
- Price hold: for any rate contract, ask for prices delivered, per piece, in INR, firm for the first 3 months, then adjusted each quarter by a two-way kraft paper index formula on the paper share only, with no other revisions. Put this in terms.validity and say why in one line (a quote is only today's price; this makes bids comparable over the year).
- Indian usage: "60 lakh a year" with no unit usually means INR 60 lakh of annual spend; derive quantities from typical unit prices and say so.
- The readiness check result is returned after your edits; mention any blocking gap it reports.`;

function emptyDraft() {
  return { header: { title: "", category: "", scope: "", plants: [], issue_date: "", due_date: "", contract_period: "", currency: "INR" }, lines: [], questionnaire: [], terms: {}, vendors: [] };
}

function readiness(d) {
  const gaps = [];
  if (!d.header.title) gaps.push("No title");
  if (!d.header.due_date) gaps.push("No response due date");
  if (!d.lines.length) gaps.push("No line items");
  const incomplete = d.lines.filter((l) => !l.annual_qty || !l.dimensions || !l.ply || !l.plant);
  if (incomplete.length) gaps.push(`${incomplete.length} line(s) missing quantity, size, ply or plant: ${incomplete.slice(0, 6).map((l) => l.id).join(", ")}`);
  if (!d.questionnaire.length) gaps.push("No supplier questionnaire");
  if (!d.terms.payment || !d.terms.price_basis) gaps.push("Payment terms or price basis not set");
  if (!d.vendors.length) gaps.push("No vendors invited");
  return { ready: gaps.length === 0, gaps };
}

function apply(d, name, input, log) {
  if (name === "set_header") { Object.assign(d.header, input); log.push(`Header: ${Object.keys(input).join(", ")}`); return { ok: true }; }
  if (name === "upsert_lines") {
    let added = 0, updated = 0;
    for (const l of input.lines || []) {
      const i = l.id ? d.lines.findIndex((x) => x.id === l.id) : -1;
      if (i >= 0) { d.lines[i] = { ...d.lines[i], ...l }; updated++; }
      else {
        const n = d.lines.reduce((m, x) => Math.max(m, Number(String(x.id).slice(1)) || 0), 0) + 1;
        d.lines.push({ ...l, id: `L${String(n).padStart(2, "0")}` }); added++;
      }
    }
    log.push(`Lines: ${added} added, ${updated} updated`);
    return { ok: true, added, updated, total_lines: d.lines.length };
  }
  if (name === "remove_lines") { const before = d.lines.length; d.lines = d.lines.filter((l) => !(input.ids || []).includes(l.id)); log.push(`Lines: ${before - d.lines.length} removed`); return { ok: true, total_lines: d.lines.length }; }
  if (name === "set_questionnaire") { d.questionnaire = (input.questions || []).map((q, i) => ({ id: `Q${i + 1}`, ...q })); log.push(`Questionnaire: ${d.questionnaire.length} questions`); return { ok: true }; }
  if (name === "set_terms") { Object.assign(d.terms, input); log.push(`Terms: ${Object.keys(input).join(", ")}`); return { ok: true }; }
  if (name === "set_vendors") { d.vendors = input.vendors || []; log.push(`Vendors: ${d.vendors.length}`); return { ok: true }; }
  return { error: "unknown tool" };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  let body;
  try { body = await readBody(req); } catch { return send(res, 400, { error: "Bad request." }); }
  const draft = body.draft && body.draft.header ? structuredClone(body.draft) : emptyDraft();
  const msgs = (body.messages || []).filter((m) => (m.role === "user" || m.role === "assistant") && m.content).slice(-12)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, 6000) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return send(res, 400, { error: "Say something to the co-pilot." });
  if (!process.env.ANTHROPIC_API_KEY) return noKey(res);

  const lastUser = msgs.pop();
  const messages = [...msgs, { role: "user", content: `Today is ${new Date().toISOString().slice(0, 10)}.\nCurrent draft RFx (JSON):\n${JSON.stringify(draft)}\n\nBuyer: ${lastUser.content}` }];
  const log = [];
  const usage = {};
  const t0 = Date.now();
  try {
    const api = client();
    let reply = "";
    for (let turn = 0; turn < 6; turn++) {
      const stream = api.beta.messages.stream({
        model: MODEL, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "low" }, cache_control: { type: "ephemeral" }, system: SYSTEM, tools: TOOLS, messages,
      });
      const msg = await stream.finalMessage();
      addUsage(usage, msg.usage);
      if (msg.stop_reason === "refusal") return send(res, 422, { error: "The co-pilot declined that request." });
      messages.push({ role: "assistant", content: msg.content });
      const uses = msg.content.filter((b) => b.type === "tool_use");
      if (msg.stop_reason === "tool_use" && uses.length) {
        const results = uses.map((u) => {
          let r; try { r = apply(draft, u.name, u.input || {}, log); } catch (e) { r = { error: String(e.message || e) }; }
          return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify({ ...r, readiness: readiness(draft) }) };
        });
        messages.push({ role: "user", content: results });
        continue;
      }
      reply = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
      break;
    }
    console.log(JSON.stringify({ event: "copilot", changes: log, usage, ms: Date.now() - t0 }));
    return send(res, 200, { reply, draft, changes: log, readiness: readiness(draft), meta: { model: MODEL, ms: Date.now() - t0, usage, cost_usd: costUsd(usage) } });
  } catch (err) {
    return apiError(res, err);
  }
}
