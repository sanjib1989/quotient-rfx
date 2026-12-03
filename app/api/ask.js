// POST { question, history: [{ role, content }], state: { extractions, overrides, assumptions } }
// The analyst: Claude decides which analyses to run; deterministic tools compute every number.
// Tables and charts in the answer are built from tool results by reference, so the model never
// re-types a figure into a table.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { client, MODEL, readBody, send, noKey, costUsd, addUsage, apiError } from "../lib/claude.js";
import { buildComparison, runScenario, scoreVendors, QUALITY_LABEL } from "../lib/normalize.js";
import { normaliseRfx, EMPTY_HISTORY } from "../lib/rfx.js";
import { contractTermCost, RECOMMENDED_RULE } from "../lib/contractterm.js";
import { DEFAULT_SC } from "../lib/shouldcost.js";

const DEMO_RFX = JSON.parse(await readFile(join(process.cwd(), "data/rfx.json"), "utf8"));
const DEMO_HISTORY = JSON.parse(await readFile(join(process.cwd(), "data/history.json"), "utf8"));

const TOOLS = [
  {
    name: "get_overview",
    description: "Vendor-level summary of the levelled comparison: coverage, annual landed value of quoted lines, quality verdict with reasons, payment, lead time, discounts, freight, open review items, and the current assumptions. Call this first for most questions.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_lines",
    description: "Line-level levelled prices (INR per piece, ex-GST). For each RFx line and vendor: landed price, ex-works price, status (ok, review, spec, missing, unreadable, unresolved, excluded) and the flags explaining any doubt. Filter by line ids and/or vendor ids to keep results small.",
    input_schema: { type: "object", additionalProperties: false, properties: {
      line_ids: { type: "array", items: { type: "string" }, description: "e.g. ['L01','L28']; omit for all 30" },
      vendor_ids: { type: "array", items: { type: "string" }, description: "V1..V5; omit for all" },
      only_with_flags: { type: "boolean", description: "Return only cells that carry flags or are not ok" },
    } },
  },
  {
    name: "run_scenario",
    description: "Compute an award scenario over the levelled data. Returns total annual value (INR and crore), change vs last year's contract prices on the same lines, split by vendor, per-line awards, uncovered lines and warnings about awarding on unverified cells. Use one call per scenario; give each a short name.",
    input_schema: { type: "object", additionalProperties: false, required: ["name", "strategy"], properties: {
      name: { type: "string", description: "Short label, e.g. 'Cheapest per line, cleared vendors only'" },
      strategy: { type: "string", enum: ["lowest_per_line", "single_vendor", "custom"] },
      single_vendor_id: { type: "string", description: "Required for single_vendor" },
      assignments: { type: "object", description: "For custom: map of line id to vendor id, e.g. {\"L01\":\"V1\"}", additionalProperties: { type: "string" } },
      eligible_vendor_ids: { type: "array", items: { type: "string" }, description: "Limit the pool of vendors" },
      quality_gate: { type: "string", enum: ["any", "cleared_only", "cleared_or_provisional"], description: "Quality questionnaire gate" },
      include_unverified: { type: "boolean", description: "false = only award cells with status ok or confirmed by the buyer. Default true." },
      include_spec_deviations: { type: "boolean", description: "Default false: offers on a lower board spec than the RFx are not like for like and are left out of awards. true only if the buyer asks to include them." },
      price_basis: { type: "string", enum: ["landed", "ex_works"], description: "Default landed (incl. freight to plant)" },
      line_ids: { type: "array", items: { type: "string" }, description: "Restrict to these lines" },
      assumption_overrides: { type: "object", additionalProperties: false, description: "What-if assumptions for this scenario only",
        properties: { fx_usd_inr: { type: "number" }, freight_pct_if_extra: { type: "number" }, apply_conditional_discounts: { type: "boolean" } } },
    } },
  },
  {
    name: "score_vendors",
    description: "Rank vendors by the RFx's own evaluation weights (default landed cost 60, quality 25, delivery 15). Fixed, printed rules: cost on the basket of lines every scored vendor priced like for like; quality from the verdict; delivery from lead time and coverage. Use for 'rank the vendors', 'who wins on our criteria', or what-if weights.",
    input_schema: { type: "object", additionalProperties: false, properties: {
      weights: { type: "object", additionalProperties: false, properties: { cost: { type: "number" }, quality: { type: "number" }, delivery: { type: "number" } } },
      vendor_ids: { type: "array", items: { type: "string" }, description: "Score only these vendors (changes the common cost basket)" },
    } },
  },
  {
    name: "contract_term_cost",
    description: "12-month cost of an award scenario under each vendor's price-hold terms (firm period, paper pass-through, USD exposure, billing weight), replayed month by month under four market cases: paper flat, +10%, spike +25% (rupee 92), -10%. Also shows the same award under the recommended two-way index clause. Use for 'what if paper prices rise', 'will these prices hold', 'which award is safest over the year'. Needs the price-hold terms to have been read on the Award page. To compare awards, call it once per award and quote each result; do not compute gaps between results yourself.",
    input_schema: { type: "object", additionalProperties: false, required: ["name", "strategy"], properties: {
      name: { type: "string" }, strategy: { type: "string", enum: ["lowest_per_line", "single_vendor"] }, single_vendor_id: { type: "string" },
      quality_gate: { type: "string", enum: ["any", "cleared_only", "cleared_or_provisional"] },
    } },
  },
  {
    name: "vendor_profile",
    description: "Everything known about one vendor: their questionnaire answers with pass/fail, certificates and validity, commercial terms (payment, validity, lead time, freight, discounts, price variation), the extraction issues and summary.",
    input_schema: { type: "object", additionalProperties: false, required: ["vendor_id"], properties: { vendor_id: { type: "string" } } },
  },
  {
    name: "compare_results",
    description: "Put several earlier run_scenario results side by side (rows: one per scenario). Use before drawing a chart that compares scenarios.",
    input_schema: { type: "object", additionalProperties: false, required: ["result_ids"], properties: { result_ids: { type: "array", items: { type: "string" } } } },
  },
];

