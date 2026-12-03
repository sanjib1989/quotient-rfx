"""Front-end + API patch (2026-12-03): 12-month contract view. Price-hold terms read by AI,
replayed month by month by code under paper and exchange-rate cases, on the Award page,
in the analyst, and as a co-pilot rule for the next RFx."""
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
js = (APP / "app.js").read_text()
css = (APP / "styles.css").read_text()
ask = (APP / "api/ask.js").read_text()
cop = (APP / "api/copilot.js").read_text()


def rep(s, a, b):
    assert a in s, a[:90]
    return s.replace(a, b, 1)


js = rep(js, 'import { shouldCost, negotiationTargets, DEFAULT_SC } from "/lib/shouldcost.js";',
         'import { shouldCost, negotiationTargets, DEFAULT_SC } from "/lib/shouldcost.js";\nimport { contractTermCost, MARKET_CASES, RECOMMENDED_RULE, ruleLabel } from "/lib/contractterm.js";')
js = rep(js, 'const WS_KEYS = ["clar",', 'const WS_KEYS = ["terms", "clar",')
js = rep(js, 'const blankWs = () => ({ clar: {},', 'const blankWs = () => ({ terms: null, clar: {},')
js = rep(js, 'const blank = () => ({ active: "demo", stash: {}, publishedRfx: null, clar: {},', 'const blank = () => ({ active: "demo", stash: {}, publishedRfx: null, terms: null, clar: {},')

# ---- advisory check (not blocking) + the 12-month card
js = rep(js, '''  if (r.lines_covered === 0) checks.splice(0, 2);
  const ready = checks.every((c) => c[0]);''', '''  if (r.lines_covered === 0) checks.splice(0, 2);
  const ready = checks.every((c) => c[0]);
  if (S.terms?.rules && r.lines_covered) {
    const loose = r.by_vendor.filter((b) => { const x = S.terms.rules[b.vendor_id]; return !x || (x.firm_months ?? 0) < 12 && x.pass_through !== "symmetric_index"; });
    checks.push([loose.length === 0, loose.length ? `Prices do not hold for the contract year at ${loose.map((b) => esc(shortName(b.vendor_id))).join(", ")} (see the 12-month view). Not a blocker, but write the index clause into the contract.` : "Every awarded price holds for the contract year", "advisory"]);
  }''')
js = rep(js, '  ${scenarioCompare(cmp, sel)}\n', '  ${scenarioCompare(cmp, sel)}\n  ${termCard(cmp, r)}\n')
js = rep(js, '''  document.querySelectorAll("tr[data-scen]").forEach((tr) =>''', '''  wireTermCard();
  document.querySelectorAll("tr[data-scen]").forEach((tr) =>''')

