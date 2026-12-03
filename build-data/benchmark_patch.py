"""UI patch (2026-12-03) after looking at how sourcing suites present bid analysis:
event header on every page, rank/% vs lowest and vendor totals in the grid, and a
side-by-side scenario comparison on the award page."""
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
js = (APP / "app.js").read_text()
html = (APP / "index.html").read_text()
css = (APP / "styles.css").read_text()


def rep(s, a, b):
    assert a in s, a[:90]
    return s.replace(a, b, 1)


# ---------- 1. event header strip
html = rep(html, '<div id="topright" class="row"></div></div>', '<div id="topright" class="row"></div></div>\n    <div class="evbar" id="evbar"></div>')
js = rep(js, "function render() {\n  renderSwitch();", '''function renderEventBar() {
  const el = $("#evbar"); if (!el || !RFX) return;
  const vs = rfxWithUploads().vendors;
  const read = vs.filter((v) => S.extractions[v.id]).length;
  const open = openKeys().length;
  const stage = !read ? ["", "Awaiting responses"] : open ? ["warn", "Evaluating"] : ["ok", "Ready to award"];
  const due = RFX.due ? new Date(RFX.due).toString() !== "Invalid Date" ? new Date(RFX.due).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : RFX.due : "Not set";
  const spend = isDemo() ? RFX.lines.reduce((s, l) => s + (HISTORY.fy26_contract_price[l.id] || 0) * l.annual_qty, 0) : null;
  el.innerHTML = `<div class="ev-id"><span class="ev-code">${esc(RFX.id)}</span><span class="ev-title">${esc(RFX.title)}</span></div>
    <div class="ev-facts">
      <div><span>Stage</span><span class="pill ${stage[0]}">${stage[1]}</span></div>
      <div><span>Due</span><b>${esc(due)}</b></div>
      <div><span>Lines</span><b>${RFX.lines.length}</b></div>
      <div><span>Responses read</span><b>${read} / ${vs.length}</b></div>
      ${spend ? `<div><span>Last year's spend</span><b>${crore(spend)}</b></div>` : ""}
      <div><span>Open review items</span><b class="${open ? "warn-t" : ""}">${read ? open : "–"}</b></div>
    </div>`;
}
function render() {
  renderSwitch();''')
js = rep(js, "  closeDrawer();\n  ({ rfx: renderRfx,", "  closeDrawer();\n  renderEventBar();\n  ({ rfx: renderRfx,")

