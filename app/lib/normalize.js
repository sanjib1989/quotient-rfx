// Deterministic normalisation. The model reads documents; this file does the arithmetic.
// Shared by the browser (comparison grid) and the server (analyst tools), so both
// always show the same number for the same cell.

export const DEFAULT_ASSUMPTIONS = {
  fx_usd_inr: 88.0,          // buyer-editable; USD quotes are invoiced at RBI ref rate on invoice date
  freight_pct_if_extra: 4.0, // % of ex-works value when a vendor says "freight extra / at actuals"
  gst_pct: 18,
  apply_conditional_discounts: false,
  award_date: "2026-12-15",
  outlier_ratio: 1.6,        // flag a cell if it is 1.6x above or below the line median
};

const UNIT_DIVISOR = { per_piece: 1, per_box: 1, per_100: 100, per_1000: 1000, per_dozen: 12 };

export const QUALITY_LABEL = {
  cleared: "Cleared",
  provisional: "Provisional (last year's answers)",
  not_cleared: "Not cleared",
  not_assessed: "Not assessed",
};

const r2 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);

function freightFor(ext, plant) {
  const rows = ext?.commercial?.freight || [];
  return rows.find((f) => f.plant === plant) || rows.find((f) => f.plant === "All") || null;
}

// One vendor x one line -> a cell with full provenance.
export function normaliseCell({ line, ext, vendorId, history, overrides, a }) {
  const key = `${vendorId}:${line.id}`;
  const ov = overrides?.[key];
  const steps = [];
  const flags = [];
  const raw = (ext?.lines || []).find((x) => x.rfx_line_id === line.id);
  const nq = (ext?.not_quoted || []).find((x) => x.rfx_line_id === line.id);

  if (ov?.action === "exclude") {
    return { key, vendorId, lineId: line.id, status: "excluded", unit_inr: null, landed_inr: null, steps: ["Excluded by buyer: " + (ov.note || "")], flags, raw, override: ov };
  }

  let src = raw ? { ...raw } : null;
  if (ov?.action === "correct") {
    src = { ...(src || {}), price: ov.price, currency: ov.currency, price_unit: ov.price_unit, gst_treatment: ov.gst_treatment, basis: "explicit", value_confidence: "high", mapping_confidence: "high" };
    steps.push(`Buyer correction: ${ov.currency} ${ov.price} ${ov.price_unit.replace("_", " ")}${ov.note ? ` (${ov.note})` : ""}`);
  }

  if (!src || src.basis === "not_quoted") {
    return { key, vendorId, lineId: line.id, status: "missing", unit_inr: null, landed_inr: null, steps: [nq?.reason_text ? `Not quoted: ${nq.reason_text}` : "Not quoted in this response"], flags, raw, override: ov };
  }
  if (src.basis === "unreadable" && src.price == null) {
    return { key, vendorId, lineId: line.id, status: "unreadable", unit_inr: null, landed_inr: null, steps: ["Value could not be read from the source"], flags: ["Unreadable in source: ask the vendor"], raw, override: ov };
  }

  let base = null;
  let currency = src.currency || "INR";
  if (src.basis === "derived_from_rate_per_kg" || src.price_unit === "per_kg") {
    const perKg = src.rate_per_kg ?? src.price;
    if (!line.spec_weight_kg) return { key, vendorId, lineId: line.id, status: "unresolved", unit_inr: null, landed_inr: null, steps: [`${currency} ${perKg}/kg quoted, but this line has no board spec to compute a weight`], flags: ["Priced by weight, but the RFx line has no spec weight"], raw: src, override: ov };
    base = perKg * line.spec_weight_kg;
    steps.push(`${currency} ${perKg}/kg x ${line.spec_weight_kg} kg (spec board weight) = ${currency} ${r2(base)}`);
    flags.push("Priced by weight: converted with the RFx spec weight; billed weight may differ");
  } else if (src.basis === "reference_to_previous_rates" && src.price == null) {
    const prev = history?.vendor_fy26_prices?.[vendorId]?.[line.id];
    if (prev == null) {
      return { key, vendorId, lineId: line.id, status: "unresolved", unit_inr: null, landed_inr: null,
        steps: ["Vendor said 'same as last year' but there is no FY26 price on file for this line"], flags: ["Reference to last year's rate cannot be resolved"], raw, override: ov };
    }
    base = prev; currency = "INR";
    steps.push(`'Same as last year' resolved from FY26 contract: INR ${prev} per piece`);
    flags.push("Inferred from last year's contract price: confirm with vendor");
  } else {
    if (src.price == null) {
      return { key, vendorId, lineId: line.id, status: "unreadable", unit_inr: null, landed_inr: null, steps: ["No price captured"], flags: ["No price captured"], raw, override: ov };
    }
    const div = UNIT_DIVISOR[src.price_unit] ?? 1;
    base = src.price / div;
    steps.push(div === 1 ? `${currency} ${src.price} per piece` : `${currency} ${src.price} ${src.price_unit.replace("_", " ")} / ${div} = ${currency} ${r2(base * 1000) / 1000} per piece`);
    if (!(src.price_unit in UNIT_DIVISOR)) flags.push(`Unusual price unit '${src.price_unit}'`);
  }

  if (currency === "USD") {
    const inr = base * a.fx_usd_inr;
    steps.push(`USD ${r2(base * 1000) / 1000} x ${a.fx_usd_inr} INR/USD = INR ${r2(inr)}`);
    base = inr;
    flags.push("Quoted in USD: INR value moves with the exchange rate");
  } else if (currency !== "INR") {
    flags.push(`Currency ${currency} has no conversion rate set`);
  }

  if (src.gst_treatment === "included") {
    const ex = base / (1 + a.gst_pct / 100);
    steps.push(`Remove GST ${a.gst_pct}%: ${r2(base)} / ${1 + a.gst_pct / 100} = ${r2(ex)}`);
    base = ex;
  }
  const exWorks = base;

  // Discounts
  let discPct = 0;
  for (const d of ext?.commercial?.discounts || []) {
    if (!d.percent) continue;
    if (!d.conditional || a.apply_conditional_discounts) {
      discPct += d.percent;
      steps.push(`Discount ${d.percent}%${d.conditional ? " (conditional, applied by assumption)" : ""}`);
    }
  }
  const net = exWorks * (1 - discPct / 100);

  // Freight to the line's plant
  const fr = freightFor(ext, line.plant);
  let freight = 0;
  if (src.freight_per_piece != null && src.freight_per_piece !== "") {
    freight = Number(src.freight_per_piece) || 0;
    steps.push(`Freight to ${line.plant}: + INR ${freight} per piece (line-specific, from the vendor)`);
  } else if (!fr || fr.basis === "not_stated") {
    flags.push(`Freight to ${line.plant} not stated: assumed included`);
  } else if (fr.basis === "included") {
    // nothing
  } else if (fr.basis === "extra_per_unit") {
    freight = fr.value || 0;
    steps.push(`Freight to ${line.plant}: + INR ${freight} per piece`);
  } else if (fr.basis === "extra_percent" && fr.value) {
    freight = net * (fr.value / 100);
    steps.push(`Freight to ${line.plant}: + ${fr.value}% (vendor's rate) = + INR ${r2(freight)}`);
  } else {
    freight = net * (a.freight_pct_if_extra / 100);
    steps.push(`Freight to ${line.plant} at actuals: + ${a.freight_pct_if_extra}% assumed = + INR ${r2(freight)}`);
    flags.push(`Freight to ${line.plant} is extra: estimated at ${a.freight_pct_if_extra}%`);
  }
  const landed = net + freight;
  steps.push(`Landed, ex-GST: INR ${r2(landed)} per piece`);

  if (src.offered_spec && src.offered_spec.trim() && src.offered_spec.replace(/\s/g, "") !== line.board_gsm.replace(/\s/g, "")) {
    flags.push(`Spec deviation: offered ${src.offered_spec} GSM vs RFx ${line.board_gsm}`);
  }
  const fy = history?.fy26_contract_price?.[line.id];
  if (fy && landed < fy * 0.75) flags.push(`${Math.round((1 - landed / fy) * 100)}% below last year's contract price (INR ${fy}): check before relying on it`);
  if (fy && landed > fy * 1.35) flags.push(`${Math.round((landed / fy - 1) * 100)}% above last year's contract price (INR ${fy})`);
  if (src.value_confidence === "low") flags.push("Low confidence reading the value" + (src.note ? `: ${src.note}` : ""));
  if (src.value_confidence === "medium") flags.push("Medium confidence reading the value" + (src.note ? `: ${src.note}` : ""));
  if (src.mapping_confidence !== "high" && src.mapping_confidence) flags.push(`Line match is ${src.mapping_confidence} confidence`);
  if (src.evidence_check === "not_found") flags.push("Quoted evidence not found word-for-word in the source text");

  let status = "ok";
  if (flags.some((f) => /Spec deviation/.test(f))) status = "spec";
  else if (flags.some((f) => /Low confidence|not found word|Line match is low|cannot be resolved|Unusual|below last year/.test(f))) status = "review";
  else if (flags.some((f) => /Medium confidence|Line match is medium|Inferred from last year/.test(f))) status = "review";
  if (ov?.action === "accept" || ov?.action === "correct") status = status === "spec" && ov?.action === "accept" ? "spec" : "ok";

  return { key, vendorId, lineId: line.id, status, unit_inr: r2(exWorks), net_inr: r2(net), landed_inr: r2(landed), freight_inr: r2(freight),
    currency_quoted: currency, steps, flags, raw: src, override: ov, accepted: ov?.action === "accept" || ov?.action === "correct" };
}