const ANSWER_SPEC = `When you have what you need, reply with ONE JSON object only, as plain text in your message (never as a tool call; there is no tool for the answer), with no prose around it and no code fences:
{
  "answer_markdown": "The answer for the buyer, 40 to 180 words. Lead with the answer. Use INR with lakh/crore. Name vendors.",
  "blocks": [
    // tables and charts that help. Each must reference a tool result by id (R1, R2...) so numbers come from the computation:
    {"type":"table","title":"...","result_id":"R2","rows":"lines|by_vendor|rows|vendors|cells","columns":["key1","key2"],"max_rows":30},
    {"type":"chart","title":"...","result_id":"R3","rows":"by_vendor|rows|lines|vendors","chart":"bar|horizontal_bar|pie|stacked_bar","label_key":"vendor","value_keys":["annual_value_inr"]},
    // only for qualitative comparisons with no numbers to compute (e.g. who answered what), you may write the rows yourself:
    {"type":"table","title":"...","inline":true,"columns":["Vendor","Point"],"data":[["...","..."]]}
  ],
  "caveats": ["What the buyer must know before acting on this: open review items used, assumptions that move the result, missing data. Max 4, short."],
  "followups": ["Up to 3 next questions worth asking"]
}
Columns must be keys that exist in the referenced rows. Keep 0 to 3 blocks. Answer in plain English, no em dashes.`;

