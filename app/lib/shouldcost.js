// Should-cost for corrugated packaging and negotiation targets. Deterministic and editable:
// the buyer can argue with every input, and the negotiation brief only quotes numbers from here.

export const DEFAULT_SC = {
  kraft_inr_per_kg: 30,          // kraft paper price (base grade), the main cost driver
  grade_premium: { 3: 0, 5: 2, 7: 4 }, // stronger liners for heavier boards, INR/kg on top
  wastage_pct: 8,                // trim and setup waste on paper
  conversion_inr_per_kg: 7,      // corrugation, power, adhesive, labour
  diecut_extra_pct: 8,           // die-cutting on trays
  print_inr: { plain: 0, one: 0.8, two: 1.6 }, // flexo printing per piece
  margin_pct: 8,                 // converter margin
  freight_pct: 3,                // delivery to plant
};

const r2 = (x) => Math.round(x * 100) / 100;

export function shouldCost(line, p = DEFAULT_SC) {
  const w = line.spec_weight_kg;
  if (!w) return null;
  const kraft = p.kraft_inr_per_kg + (p.grade_premium?.[line.ply] ?? 0);
  const paper = w * kraft * (1 + p.wastage_pct / 100);
  const conversion = w * p.conversion_inr_per_kg * (/die/i.test(line.type || "") ? 1 + p.diecut_extra_pct / 100 : 1);
  const pr = String(line.printing || "").toLowerCase();
  const print = /2\s*colou?r|two/.test(pr) ? p.print_inr.two : /1\s*colou?r|one/.test(pr) ? p.print_inr.one : p.print_inr.plain;
  const sub = paper + conversion + print;
  const margin = sub * (p.margin_pct / 100);
  const freight = (sub + margin) * (p.freight_pct / 100);
  const total = sub + margin + freight;
  return { total: r2(total), parts: { paper: r2(paper), conversion: r2(conversion), print: r2(print), margin: r2(margin), freight: r2(freight) },
    basis: `${w} kg x (INR ${kraft}/kg kraft + ${p.wastage_pct}% waste) + INR ${p.conversion_inr_per_kg}/kg conversion + print ${print} + ${p.margin_pct}% margin + ${p.freight_pct}% freight` };
}

const likeForLike = (c) => c && c.landed_inr != null && !["spec", "excluded", "unreadable", "unresolved"].includes(c.status);

// Per vendor: where their price sits against should-cost and the best rival like-for-like bid,
// and a target per line = the higher of should-cost and the best rival bid (never below cost).
export function negotiationTargets(cmp, rfx, vendorId, p = DEFAULT_SC) {
  const rows = [];
  for (const l of rfx.lines) {
    const c = cmp.cells[`${vendorId}:${l.id}`];
    if (!likeForLike(c)) continue;
    const sc = shouldCost(l, p);
    const rivals = cmp.vendors.filter((v) => v !== vendorId).map((v) => cmp.cells[`${v}:${l.id}`]).filter(likeForLike).map((x) => x.landed_inr);
    const bestRival = rivals.length ? Math.min(...rivals) : null;
    const floor = sc ? sc.total : null;
    let target = c.landed_inr;
    const candidates = [bestRival, floor].filter((x) => x != null);
    if (candidates.length) target = Math.min(c.landed_inr, Math.max(...candidates));
    const ask = c.landed_inr - target;
    rows.push({
      line_id: l.id, description: l.description, annual_qty: l.annual_qty,
      price_inr: c.landed_inr, should_cost_inr: floor, vs_should_cost_pct: floor ? r2((c.landed_inr / floor - 1) * 100) : null,
      best_rival_inr: bestRival, rank: 1 + rivals.filter((x) => x < c.landed_inr).length,
      target_inr: r2(target), ask_pct: c.landed_inr ? r2((ask / c.landed_inr) * 100) : 0, annual_opportunity_inr: r2(ask * l.annual_qty),
      below_cost: floor ? c.landed_inr < floor * 0.9 : false, status: c.status,
    });
  }
  const priced = rows.reduce((s, r) => s + r.price_inr * r.annual_qty, 0);
  const sc = rows.reduce((s, r) => s + (r.should_cost_inr || 0) * r.annual_qty, 0);
  const opp = rows.reduce((s, r) => s + r.annual_opportunity_inr, 0);
  return {
    vendor_id: vendorId, lines: rows.sort((a, b) => b.annual_opportunity_inr - a.annual_opportunity_inr),
    lines_priced_like_for_like: rows.length, annual_value_inr: r2(priced), should_cost_value_inr: r2(sc),
    vs_should_cost_pct: sc ? r2((priced / sc - 1) * 100) : null, annual_opportunity_inr: r2(opp),
    opportunity_pct: priced ? r2((opp / priced) * 100) : 0,
    lines_below_cost: rows.filter((r) => r.below_cost).map((r) => r.line_id),
    lines_ranked_first: rows.filter((r) => r.rank === 1).length,
  };
}