export function qualityVerdict(ext, vendorId, history, a, rfx = null) {
  const master = history?.vendor_master?.[vendorId] || {};
  const answers = ext?.questionnaire || [];
  const qs = rfx?.questionnaire || [];
  const mandatory = qs.length ? qs.filter((q) => q.mandatory).map((q) => q.id) : ["Q1", "Q2", "Q3", "Q7"];
  // Only insist on an ISO certificate when a mandatory question asks for one.
  const needIso = qs.length ? qs.some((q) => q.mandatory && /iso/i.test(q.text)) : true;
  const reasons = [];
  // Only answers to the mandatory questions count as "answered" (a reply to the payment question alone is not a quality answer).
  const answered = answers.filter((q) => mandatory.includes(q.qid) && q.status && q.status !== "not_answered");
  const isoDocs = (ext?.documents || []).filter((d) => /iso\s*9001/i.test(`${d.doc_type} ${d.note || ""}`) && d.valid_until);
  const isoDoc = isoDocs.sort((x, y) => (y.valid_until > x.valid_until ? 1 : -1))[0];
  const isoUntil = isoDoc?.valid_until || master.iso_9001_valid_until || null;
  const isoValid = isoUntil ? isoUntil >= a.award_date : false;

  const firm = answered.filter((q) => q.status === "meets" || q.status === "does_not_meet");
  if (answered.length === 0 || (firm.length === 0 && master.fy26_questionnaire_on_file)) {
    if (master.fy26_questionnaire_on_file) {
      reasons.push("No usable answers in this response; using last year's questionnaire on file");
      if (isoUntil) reasons.push(`ISO 9001 on file valid to ${isoUntil}`);
      return { verdict: "provisional", reasons, iso_valid_until: isoUntil, source: "fy26_on_file", answers: master.fy26_questionnaire };
    }
    return { verdict: "not_assessed", reasons: ["Questionnaire not answered"], iso_valid_until: isoUntil, source: "none" };
  }
  let fail = false, partial = false;
  for (const id of mandatory) {
    const q = answers.find((x) => x.qid === id);
    if (!q || q.status === "not_answered") { partial = true; reasons.push(`${id} not answered`); }
    else if (q.status === "does_not_meet") { fail = true; reasons.push(`${id}: ${q.answer_summary}`); }
    else if (q.status === "partial") { partial = true; reasons.push(`${id} partly met: ${q.answer_summary}`); }
  }
  if (needIso && !isoUntil) { partial = true; reasons.push("No ISO 9001 certificate validity found"); }
  else if (isoUntil && !isoValid) { fail = true; reasons.push(`ISO 9001 certificate expired on ${isoUntil}`); }
  const verdict = fail ? "not_cleared" : partial ? "not_cleared" : "cleared";
  if (verdict === "cleared") reasons.push("All mandatory questions met" + (isoUntil ? "; ISO 9001 valid to " + isoUntil : ""));
  return { verdict, reasons, iso_valid_until: isoUntil, source: "this_response" };
}

