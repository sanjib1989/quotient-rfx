// 12-month cost of an award under each vendor's price-hold terms. Deterministic.
// A quote is a price for today; a rate contract buys twelve months. This module replays the
// contract month by month under paper-price and exchange-rate paths and each vendor's clause.
import { shouldCost, DEFAULT_SC } from "./shouldcost.js";

// Market cases: where the kraft paper index and USD/INR end up, and how they get there.
export const MARKET_CASES = [
  { id: "flat", name: "Paper flat", paper: [0, 0], fx: 88, note: "Kraft index and rupee unchanged all year" },
  { id: "rise", name: "Paper +10%", paper: [0, 10], fx: 90, note: "Kraft rises steadily to +10% by December; rupee 90" },
  { id: "spike", name: "Paper spike +25%", paper: [25, 25], fx: 92, note: "Kraft jumps 25% by June and stays; rupee 92" },
  { id: "fall", name: "Paper -10%", paper: [0, -10], fx: 86, note: "Kraft eases to -10% by December; rupee 86" },
];

// The clause we recommend writing into the contract: firm 3 months, then a quarterly,
// two-way index adjustment on the paper share only.
export const RECOMMENDED_RULE = { firm_months: 3, pass_through: "symmetric_index", threshold_pct: 0, fx_linked: false, weight_tolerance_pct: 0 };

// Index level (1 = today) in month m (0 = January). "spike" reaches its level by June, others ramp to December.
function paperIndex(c, m) {
  const [mid, end] = c.paper;
  if (c.id === "spike") return 1 + (Math.min(m, 5) / 5) * (mid / 100);
  return 1 + (m / 11) * (end / 100);
}
const fxAt = (c, m, fx0) => fx0 + (m / 11) * (c.fx - fx0);

// Price of one line in month m under a vendor's rule. Reviews happen at quarter starts after the firm period.
function priceAt(base, paperShare, rule, c, m, fx0) {
  let p = base;
  const firm = Math.max(0, Math.min(12, Number(rule.firm_months ?? 0)));
  if (m >= firm) {
    const reviewMonth = Math.max(firm, m - (m % 3));      // last quarterly review at or before m
    const idx = paperIndex(c, reviewMonth);
    const move = idx - 1;
    const pt = rule.pass_through || "not_stated";
    if (pt === "symmetric_index") p = base * (1 + paperShare * move);
    else if (pt === "threshold") p = Math.abs(move * 100) > (rule.threshold_pct || 0) ? base * (1 + paperShare * move) : base;
    else if (pt === "upward_only" || pt === "discretionary" || pt === "not_stated") p = base * (1 + paperShare * Math.max(0, move));
    // "none": firm for the whole year
  }
  if (rule.fx_linked) p = p * (fxAt(c, m, fx0) / fx0);
  if (rule.weight_tolerance_pct) p = p * (1 + (c.id === "flat" ? 0 : rule.weight_tolerance_pct / 100) * (c.id === "fall" ? 0 : 1));
  return p;
}

// awardLines: [{ line_id, vendor_id, price_inr, annual_qty }] from runScenario. rules: { V1: {...}, ... }.
export function contractTermCost(awardLines, rfx, rules, { fx0 = 88, scParams = DEFAULT_SC, ruleOverride = null } = {}) {
  const lines = awardLines.filter((x) => x.vendor_id && x.price_inr != null);
  const shareOf = {};
  for (const l of rfx.lines) {
    const sc = shouldCost(l, scParams);
    shareOf[l.id] = sc && sc.total ? Math.min(0.9, sc.parts.paper / sc.total) : 0.7;
  }
  const today = lines.reduce((s, x) => s + x.price_inr * x.annual_qty, 0);
  const cases = MARKET_CASES.map((c) => {
    let total = 0;
    const byVendor = {};
    for (const x of lines) {
      const rule = ruleOverride || rules?.[x.vendor_id] || { pass_through: "not_stated", firm_months: 0 };
      let lineTotal = 0;
      for (let m = 0; m < 12; m++) lineTotal += priceAt(x.price_inr, shareOf[x.line_id] ?? 0.7, rule, c, m, fx0) * (x.annual_qty / 12);
      total += lineTotal;
      byVendor[x.vendor_id] = (byVendor[x.vendor_id] || 0) + lineTotal - x.price_inr * x.annual_qty;
    }
    return { id: c.id, name: c.name, note: c.note, total_inr: Math.round(total), vs_quote_inr: Math.round(total - today),
      vs_quote_pct: today ? Math.round(((total / today) - 1) * 1000) / 10 : 0,
      drift_by_vendor: Object.fromEntries(Object.entries(byVendor).map(([k, v]) => [k, Math.round(v)])) };
  });
  const worst = cases.reduce((a, b) => (b.total_inr > a.total_inr ? b : a));
  const avg = Math.round(cases.reduce((s, c) => s + c.total_inr, 0) / cases.length);
  return { quote_total_inr: Math.round(today), cases, worst_case: { id: worst.id, name: worst.name, total_inr: worst.total_inr, vs_quote_inr: worst.vs_quote_inr },
    average_of_cases_inr: avg, lines: lines.length };
}

// Plain-language label for a rule, for tables.
export function ruleLabel(r) {
  if (!r) return "Not read yet";
  const firm = r.firm_months == null ? "no firm period stated" : r.firm_months === 0 ? "not firm from January" : r.firm_months >= 12 ? "firm all year" : `firm ${r.firm_months} month${r.firm_months === 1 ? "" : "s"}`;
  const pt = { none: "no changes", symmetric_index: "two-way index", threshold: `moves beyond ±${r.threshold_pct || 0}%`, upward_only: "increases only", discretionary: "vendor may revise", not_stated: "silent, assume increases pass" }[r.pass_through] || r.pass_through;
  return [firm, pt, r.fx_linked ? "rupee/dollar risk on you" : "", r.weight_tolerance_pct ? `billed weight ±${r.weight_tolerance_pct}%` : ""].filter(Boolean).join(" · ");
}