const systemFor = (rfx, nVendors) => `You are the procurement analyst inside Quotient, a quote-comparison workspace. A category buyer${rfx.buyer?.company ? " at " + rfx.buyer.company : ""} is comparing ${nVendors} vendor response(s) to RFx ${rfx.id} "${rfx.title}" (${rfx.lines.length} lines; plants: ${[...new Set(rfx.lines.map((l) => l.plant))].join(", ")}). The vendor replies were read by an extraction model and levelled by deterministic code to INR per piece, ex-GST, landed at the plant.

How you work:
- Use the tools for every number. Do not do arithmetic in your head on prices or totals, and never state a figure that did not come from a tool result.
- The buyer is accountable for this award. Be direct about what the data supports and what it does not. If a result depends on cells still under review, on an assumption (exchange rate, freight estimate, conditional discount) or on missing lines, say so in caveats.
- The RFx evaluation: ${rfx.terms?.evaluation || "not stated; use landed cost 60, quality 25, delivery 15"}. For rankings use score_vendors (pass weights matching the RFx) and quote its rules.
- Award scenarios leave out lower-spec offers by default (spec_offers_excluded in the result). Mention it when it changes who wins a line.
- Status meanings: ok = read with high confidence and checked; review = doubt flagged (low confidence reading, unclear interpretation, outlier, unresolved reference); spec = vendor offered a lower board spec than asked, so the price is not like for like; missing = not quoted; unreadable/unresolved = no usable price.
- Quality verdicts come from the questionnaire and certificates: cleared, provisional (only last year's answers on file), not_cleared, not_assessed.${rfx.draft ? "\n- This is a new RFx: there are no last-year contract prices, so comparisons with last year are not available." : ""}
- If the buyer asks for something the data cannot answer, say what is missing and what would answer it.
- Run as few tools as the question needs (often 1 to 3). Make independent calls in parallel in one turn. Never repeat a call you already made. Prefer one run_scenario per scenario the buyer asked about.
- When a table or chart compares scenarios, call compare_results and reference that result. A table built from one scenario's by_vendor rows shows only that scenario, so title it with that scenario's name.
- For a recommendation or award question, compare at least two scenarios and say which you would pick and why, in the buyer's interest (cost, quality risk, concentration, open items).

${ANSWER_SPEC}`;

function tryJson(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const s = t.indexOf("{"), e = t.lastIndexOf("}");
  return JSON.parse(t.slice(s, e + 1));
}