// Builds the full levelled comparison from extractions + buyer overrides.
export function buildComparison({ rfx, history, extractions, overrides = {}, assumptions = {} }) {
  const a = { ...DEFAULT_ASSUMPTIONS, ...assumptions };
  const vendors = rfx.vendors.filter((v) => extractions[v.id]);
  const cells = {};
  for (const line of rfx.lines) {
    for (const v of vendors) {
      cells[`${v.id}:${line.id}`] = normaliseCell({ line, ext: extractions[v.id], vendorId: v.id, history, overrides, a });
    }
    // outlier check against the median of the other vendors on this line
    const vals = vendors.map((v) => cells[`${v.id}:${line.id}`]).filter((c) => c.landed_inr != null);
    const sorted = vals.map((c) => c.landed_inr).sort((x, y) => x - y);
    const med = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
    for (const c of vals) {
      if (med && vals.length >= 3) {
        const ratio = c.landed_inr / med;
        if (ratio > a.outlier_ratio || ratio < 1 / a.outlier_ratio) {
          c.flags.push(`Outlier: ${ratio.toFixed(2)}x the line median (INR ${med}). Possible unit or line mix-up`);
          if (!c.accepted) c.status = "review";
        }
      }
    }
  }
  const vendorSummary = {};
  for (const v of vendors) {
    const ext = extractions[v.id];
    const vc = rfx.lines.map((l) => cells[`${v.id}:${l.id}`]);
    const priced = vc.filter((c) => c.landed_inr != null);
    vendorSummary[v.id] = {
      id: v.id, name: v.name, format: v.format,
      coverage: priced.length, lines_total: rfx.lines.length,
      open_items: vc.filter((c) => ["review", "unreadable", "unresolved", "spec"].includes(c.status) && !c.accepted).length,
      annual_landed_quoted_lines: r2(rfx.lines.reduce((s, l) => s + (cells[`${v.id}:${l.id}`].landed_inr || 0) * l.annual_qty, 0)),
      quality: qualityVerdict(ext, v.id, history, a, rfx),
      payment_days: ext?.commercial?.payment_days ?? null,
      payment_text: ext?.commercial?.payment_terms_text || null,
      lead_time_days: ext?.commercial?.lead_time_days ?? null,
      validity: ext?.commercial?.validity_text || null,
      discounts: ext?.commercial?.discounts || [],
      freight: ext?.commercial?.freight || [],
      documents: ext?.documents || [],
      issues: ext?.issues || [],
    };
  }
  return { assumptions: a, vendors: vendors.map((v) => v.id), cells, vendorSummary };
}