js = rep(js, "function scenarioCompare(cmp, sel) {", r'''// ---------- 12-month view: will these prices hold?
let TERMS_SNAP = null;
function termTexts(vid) {
  const ext = S.extractions[vid] || {}, c = ext.commercial || {};
  const t = [];
  const add = (source, text) => { if (text && String(text).trim()) t.push({ source, text: String(text).slice(0, 1500) }); };
  add("price variation clause", c.price_variation_clause); add("validity", c.validity_text); add("payment", c.payment_terms_text);
  add("quote date", ext.quote_date); add("currencies quoted", [...new Set((ext.lines || []).map((l) => `${l.currency} ${l.price_unit}`))].join(", "));
  for (const f of S.files[vid] || []) if (f.text && f.text.length < 2500) add(f.name, f.text);
  for (const i of ext.issues || []) if (/valid|paper|kraft|price (variation|change)|usd|exchange|rbi|weight|per kg|revis/i.test(i.text)) add("extraction issue", i.text);
  return t;
}
function termScenarios(cmp) {
  const opts = [["cleared_only", PRESETS.cleared_only], ["cleared_or_provisional", PRESETS.cleared_or_provisional], ["any", PRESETS.any],
    ...cmp.vendors.map((v) => [`single:${v}`, { name: `Single vendor: ${shortName(v)}`, strategy: "single_vendor", single_vendor_id: v }])];
  return opts.map(([k, o]) => [k, runScenario(cmp, rfxWithUploads(), HISTORY, { ...o, include_spec_deviations: !!S.award.include_spec })]).filter(([, r]) => r.lines_covered === r.lines_total);
}
function termCard(cmp, sel) {
  const t = S.terms;
  const head = `<div class="row"><h3 style="margin:0">Will these prices hold for 12 months?</h3><span style="flex:1"></span>${t?.meta ? `<span class="tiny muted">Terms read by AI · $${(t.meta.cost_usd || 0).toFixed(3)}</span>` : ""}</div>
    <p class="small" style="margin:6px 0 10px">This is a 12-month rate contract, but a quote is only a price for today. Each vendor's own words decide how long their price holds and what moves it. Code then replays the year month by month under four paper-price and exchange-rate cases.</p>`;
  if (!t?.rules) return `<div class="card termcard" style="margin-top:14px">${head}${busy.terms ? '<div class="row small"><span class="spin"></span> Reading every vendor\'s validity, price-variation and currency terms…</div>' : `<div class="row"><button class="btn primary" id="t-read">Read price-hold terms with AI</button>${isDemo() ? '<button class="btn" id="t-rec">Recorded</button>' : ""}</div>`}</div>`;
  const ev = (x) => x === "found" ? '<span class="pill ok">In source</span>' : x === "not_found" ? '<span class="pill bad">Not found</span>' : '<span class="pill">Nothing stated</span>';
  const rulesRows = cmp.vendors.map((v) => { const x = t.rules[v]; return `<tr><td><b>${esc(shortName(v))}</b></td><td>${esc(ruleLabel(x))}${x?.conditional_terms?.length ? `<div class="tiny muted">${x.conditional_terms.map(esc).join("; ")}</div>` : ""}</td><td class="small"><span class="mono">${x?.evidence_quote ? `"${esc(x.evidence_quote)}"` : ""}</span> ${ev(x?.evidence_check)}<div class="tiny muted">${esc(x?.reason || "")}</div></td></tr>`; }).join("");
  const scen = termScenarios(cmp).map(([k, r]) => [k, r, contractTermCost(r.lines, rfxWithUploads(), t.rules, { fx0: cmp.assumptions.fx_usd_inr, scParams: scParams() })]);
  const col = (id) => Math.min(...scen.map(([, , c]) => id === "quote" ? c.quote_total_inr : id === "worst" ? c.worst_case.total_inr : c.cases.find((x) => x.id === id).total_inr));
  const mins = Object.fromEntries(["quote", ...MARKET_CASES.map((m) => m.id), "worst"].map((id) => [id, col(id)]));
  const cell = (v, id, d) => `<td class="num ${v === mins[id] ? "best" : ""}">${crore(v)}${d != null ? `<span class="sub">${d > 0 ? "+" : ""}${lakh(d).replace("₹", "₹")}</span>` : ""}</td>`;
  const cheapToday = scen.find(([, , c]) => c.quote_total_inr === mins.quote);
  const cheapWorst = scen.find(([, , c]) => c.worst_case.total_inr === mins.worst);
  const flip = cheapToday && cheapWorst && cheapToday[0] !== cheapWorst[0];
  // recommended clause on the selected scenario
  const selR = sel; const now = contractTermCost(selR.lines, rfxWithUploads(), t.rules, { fx0: cmp.assumptions.fx_usd_inr, scParams: scParams() });
  const rec = contractTermCost(selR.lines, rfxWithUploads(), t.rules, { fx0: cmp.assumptions.fx_usd_inr, scParams: scParams(), ruleOverride: RECOMMENDED_RULE });
  const fallNow = now.cases.find((c) => c.id === "fall"), fallRec = rec.cases.find((c) => c.id === "fall");
  const spikeNow = now.cases.find((c) => c.id === "spike"), spikeRec = rec.cases.find((c) => c.id === "spike");
  return `<div class="card termcard" style="margin-top:14px">${head}
    <table class="t"><thead><tr><th>Vendor</th><th>What their price does after signing</th><th>What they wrote</th></tr></thead><tbody>${rulesRows}</tbody></table>
    <h4 style="margin:16px 0 6px">12-month cost of each award, by market case</h4>
    <div class="scroll" style="max-height:none"><table class="t tcase"><thead><tr><th>Award</th><th class="num">Quote today</th>${MARKET_CASES.map((m) => `<th class="num" title="${esc(m.note)}">${esc(m.name)}</th>`).join("")}<th class="num">Worst case</th></tr></thead><tbody>
    ${scen.map(([k, r, c]) => `<tr class="${k === S.award.preset ? "on" : ""}"><td><b>${esc(r.name)}</b><div class="tiny muted">${r.by_vendor.map((b) => `${esc(shortName(b.vendor_id))} ${Math.round(b.share_pct)}%`).join(", ")}</div></td>${cell(c.quote_total_inr, "quote")}${MARKET_CASES.map((m) => { const x = c.cases.find((y) => y.id === m.id); return cell(x.total_inr, m.id, x.vs_quote_inr); }).join("")}${cell(c.worst_case.total_inr, "worst", c.worst_case.vs_quote_inr)}</tr>`).join("")}
    </tbody></table></div>
    <div class="small muted" style="margin-top:6px">Green = cheapest in that column. Small figures = change against the quote. Paper share per line comes from the should-cost model; "silent" and "subject to paper rate" clauses are assumed to pass increases but not decreases. Hover a case for its path.</div>
    ${flip ? `<div class="banner warn" style="margin-top:12px"><div><b>The cheapest award today is not the cheapest if paper spikes.</b> "${esc(cheapToday[1].name)}" wins on today's quotes, but "${esc(cheapWorst[1].name)}" has the lowest worst case.</div></div>` : ""}
    <div class="clause"><div><b>Write this into the contract</b><div class="small" style="margin-top:4px">Prices firm for the first 3 months. Then, each quarter, price = base price × (1 + paper share × change in the kraft paper index), in both directions, with the paper share fixed per line at award from the should-cost. Quote in INR, delivered, per piece; no other revisions.</div></div>
      <div class="small"><b>For "${esc(selR.name)}":</b> if paper falls 10%, you get ${lakh(Math.max(0, fallNow.total_inr - fallRec.total_inr))} back that today's clauses would keep. If it spikes 25%, the cost is ${lakh(spikeRec.total_inr)} vs ${lakh(spikeNow.total_inr)} now (${spikeRec.total_inr > spikeNow.total_inr ? "slightly more, because firm-price vendors would move too, in exchange for a predictable, two-way formula" : "less"}). The co-pilot now asks for this clause in every new RFx.</div></div>
  </div>`;
}
function wireTermCard() {
  $("#t-read")?.addEventListener("click", async () => {
    busy.terms = true; renderAward();
    try {
      const vendors = CMP.vendors.map((v) => ({ vendor_id: v, name: vendorName(v), currency: [...new Set((S.extractions[v]?.lines || []).map((l) => l.currency))].join("/") || "INR", texts: termTexts(v) }));
      const j = await api("/api/terms", { vendors, rfx_terms: `${RFX.terms?.validity || ""}; ${RFX.terms?.price_basis || ""}`, contract_period: "January to December 2027" });
      S.terms = j; S.audit.push({ at: new Date().toISOString(), what: "AI read every vendor's price-hold terms for the 12-month view" }); save();
    } catch (e) { toast(e.message); }
    busy.terms = false; if (view === "award") renderAward();
  });
  $("#t-rec")?.addEventListener("click", async () => {
    if (!TERMS_SNAP) { try { TERMS_SNAP = await (await fetch("/data/terms_snapshot.json")).json(); } catch { return toast("No recorded terms yet"); } }
    S.terms = TERMS_SNAP; save(); renderAward();
  });
}

function scenarioCompare(cmp, sel) {''')

