// POST { vendor_id, state: { extractions, overrides, assumptions, extra_vendors }, should_cost_params?, scenario?, rfx? }
// Code computes should-cost and per-line targets; Claude turns them into a negotiation brief and email.
// The brief may only quote numbers from the computed targets.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { client, MODEL, readBody, send, noKey, costUsd, apiError } from "../lib/claude.js";
import { buildComparison, QUALITY_LABEL } from "../lib/normalize.js";
import { normaliseRfx, EMPTY_HISTORY } from "../lib/rfx.js";
import { negotiationTargets, DEFAULT_SC } from "../lib/shouldcost.js";

const DEMO_RFX = JSON.parse(await readFile(join(process.cwd(), "data/rfx.json"), "utf8"));
const DEMO_HISTORY = JSON.parse(await readFile(join(process.cwd(), "data/history.json"), "utf8"));

const lakh = (x) => (x == null ? null : Math.round(x / 1e3) / 100);

const SYSTEM = `You prepare a category buyer for a price negotiation with one supplier after an RFx. You get computed facts: this supplier's landed prices, a should-cost per line, the best rival like-for-like bid per line (anonymous), a target per line, the supplier's terms against the RFx, and their quality status.

Write a brief the buyer can use on a call in ten minutes. Rules:
- Use only numbers from the facts. Do not compute new numbers. Refer to rivals only as "another bidder" or "the market"; never name them or reveal which vendor bid what.
- Lead with the 3 to 5 lines that carry most of the opportunity. Ask for the target, explain why in one line.
- Leverage must be real: a rival beating them like for like, a price far above should-cost, payment or freight terms below the RFx, open quality items. Concessions should be cheap for the buyer and valuable to the supplier (volume commitment, schedule visibility, faster payment only if it buys price).
- If the supplier is below should-cost on some lines, do not push those lower: say to confirm they can sustain the price (spec, weight, quality) instead.
- walk_away: the condition under which the buyer awards elsewhere.
- Email: firm, polite, specific, under 180 words, from the buyer. No em dashes.
- Money: per-piece prices as ₹ with two decimals; annual amounts in lakh using the *_lakh fields given (e.g. ₹19.76 lakh). Never write long rupee figures.
- Plain English, no em dashes.

Reply with one JSON object only, no prose and no code fences:
{"headline": "one sentence", "objective": "one or two sentences with the total opportunity", "priority_lines": [{"line_id": "L13", "ask": "short ask", "why": "short reason"}], "leverage": ["..."], "concessions": ["..."], "risks": ["..."], "walk_away": "...", "email_subject": "...", "email_body": "..."}`;

function parseJson(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
}

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  let body;
  try { body = await readBody(req); } catch { return send(res, 400, { error: "Bad request." }); }
  const state = body.state || {};
  if (!state.extractions || !state.extractions[body.vendor_id]) return send(res, 400, { error: "Read this vendor's response first." });
  if (!process.env.ANTHROPIC_API_KEY) return noKey(res);
  const custom = body.rfx ? normaliseRfx(body.rfx) : null;
  const base = custom || DEMO_RFX;
  const extra = Array.isArray(state.extra_vendors) ? state.extra_vendors.filter((v) => v && /^V\d+$/.test(v.id) && !base.vendors.some((x) => x.id === v.id)).map((v) => ({ id: v.id, name: String(v.name).slice(0, 80) })) : [];
  const rfx = extra.length ? { ...base, vendors: [...base.vendors, ...extra] } : base;
  const history = custom ? EMPTY_HISTORY : DEMO_HISTORY;
  const params = { ...DEFAULT_SC, ...(body.should_cost_params || {}) };
  const cmp = buildComparison({ rfx, history, extractions: state.extractions, overrides: state.overrides || {}, assumptions: state.assumptions || {} });
  const t = negotiationTargets(cmp, rfx, body.vendor_id, params);
  const s = cmp.vendorSummary[body.vendor_id];
  const facts = {
    supplier: s.name, quality: QUALITY_LABEL[s.quality.verdict], quality_reasons: s.quality.reasons,
    rfx_terms: { payment: rfx.terms?.payment, price_basis: rfx.terms?.price_basis },
    supplier_terms: { payment_days: s.payment_days, lead_time_days: s.lead_time_days, freight: s.freight.map((f) => `${f.plant}: ${f.basis}${f.value ? " " + f.value : ""}`), discounts: s.discounts.map((d) => `${d.percent}% ${d.conditional ? "if " + d.condition : ""}`) },
    lines_priced_like_for_like: t.lines_priced_like_for_like, lines_ranked_first: t.lines_ranked_first,
    annual_value_lakh: lakh(t.annual_value_inr), should_cost_value_lakh: lakh(t.should_cost_value_inr), vs_should_cost_pct: t.vs_should_cost_pct,
    annual_opportunity_lakh: lakh(t.annual_opportunity_inr), opportunity_pct: t.opportunity_pct, lines_below_should_cost: t.lines_below_cost,
    top_lines: t.lines.slice(0, 10).map(({ annual_opportunity_inr, ...l }) => ({ ...l, annual_opportunity_lakh: lakh(annual_opportunity_inr) })), scenario_context: body.scenario ? String(body.scenario).slice(0, 300) : null,
    should_cost_assumptions: params,
  };
  const t0 = Date.now();
  try {
    const msg = await client().beta.messages.stream({
      model: MODEL, max_tokens: 8000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "low" }, system: SYSTEM,
      messages: [{ role: "user", content: `Buyer: ${rfx.buyer?.name || "Buyer"}, ${rfx.buyer?.role || ""}. RFx ${rfx.id}: ${rfx.title}.\nFacts (JSON, INR, per piece unless stated, annual values at RFx quantities):\n${JSON.stringify(facts)}` }],
    }).finalMessage();
    console.log(JSON.stringify({ event: "negotiate", vendor: body.vendor_id, usage: msg.usage, ms: Date.now() - t0 }));
    if (msg.stop_reason === "refusal") return send(res, 422, { error: "The model declined this request." });
    const brief = parseJson(msg.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
    const ids = new Set(t.lines.map((l) => l.line_id));
    brief.priority_lines = (brief.priority_lines || []).filter((p) => ids.has(p.line_id));
    return send(res, 200, { vendor_id: body.vendor_id, brief, targets: t, meta: { model: msg.model, ms: Date.now() - t0, usage: msg.usage, cost_usd: costUsd(msg.usage) } });
  } catch (err) {
    if (err instanceof SyntaxError) return send(res, 502, { error: "The model returned malformed output. Try again." });
    return apiError(res, err);
  }
}