# ---------- 2. grid: rank, % vs lowest, vendor totals
old = js[js.index("function matrixRow(l, vids) {"):js.index("// cell drawer")]
js = js.replace(old, '''function matrixRow(l, vids) {
  const cells = vids.map((v) => CMP.cells[`${v}:${l.id}`]);
  const priced = cells.filter((c) => c.landed_inr != null && c.status !== "excluded" && c.status !== "spec");
  const min = priced.length ? Math.min(...priced.map((c) => c.landed_inr)) : null;
  return `<tr><td class="stick"><span class="lid">${l.id}</span> ${esc(l.description)}<div class="tiny muted">${l.ply}-ply · ${esc(l.dimensions)} · ${l.plant}</div></td><td class="num small">${l.annual_qty.toLocaleString("en-IN")}</td><td class="num small muted">${inr(HISTORY.fy26_contract_price[l.id])}</td>
    ${cells.map((c) => {
      const st = c.accepted && c.status !== "spec" ? "ok" : c.status;
      const how = c.landed_inr != null ? (c.currency_quoted === "USD" ? "from USD" : c.raw?.basis === "derived_from_rate_per_kg" ? "from ₹/kg" : c.raw?.basis === "reference_to_previous_rates" ? "last year's" : c.raw?.price_unit === "per_100" ? "from /100" : c.raw?.gst_treatment === "included" ? "GST removed" : "") : (STATUS[c.status]?.[1] || "");
      const isL1 = c.landed_inr != null && c.landed_inr === min && priced.length > 1 && c.status !== "spec";
      const delta = c.landed_inr != null && min && !isL1 ? `+${Math.round((c.landed_inr / min - 1) * 100)}%` : isL1 ? "Lowest" : "";
      const sub = [delta, how].filter(Boolean).join(" · ");
      return `<td class="cell ${isL1 ? "l1" : ""} ${c.landed_inr == null ? "missing" : ""}" data-k="${c.key}" title="${esc(STATUS[st]?.[1] || "")}"><span class="st ${st}"></span><span class="v">${c.landed_inr != null ? inr(c.landed_inr) : "—"}</span><span class="sub">${esc(sub)}</span></td>`;
    }).join("")}</tr>`;
}

function matrixFoot(vids) {
  // Totals on the lines every vendor priced like for like, so the column totals are comparable.
  const common = RFX.lines.filter((l) => vids.every((v) => { const c = CMP.cells[`${v}:${l.id}`]; return c.landed_inr != null && c.status !== "spec" && c.status !== "excluded"; }));
  const tot = vids.map((v) => common.reduce((s, l) => s + CMP.cells[`${v}:${l.id}`].landed_inr * l.annual_qty, 0));
  const best = Math.min(...tot);
  const base = common.reduce((s, l) => s + (HISTORY.fy26_contract_price[l.id] || 0) * l.annual_qty, 0);
  const order = [...tot].sort((a, b) => a - b);
  return `<tfoot>
    <tr><td class="stick"><b>Annual value, like-for-like basket</b><div class="tiny muted">${common.length} lines every vendor priced at RFx spec</div></td><td></td><td class="num small muted">${base ? lakh(base) : "–"}</td>
      ${tot.map((t) => `<td class="num ${t === best ? "l1t" : ""}"><b>${lakh(t)}</b><span class="sub">${t === best ? "Rank 1" : `Rank ${order.indexOf(t) + 1} · +${Math.round((t / best - 1) * 100)}%`}</span></td>`).join("")}</tr>
    <tr><td class="stick">Lines priced</td><td></td><td></td>${vids.map((v) => `<td class="num">${CMP.vendorSummary[v].coverage} / ${RFX.lines.length}</td>`).join("")}</tr>
    <tr><td class="stick">Quality</td><td></td><td></td>${vids.map((v) => `<td class="num">${qPill(CMP.vendorSummary[v].quality.verdict)}</td>`).join("")}</tr>
  </tfoot>`;
}

''')
js = rep(js, '<tbody>${lines.map((l) => matrixRow(l, vids)).join("")}</tbody></table></div></div>', '<tbody>${lines.map((l) => matrixRow(l, vids)).join("")}</tbody>${matrixFoot(vids)}</table></div></div>')

# ---------- 3. award: side-by-side scenario comparison
js = rep(js, '''  <div class="card" style="margin-top:14px"><h3>Can I defend this award?''', '''  ${scenarioCompare(cmp, sel)}
  <div class="card" style="margin-top:14px"><h3>Can I defend this award?''')