js = rep(js, "${checks.map(([ok, t]) => `<div class=\"gap\">${ok ? ICON.ok : ICON.warn} ${t}</div>`).join(\"\")}",
         "${checks.map(([ok, t, adv]) => `<div class=\"gap\">${ok ? ICON.ok : adv ? '<span class=\"ic info\">i</span>' : ICON.warn} ${t}</div>`).join(\"\")}")
js = rep(js, "  const ready = checks.every((c) => c[0]);\n  if (S.terms?.rules", "  const ready = checks.every((c) => c[0]);\n  if (S.terms?.rules")

# analyst gets the rules
js = rep(js, "state: { extractions: S.extractions, overrides: S.overrides, assumptions: S.assumptions, extra_vendors: S.uploads }, ...rfxBody() });",
         "state: { extractions: S.extractions, overrides: S.overrides, assumptions: S.assumptions, extra_vendors: S.uploads, price_terms: S.terms?.rules || null, should_cost: S.sc }, ...rfxBody() });")

ask = rep(ask, 'import { normaliseRfx, EMPTY_HISTORY } from "../lib/rfx.js";', 'import { normaliseRfx, EMPTY_HISTORY } from "../lib/rfx.js";\nimport { contractTermCost, RECOMMENDED_RULE } from "../lib/contractterm.js";\nimport { DEFAULT_SC } from "../lib/shouldcost.js";')
ask = rep(ask, '''  {
    name: "vendor_profile",''', '''  {
    name: "contract_term_cost",
    description: "12-month cost of an award scenario under each vendor's price-hold terms (firm period, paper pass-through, USD exposure, billing weight), replayed month by month under four market cases: paper flat, +10%, spike +25% (rupee 92), -10%. Also shows the same award under the recommended two-way index clause. Use for 'what if paper prices rise', 'will these prices hold', 'which award is safest over the year'. Needs the price-hold terms to have been read on the Award page.",
    input_schema: { type: "object", additionalProperties: false, required: ["name", "strategy"], properties: {
      name: { type: "string" }, strategy: { type: "string", enum: ["lowest_per_line", "single_vendor"] }, single_vendor_id: { type: "string" },
      quality_gate: { type: "string", enum: ["any", "cleared_only", "cleared_or_provisional"] },
    } },
  },
  {
    name: "vendor_profile",''')