const lakh = (x) => (x == null ? null : Math.round(x / 1e3) / 100);

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  let body;
  try { body = await readBody(req); } catch { return send(res, 400, { error: "Bad request." }); }
  const question = String(body.question || "").trim().slice(0, 2000);
  if (!question) return send(res, 400, { error: "Ask a question." });
  const state = body.state || {};
  if (!state.extractions || !Object.keys(state.extractions).length) return send(res, 400, { error: "Read the vendor responses first." });
  if (!process.env.ANTHROPIC_API_KEY) return noKey(res);

  const custom = body.rfx ? normaliseRfx(body.rfx) : null;
  const rfx = custom || DEMO_RFX;
  const history = custom ? EMPTY_HISTORY : DEMO_HISTORY;
  const extra = Array.isArray(state.extra_vendors) ? state.extra_vendors.filter((v) => v && /^V\d+$/.test(v.id) && !rfx.vendors.some((x) => x.id === v.id)).map((v) => ({ id: v.id, name: String(v.name).slice(0, 80), format: "Uploaded file" })) : [];
  const R = extra.length ? { ...rfx, vendors: [...rfx.vendors, ...extra] } : rfx;
  const vn = (id) => R.vendors.find((v) => v.id === id)?.name || id;
  const baseCmp = buildComparison({ rfx: R, history, extractions: state.extractions, overrides: state.overrides || {}, assumptions: state.assumptions || {} });
  const results = {};
  const trace = [];
  let seq = 0;
  const store = (kind, args, data) => { const id = `R${++seq}`; results[id] = { id, kind, args, data }; return id; };

  function exec(name, input) {
    if (name === "get_overview") {
      const vendors = baseCmp.vendors.map((id) => {
        const s = baseCmp.vendorSummary[id];
        return { vendor_id: id, vendor: s.name, response_format: s.format, lines_priced: `${s.coverage}/${s.lines_total}`, coverage: s.coverage,
          annual_landed_quoted_lines_lakh: lakh(s.annual_landed_quoted_lines), quality: QUALITY_LABEL[s.quality.verdict], quality_reasons: s.quality.reasons.join("; "),
          payment: s.payment_text || "not stated", payment_days: s.payment_days, lead_time_days: s.lead_time_days,
          discounts: s.discounts.map((d) => `${d.percent ?? "?"}% ${d.conditional ? "if " + d.condition : "unconditional"}`).join("; ") || "none",
          freight: s.freight.map((f) => `${f.plant}: ${f.basis}${f.value ? " " + f.value : ""}`).join("; ") || "not stated", open_review_items: s.open_items };
      });
      const id = store("overview", input, { vendors });
      return { result_id: id, assumptions: baseCmp.assumptions, vendors, note: "Annual values are landed INR at RFx quantities for the lines each vendor priced." };
    }
    if (name === "get_lines") {
      const lineIds = input.line_ids?.length ? input.line_ids : R.lines.map((l) => l.id);
      const vids = input.vendor_ids?.length ? input.vendor_ids.filter((v) => baseCmp.vendors.includes(v)) : baseCmp.vendors;
      const cells = [];
      const rows = [];
      for (const lid of lineIds) {
        const l = R.lines.find((x) => x.id === lid); if (!l) continue;
        const row = { line_id: lid, description: l.description, ply: l.ply, plant: l.plant, annual_qty: l.annual_qty, fy26_price: history.fy26_contract_price[lid] ?? null };
        for (const v of vids) {
          const c = baseCmp.cells[`${v}:${lid}`];
          if (input.only_with_flags && c.status === "ok" && !c.flags.length) continue;
          row[`${v}_landed`] = c.landed_inr;
          cells.push({ line_id: lid, vendor_id: v, vendor: vn(v), landed_inr: c.landed_inr, ex_works_inr: c.unit_inr, status: c.status, flags: c.flags.join(" | ") });
        }
        rows.push(row);
      }
      const id = store("lines", input, { rows, cells });
      return { result_id: id, rows_keys: Object.keys(rows[0] || {}), cells };
    }
    if (name === "run_scenario") {
      const cmp = input.assumption_overrides && Object.keys(input.assumption_overrides).length
        ? buildComparison({ rfx: R, history, extractions: state.extractions, overrides: state.overrides || {}, assumptions: { ...(state.assumptions || {}), ...input.assumption_overrides } })
        : baseCmp;
      const r = runScenario(cmp, R, history, input);
      r.total_annual_lakh = lakh(r.total_annual_inr);
      r.by_vendor = r.by_vendor.map((b) => ({ ...b, annual_value_lakh: lakh(b.annual_value_inr) }));
      const id = store("scenario", input, r);
      const compactLines = r.lines.map((x) => ({ line_id: x.line_id, vendor_id: x.vendor_id, price_inr: x.price_inr, annual_value_lakh: lakh(x.annual_value_inr), change_vs_fy26_pct: x.change_vs_fy26_pct, cell_status: x.cell_status }));
      return { result_id: id, name: r.name, total_annual_inr: r.total_annual_inr, total_annual_cr: r.total_annual_cr, change_vs_fy26_pct: r.change_vs_fy26_pct,
        lines_covered: `${r.lines_covered}/${r.lines_total}`, uncovered_lines: r.uncovered_lines, eligible_vendors: r.eligible_vendors, by_vendor: r.by_vendor,
        unverified_cells_used: r.unverified_cells_used, spec_offers_excluded: r.spec_offers_excluded, warnings: r.warnings, assumptions: r.assumptions, lines: compactLines,
        row_sets: { lines: "line_id, description, plant, annual_qty, vendor, vendor_id, price_inr, annual_value_inr, fy26_price_inr, change_vs_fy26_pct, cell_status", by_vendor: "vendor, vendor_id, lines, annual_value_inr, annual_value_lakh, share_pct, quality" } };
    }
    if (name === "contract_term_cost") {
      if (!state.price_terms) return { error: "Price-hold terms have not been read yet. Tell the buyer to click 'Read price-hold terms' on the Award page." };
      const r = runScenario(baseCmp, R, history, input);
      const sc = { ...DEFAULT_SC, ...(state.should_cost || {}) };
      const now = contractTermCost(r.lines, R, state.price_terms, { fx0: baseCmp.assumptions.fx_usd_inr, scParams: sc });
      const rec = contractTermCost(r.lines, R, state.price_terms, { fx0: baseCmp.assumptions.fx_usd_inr, scParams: sc, ruleOverride: RECOMMENDED_RULE });
      const rows = now.cases.map((c) => ({ case: c.name, total_cr: Math.round(c.total_inr / 1e5) / 100, vs_quote_lakh: Math.round(c.vs_quote_inr / 1e3) / 100, with_index_clause_cr: Math.round(rec.cases.find((x) => x.id === c.id).total_inr / 1e5) / 100 }));
      const id = store("term", input, { name: `${r.name}: 12-month cost`, rows, lines: r.lines });
      return { result_id: id, award: r.name, quote_today_cr: Math.round(now.quote_total_inr / 1e5) / 100, cases: rows, worst_case: now.worst_case.name,
        vendor_terms: Object.fromEntries(r.by_vendor.map((b) => [b.vendor_id, state.price_terms[b.vendor_id] ? { firm_months: state.price_terms[b.vendor_id].firm_months, pass_through: state.price_terms[b.vendor_id].pass_through, fx_linked: state.price_terms[b.vendor_id].fx_linked } : "not read"])),
        row_keys: "case, total_cr, vs_quote_lakh, with_index_clause_cr" };
    }
    if (name === "score_vendors") {
      const r = scoreVendors(baseCmp, R, input);
      const id = store("scores", input, { ...r, name: `Weighted evaluation ${r.weights.cost}/${r.weights.quality}/${r.weights.delivery}` });
      return { result_id: id, ...r, row_keys: "rank, vendor, vendor_id, cost_score, quality_score, delivery_score, weighted_score, basket_value_lakh, quality, lead_time_days, lines_priced, open_review_items" };
    }
    if (name === "vendor_profile") {
      const ext = state.extractions[input.vendor_id];
      if (!ext) return { error: `No response loaded for ${input.vendor_id}` };
      const s = baseCmp.vendorSummary[input.vendor_id];
      const qrows = R.questionnaire.map((q) => {
        const a = (ext.questionnaire || []).find((x) => x.qid === q.id);
        const fy = s.quality.source === "fy26_on_file" ? s.quality.answers?.[q.id] : null;
        return { qid: q.id, question: q.text, mandatory: q.mandatory, answer: a?.answer_summary || (fy ? `(FY26 on file) ${fy}` : "not answered"), status: a?.status || (fy ? "on_file" : "not_answered") };
      });
      const data = { vendor_id: input.vendor_id, vendor: s.name, quality: QUALITY_LABEL[s.quality.verdict], quality_reasons: s.quality.reasons, questionnaire: qrows,
        documents: ext.documents, commercial: ext.commercial, issues: ext.issues, summary: ext.summary };
      const id = store("vendor", input, { ...data, rows: qrows });
      return { result_id: id, ...data };
    }
    if (name === "compare_results") {
      const rows = (input.result_ids || []).map((rid) => results[rid]).filter((r) => r?.kind === "scenario").map((r) => ({
        scenario: r.data.name, total_annual_cr: r.data.total_annual_cr, total_annual_lakh: r.data.total_annual_lakh, change_vs_fy26_pct: r.data.change_vs_fy26_pct,
        vendor_count: r.data.vendor_count, lines_covered: r.data.lines_covered, unverified_cells_used: r.data.unverified_cells_used,
        vendors: r.data.by_vendor.map((b) => `${b.vendor_id} ${b.share_pct}%`).join(", ") }));
      const id = store("comparison", input, { rows });
      return { result_id: id, rows };
    }
    return { error: "There is no such tool. Write the final JSON answer as plain text now, using the results you already have." };
  }

  const messages = [];
  for (const h of (body.history || []).slice(-8)) {
    if (h.role === "user" || h.role === "assistant") messages.push({ role: h.role, content: String(h.content).slice(0, 4000) });
  }
  messages.push({ role: "user", content: question });

  const usage = {};
  const t0 = Date.now();
  try {
    const api = client();
    let final = null;
    const MAX_TURNS = 8;
    const seen = new Map();
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const last = turn === MAX_TURNS - 1;
      if (last) messages.push({ role: "user", content: "You have enough results. Write the final JSON answer now from the results you already have." });
      const stream = api.beta.messages.stream({
        model: MODEL, max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system: systemFor(R, baseCmp.vendors.length), tools: TOOLS, messages,
        ...(last ? { tool_choice: { type: "none" } } : {}),
      });
      const msg = await stream.finalMessage();
      addUsage(usage, msg.usage);
      if (msg.stop_reason === "refusal") return send(res, 422, { error: "The model declined this question." });
      messages.push({ role: "assistant", content: msg.content });
      const uses = msg.content.filter((b) => b.type === "tool_use");
      if (msg.stop_reason === "tool_use" && uses.length) {
        const out = uses.map((u) => {
          let r;
          const sig = u.name + JSON.stringify(u.input || {});
          if (seen.has(sig)) r = { note: `Same call already answered as ${seen.get(sig)}. Use that result and write the final answer.`, result_id: seen.get(sig) };
          else { try { r = exec(u.name, u.input || {}); } catch (e) { r = { error: String(e.message || e) }; } if (r.result_id) seen.set(sig, r.result_id); }
          if (TOOLS.some((t) => t.name === u.name)) trace.push({ tool: u.name, input: u.input, result_id: r.result_id || null, error: r.error || null });
          return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(r), ...(r.error ? { is_error: true } : {}) };
        });
        messages.push({ role: "user", content: out });
        continue;
      }
      const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      try { final = tryJson(text); } catch { final = { answer_markdown: text, blocks: [], caveats: [], followups: [] }; }
      break;
    }
    if (!final) final = { answer_markdown: "I ran out of steps before finishing. Try a narrower question.", blocks: [], caveats: [], followups: [] };

    // Resolve block references into real rows from stored results.
    const blocks = [];
    for (const b of final.blocks || []) {
      if (b.inline) { blocks.push({ type: "table", title: b.title, columns: b.columns, data: b.data, source: "analyst" }); continue; }
      const r = results[b.result_id];
      if (!r) continue;
      const rowsets = { lines: r.data.lines, by_vendor: r.data.by_vendor, rows: r.data.rows, vendors: r.data.vendors, cells: r.data.cells };
      const rows = rowsets[b.rows] || r.data.rows || r.data.by_vendor || r.data.lines || [];
      if (!rows.length) continue;
      if (b.type === "table") {
        const cols = (b.columns || []).filter((c) => c in rows[0]);
        const use = cols.length ? cols : Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== "object").slice(0, 8);
        blocks.push({ type: "table", title: b.title, columns: use, data: rows.slice(0, b.max_rows || 40).map((row) => use.map((c) => row[c])), source: r.id, source_kind: r.kind, source_label: r.data?.name || r.kind, source_args: r.args });
      } else if (b.type === "chart") {
        const lk = b.label_key in rows[0] ? b.label_key : Object.keys(rows[0]).find((k) => typeof rows[0][k] === "string");
        const vks = (b.value_keys || []).filter((k) => k in rows[0] && typeof rows[0][k] === "number");
        if (!vks.length) continue;
        blocks.push({ type: "chart", title: b.title, chart: b.chart || "bar", labels: rows.map((row) => row[lk]), datasets: vks.map((k) => ({ label: k, data: rows.map((row) => row[k]) })), source: r.id, source_kind: r.kind, source_label: r.data?.name || r.kind, source_args: r.args });
      }
    }
    console.log(JSON.stringify({ event: "ask", tools: trace.map((t) => t.tool), usage, ms: Date.now() - t0 }));
    return send(res, 200, { answer: final.answer_markdown || "", blocks, caveats: final.caveats || [], followups: final.followups || [], trace,
      meta: { model: MODEL, ms: Date.now() - t0, usage, cost_usd: costUsd(usage) } });
  } catch (err) {
    return apiError(res, err);
  }
}