// Award scenarios. Every number the analyst shows in a table or chart comes from here.
export function runScenario(cmp, rfx, history, opts = {}) {
  const {
    strategy = "lowest_per_line", eligible_vendor_ids = null, quality_gate = "any", include_unverified = true, include_spec_deviations = false,
    price_basis = "landed", single_vendor_id = null, assignments = null, line_ids = null, name = null,
  } = opts;
  const allowed = new Set(cmp.vendors.filter((id) => {
    if (eligible_vendor_ids && eligible_vendor_ids.length && !eligible_vendor_ids.includes(id)) return false;
    const q = cmp.vendorSummary[id].quality.verdict;
    if (quality_gate === "cleared_only" && q !== "cleared") return false;
    if (quality_gate === "cleared_or_provisional" && !["cleared", "provisional"].includes(q)) return false;
    return true;
  }));
  const key = price_basis === "ex_works" ? "unit_inr" : "landed_inr";
  const lines = (line_ids && line_ids.length ? rfx.lines.filter((l) => line_ids.includes(l.id)) : rfx.lines);
  const out = [];
  const warnings = [];
  const specExcluded = new Set();
  for (const l of lines) {
    const all = [...allowed].map((id) => cmp.cells[`${id}:${l.id}`]).filter((c) => c && c[key] != null);
    // A lower board spec is not like for like: it stays out of awards unless the buyer includes it.
    const options = all.filter((c) => include_spec_deviations || c.status !== "spec")
      .filter((c) => include_unverified || c.status === "ok" || c.accepted);
    for (const c of all) if (c.status === "spec" && !include_spec_deviations) specExcluded.add(`${c.vendorId}:${l.id}`);
    let pick = null;
    if (strategy === "single_vendor") pick = options.find((c) => c.vendorId === single_vendor_id) || null;
    else if (strategy === "custom" && assignments) pick = options.find((c) => c.vendorId === assignments[l.id]) || null;
    else pick = options.sort((x, y) => x[key] - y[key])[0] || null;
    const base = history?.fy26_contract_price?.[l.id] ?? null;
    out.push({
      line_id: l.id, description: l.description, plant: l.plant, annual_qty: l.annual_qty,
      vendor_id: pick?.vendorId || null, vendor: pick ? rfx.vendors.find((v) => v.id === pick.vendorId).name : "NOT COVERED",
      price_inr: pick ? pick[key] : null, annual_value_inr: pick ? r2(pick[key] * l.annual_qty) : null,
      fy26_price_inr: base, change_vs_fy26_pct: pick && base ? r2((pick[key] / base - 1) * 100) : null,
      cell_status: pick?.status || null, cell_flags: pick?.flags || [],
    });
    if (pick && pick.status !== "ok" && !pick.accepted) warnings.push(`${l.id} awarded on a cell that still needs review (${pick.status}) at ${pick.vendorId}`);
  }
  const covered = out.filter((r) => r.vendor_id);
  const total = covered.reduce((s, r) => s + r.annual_value_inr, 0);
  const withBase = covered.filter((r) => r.fy26_price_inr);
  const baseline = withBase.length === covered.length ? covered.reduce((s, r) => s + r.fy26_price_inr * r.annual_qty, 0) : 0;
  const share = {};
  for (const r of covered) {
    share[r.vendor_id] ??= { vendor_id: r.vendor_id, vendor: r.vendor, lines: 0, annual_value_inr: 0 };
    share[r.vendor_id].lines++; share[r.vendor_id].annual_value_inr += r.annual_value_inr;
  }
  const by_vendor = Object.values(share).map((s) => ({ ...s, annual_value_inr: r2(s.annual_value_inr), share_pct: r2(s.annual_value_inr / total * 100),
    quality: QUALITY_LABEL[cmp.vendorSummary[s.vendor_id].quality.verdict] }));
  return {
    name: name || strategy, strategy, quality_gate, price_basis, eligible_vendors: [...allowed],
    total_annual_inr: r2(total), total_annual_cr: r2(total / 1e7),
    fy26_baseline_same_lines_inr: r2(baseline), change_vs_fy26_pct: baseline ? r2((total / baseline - 1) * 100) : null,
    lines_covered: covered.length, lines_total: lines.length,
    uncovered_lines: out.filter((r) => !r.vendor_id).map((r) => r.line_id),
    vendor_count: by_vendor.length, by_vendor, lines: out,
    warnings: [...new Set(warnings)].slice(0, 12), unverified_cells_used: warnings.length,
    include_spec_deviations, spec_offers_excluded: [...specExcluded],
    assumptions: cmp.assumptions,
  };
}