js = rep(js, "const PRESETS = {", '''function scenarioCompare(cmp, sel) {
  const rows = [...Object.entries(PRESETS).map(([k, v]) => [k, v]), ...cmp.vendors.map((v) => [`single:${v}`, { name: `Single vendor: ${shortName(v)}`, strategy: "single_vendor", single_vendor_id: v }])];
  const res = rows.map(([k, o]) => [k, runScenario(cmp, rfxWithUploads(), HISTORY, { ...o, include_spec_deviations: !!S.award.include_spec })]);
  const ok = res.filter(([, r]) => r.lines_covered > 0);
  const best = Math.min(...ok.filter(([, r]) => r.lines_covered === r.lines_total).map(([, r]) => r.total_annual_inr));
  return `<div class="card" style="margin-top:14px"><div class="row"><h3 style="margin:0">Scenarios side by side</h3><span class="muted small">Click a row to open it below.</span></div>
    <table class="t scen" style="margin-top:8px"><thead><tr><th>Scenario</th><th class="num">Annual value</th><th class="num">vs last year</th><th class="num">Lines covered</th><th>Split</th><th class="num">Unverified prices used</th><th>Quality of awarded vendors</th></tr></thead><tbody>
    ${res.map(([k, r]) => { const bad = r.by_vendor.filter((b) => cmp.vendorSummary[b.vendor_id].quality.verdict !== "cleared").length; return `<tr data-scen="${k}" class="${k === sel ? "on" : ""}"><td><b>${esc(r.name)}</b></td>
      <td class="num">${r.lines_covered ? crore(r.total_annual_inr) : "–"}${r.total_annual_inr === best ? ' <span class="pill ok">Lowest full award</span>' : ""}</td><td class="num">${pct(r.change_vs_fy26_pct)}</td>
      <td class="num ${r.lines_covered < r.lines_total ? "warn-t" : ""}">${r.lines_covered} / ${r.lines_total}</td>
      <td class="small">${r.by_vendor.map((b) => `${esc(shortName(b.vendor_id))} ${Math.round(b.share_pct)}%`).join(", ") || "–"}</td>
      <td class="num ${r.unverified_cells_used ? "warn-t" : ""}">${r.unverified_cells_used}</td>
      <td>${!r.lines_covered ? "–" : bad ? `<span class="pill warn">${bad} not cleared</span>` : '<span class="pill ok">All cleared</span>'}</td></tr>`; }).join("")}
    </tbody></table></div>`;
}
const PRESETS = {''')
js = rep(js, '''  $("#psel").addEventListener("change",''', '''  document.querySelectorAll("tr[data-scen]").forEach((tr) => tr.addEventListener("click", () => { S.award = { ...S.award, preset: tr.dataset.scen }; save(); renderAward(); document.querySelector(".scen")?.closest(".card")?.nextElementSibling?.scrollIntoView({ behavior: "smooth", block: "start" }); }));
  $("#psel").addEventListener("change",''')

css += '''
/* sourcing-event header */
.evbar { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; padding: 10px 28px; background: #fff; border-bottom: 1px solid var(--line); }
.evbar:empty { display: none; }
.ev-id { display: flex; flex-direction: column; min-width: 0; }
.ev-code { font-size: 11.5px; font-weight: 600; color: var(--ink-3); letter-spacing: .3px; }
.ev-title { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 420px; }
.ev-facts { display: flex; gap: 22px; flex-wrap: wrap; margin-left: auto; }
.ev-facts > div { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.ev-facts > div > span:first-child { font-size: 11px; color: var(--ink-3); text-transform: uppercase; letter-spacing: .3px; }
.warn-t { color: var(--warn); }
/* grid: lowest bid tint, totals */
.matrix td.cell.l1 { background: #f1faf4; }
.matrix tfoot td { border-top: 1px solid var(--line); background: #fafbfc; font-size: 13px; vertical-align: middle; }
.matrix tfoot tr:first-child td { border-top: 2px solid #d5d9e2; }
.matrix tfoot td.stick { background: #fafbfc; }
.matrix tfoot .sub { display: block; font-size: 11px; color: var(--ink-3); }
.matrix tfoot td.l1t b { color: var(--ok); }
/* scenario table */
.scen tbody tr { cursor: pointer; }
.scen tbody tr:hover td { background: #f6f7fb; }
.scen tbody tr.on td { background: var(--brand-2); }
.scen tbody tr.on td:first-child { box-shadow: inset 3px 0 0 var(--brand); }
@media (max-width: 1000px) { .evbar { padding: 10px 14px; } .ev-facts { margin-left: 0; gap: 14px; } }
'''

(APP / "app.js").write_text(js)
(APP / "index.html").write_text(html)
(APP / "styles.css").write_text(css)
print("ok")