ask = rep(ask, '''    if (name === "score_vendors") {''', '''    if (name === "contract_term_cost") {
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
    if (name === "score_vendors") {''')

cop = rep(cop, "- Indian usage:", "- Price hold: for any rate contract, ask for prices delivered, per piece, in INR, firm for the first 3 months, then adjusted each quarter by a two-way kraft paper index formula on the paper share only, with no other revisions. Put this in terms.validity and say why in one line (a quote is only today's price; this makes bids comparable over the year).\n- Indian usage:")

css += '''
.tcase td.best { background: #f1faf4; color: var(--ok); font-weight: 600; }
.tcase .sub { display: block; font-size: 11px; color: var(--ink-3); font-weight: 400; }
.tcase tr.on td:first-child { box-shadow: inset 3px 0 0 var(--brand); }
.clause { margin-top: 14px; display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; padding: 12px 14px; border: 1px solid #cfd3f3; background: var(--brand-2); border-radius: 10px; }
.ic.info { background: var(--brand-2); color: var(--brand); }
@media (max-width: 1000px) { .clause { grid-template-columns: 1fr; } }
'''

(APP / "app.js").write_text(js)
(APP / "styles.css").write_text(css)
(APP / "api/ask.js").write_text(ask)
(APP / "api/copilot.js").write_text(cop)
print("ok")