// Weighted evaluation using the RFx's own criteria (default 60% landed cost, 25% quality, 15% delivery).
// Every rule is fixed and printed with the result, so the ranking can be argued with.
export const SCORE_RULES = {
  cost: "Landed price (freight included, estimated where the vendor says extra; conditional discounts only if that assumption is on) on the basket of lines every scored vendor priced like for like (no spec deviations, no missing). Cheapest basket = 100; others = cheapest / theirs x 100.",
  quality: "Cleared = 100, provisional (last year's answers) = 60, not cleared = 30, not assessed = 0.",
  delivery: "Lead time 10 days or less = 100, minus 10 points per extra day; not stated = 50. Coverage below 30 lines loses 3 points per missing line.",
};
export function scoreVendors(cmp, rfx, opts = {}) {
  const w = { cost: 60, quality: 25, delivery: 15, ...(opts.weights || {}) };
  const ids = (opts.vendor_ids && opts.vendor_ids.length ? opts.vendor_ids : cmp.vendors).filter((v) => cmp.vendors.includes(v));
  const ok = (c) => c && c.landed_inr != null && c.status !== "spec" && c.status !== "excluded";
  const basket = rfx.lines.filter((l) => ids.every((v) => ok(cmp.cells[`${v}:${l.id}`])));
  const value = Object.fromEntries(ids.map((v) => [v, basket.reduce((s, l) => s + cmp.cells[`${v}:${l.id}`].landed_inr * l.annual_qty, 0)]));
  const best = Math.min(...Object.values(value));
  const qmap = { cleared: 100, provisional: 60, not_cleared: 30, not_assessed: 0 };
  const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const rows = ids.map((v) => {
    const s = cmp.vendorSummary[v];
    const cost = basket.length ? r2((best / value[v]) * 100) : null;
    const quality = qmap[s.quality.verdict];
    const lt = s.lead_time_days;
    const delivery = r2(Math.max(0, (lt == null ? 50 : lt <= 10 ? 100 : 100 - 10 * (lt - 10)) - 3 * (s.lines_total - s.coverage)));
    const score = r2(((cost ?? 0) * w.cost + quality * w.quality + delivery * w.delivery) / total);
    return { vendor_id: v, vendor: s.name, cost_score: cost, quality_score: quality, delivery_score: delivery, weighted_score: score,
      basket_value_lakh: r2(value[v] / 1e5), quality: QUALITY_LABEL[s.quality.verdict], lead_time_days: lt, lines_priced: s.coverage, open_review_items: s.open_items };
  }).sort((a, b) => b.weighted_score - a.weighted_score).map((r, i) => ({ rank: i + 1, ...r }));
  return { weights: w, rules: SCORE_RULES, basket_lines: basket.length, basket_line_ids: basket.map((l) => l.id), rows,
    note: basket.length < rfx.lines.length ? `Cost is compared on the ${basket.length} lines every scored vendor priced like for like.` : "Cost is compared on all lines." };
}
