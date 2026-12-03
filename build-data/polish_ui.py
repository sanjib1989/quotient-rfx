"""One-off UI polish pass on app/app.js and app/styles.css (see chat, 2026-12-03)."""
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
js = (APP / "app.js").read_text()
css = (APP / "styles.css").read_text()


def rep(s, a, b, count=1):
    assert a in s, a[:80]
    return s.replace(a, b, count)


# ---------- helpers: friendly labels, icons instead of emoji
js = rep(js, "const pct = (x) =>",
 '''const FIELD = { price_basis: "Price basis", payment: "Payment", validity: "Validity", quality: "Quality", evaluation: "Evaluation", delivery: "Delivery", response_format: "Response format",
  due_date: "Due date", issue_date: "Issue date", contract_period: "Contract period", currency: "Currency", category: "Category", plants: "Plants" };
const fieldLabel = (k) => FIELD[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, " ");
const ICON = { ok: '<span class="ic ok" aria-label="OK">&#10003;</span>', warn: '<span class="ic warn" aria-label="Open">!</span>' };
const aiNote = (t) => `<div class="ainote"><span class="ailabel">AI</span>${esc(t)}</div>`;
const pct = (x) =>''')
js = js.replace('${esc(k.replace("_", " "))}', '${esc(fieldLabel(k))}')

# copilot gaps + errors
js = rep(js, '`<div class="gap">⚠️ ${esc(g)}</div>`', '`<div class="gap">${ICON.warn} ${esc(g)}</div>`')
js = rep(js, 'content: "⚠️ " + e.message', 'content: "**Something went wrong:** " + e.message')
js = rep(js, '`<div class="msg bot">⚠️ ${esc(t.err)}</div>`', '`<div class="msg bot err"><b>Something went wrong.</b> ${esc(t.err)}</div>`')
js = rep(js, '`<div class="change">✓ ${m.changes.map(esc).join(" · ")}</div>`', '`<div class="change">Changed: ${m.changes.map(esc).join(" · ")}</div>`')
# responses
js = rep(js, '>📎 ${esc(f)}</span>', '>${esc(f)}</span>')
js = rep(js, '${ext ? `<div class="small" style="margin-top:8px;color:var(--ink-2)">🤖 ${esc(ext.summary)}</div>` : ""}', '${ext ? aiNote(ext.summary) : ""}')
# drawer
js = rep(js, '${raw.note ? `<div class="small" style="margin-bottom:12px">🤖 <i>${esc(raw.note)}</i></div>` : ""}', '${raw.note ? aiNote(raw.note) : ""}')
js = rep(js, "'<span class=\"pill ok\">✓ Found word for word in the source</span>'", "'<span class=\"pill ok\">Found word for word in the source</span>'")
js = rep(js, '${S.clarify[key] ? "✓ In vendor clarification" : "Ask vendor"}', '${S.clarify[key] ? "Added to clarifications" : "Ask vendor"}')
js = rep(js, '<span class="muted small">landed, ex-GST, per ${line.uom}</span>', '<span class="muted small">per ${line.uom}, landed, ex-GST</span>')
js = rep(js, '`<div class="small muted" style="margin:10px 0">Read with ${esc(raw.value_confidence || "?")} confidence; line match ${esc(raw.mapping_confidence || "?")} confidence.</div>`'
         if False else '<div class="small muted" style="margin:10px 0">Read with ${esc(raw.value_confidence || "?")} confidence; line match ${esc(raw.mapping_confidence || "?")} confidence.</div>',
         '<div class="small muted" style="margin:10px 0">Reading confidence: <b>${esc(raw.value_confidence || "unknown")}</b> · Line match: <b>${esc(raw.mapping_confidence || "unknown")}</b></div>')

# ---------- upload: in-page form instead of browser prompts
js = rep(js, '''    <div class="drop" id="drop">Drop files here or <label class="btn sm" style="margin-left:6px">choose files<input type="file" id="upfile" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.docx,.eml,.txt"></label></div></div>`;''',
'''    ${pendingUpload ? uploadForm() : `<div class="drop" id="drop">Drop files here or <label class="btn sm" style="margin-left:6px">choose files<input type="file" id="upfile" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.docx,.eml,.txt"></label></div>`}</div>`;''')
js = rep(js, '''  const drop = $("#drop");
  drop.addEventListener("dragover",''', '''  if (pendingUpload) { wireUploadForm(); return; }
  const drop = $("#drop");
  drop.addEventListener("dragover",''')
old_upload = js[js.index("async function handleUpload(files) {"):js.index("// ------------------------------------------------------------------ 3. Compare")]
js = js.replace(old_upload, '''let pendingUpload = null; // files picked, waiting for "who sent this?"
function handleUpload(files) {
  if (!files.length) return;
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > 4e6) return toast("Files are over 4 MB in total");
  pendingUpload = files; renderResponses();
}
function uploadForm() {
  const kb = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB";
  return `<div class="upform">
    <div class="small"><b>${pendingUpload.length} file${pendingUpload.length > 1 ? "s" : ""} ready:</b> ${pendingUpload.map((f) => `<span class="att">${esc(f.name)} <span class="muted">${kb(f.size)}</span></span>`).join("")}</div>
    <div class="row" style="margin-top:12px;align-items:flex-end">
      <label class="field"><span>Who sent this?</span><select id="up-who"><option value="new">A new vendor</option>${RFX.vendors.map((v) => `<option value="${v.id}">Replaces ${esc(v.name)}'s response</option>`).join("")}</select></label>
      <label class="field" id="up-name-wrap"><span>Vendor name</span><input id="up-name" placeholder="e.g. Sai Kraft Packaging"></label>
      <button class="btn primary" id="up-go">Read with AI</button><button class="btn" id="up-cancel">Cancel</button>
    </div>
    <div class="tiny muted" style="margin-top:8px">Read live against the same 30 lines, usually in 15 to 45 seconds.</div></div>`;
}
function wireUploadForm() {
  const who = $("#up-who"), wrap = $("#up-name-wrap");
  who.addEventListener("change", () => { wrap.style.display = who.value === "new" ? "" : "none"; });
  $("#up-cancel").addEventListener("click", () => { pendingUpload = null; renderResponses(); });
  $("#up-go").addEventListener("click", async () => {
    const files = pendingUpload;
    let vid = who.value;
    if (vid === "new") {
      const name = $("#up-name").value.trim();
      if (!name) { $("#up-name").focus(); return toast("Add the vendor's name"); }
      vid = "V" + (5 + S.uploads.length + 1);
      S.uploads.push({ id: vid, name, city: "", format: "Uploaded file" }); save();
    }
    pendingUpload = null;
    const uploads = await Promise.all(files.map((f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res({ name: f.name, data_b64: String(r.result).split(",")[1] }); r.readAsDataURL(f); })));
    S.files[vid] = files.map((f) => ({ name: f.name, kind: "upload", text: null }));
    render();
    readVendor(vid, uploads);
  });
}

''')

# ---------- compare: compact header, grid first, vendor summary as a slim table below
start = js.index('  $("#page").innerHTML = `\n  ${open.length ? `<div class="banner warn"')
end = js.index('  $("#rev")?.addEventListener("click", () => openCell(open[0]));')
js = js[:start] + '''  $("#page").innerHTML = `
  <div class="cmpbar">
    ${open.length ? `<div class="banner warn"><div style="flex:1"><b>${open.length} prices need a human look before an award.</b> Everything else was read with high confidence and checked against the source.</div><button class="btn primary" id="rev">Review next</button></div>`
      : `<div class="banner ok"><div style="flex:1"><b>Every price is verified or confirmed by you.</b></div></div>`}
    <div class="assump card">
      <b>Assumptions</b>
      <label>USD/INR <input type="number" step="0.25" id="a-fx" value="${a.fx_usd_inr}"></label>
      <label>Freight when "extra" <input type="number" step="0.5" id="a-fr" value="${a.freight_pct_if_extra}"> %</label>
      <label><input type="checkbox" id="a-cd" ${a.apply_conditional_discounts ? "checked" : ""}> Apply conditional discounts</label>
    </div>
  </div>
  <div class="card" style="margin-top:14px">
    <div class="row" style="margin-bottom:10px"><h3 style="margin:0">Price per piece, ex-GST, landed at the plant</h3><span style="flex:1"></span>
      <div class="legend"><span><i class="st ok"></i>Verified</span><span><i class="st review"></i>Needs review</span><span><i class="st spec"></i>Lower spec</span><span><i class="st unreadable"></i>Unreadable</span><span><i class="st missing"></i>Not quoted</span><span style="color:var(--ok);font-weight:700">Lowest</span></div>
      <select id="flt" class="btn sm"><option value="all">All 30 lines</option><option value="open" ${cmpFilter === "open" ? "selected" : ""}>Lines with open items</option><option value="nok" ${cmpFilter === "nok" ? "selected" : ""}>Lines with any flag</option></select></div>
    <div class="scroll matrix-wrap"><table class="t matrix"><thead><tr><th class="stick">Line</th><th class="num">Qty / yr</th><th class="num">Last year</th>${vids.map((v) => `<th class="num" title="${esc(vendorName(v))}">${esc(shortName(v))}</th>`).join("")}</tr></thead>
    <tbody>${lines.map((l) => matrixRow(l, vids)).join("")}</tbody></table></div></div>
  <div class="card"><h3>Vendors</h3><table class="t vtable"><thead><tr><th>Vendor</th><th>Sent</th><th class="num">Lines priced</th><th>Quality</th><th class="num">Payment</th><th class="num">Lead time</th><th>Discount</th><th class="num">To review</th></tr></thead>
    <tbody>${vids.map((v) => vendorRow(v)).join("")}</tbody></table></div>`;
''' + js[end:]
old_card = js[js.index("function vendorCard(v) {"):js.index("function matrixRow(l, vids) {")]
js = js.replace(old_card, '''function vendorRow(v) {
  const s = CMP.vendorSummary[v];
  return `<tr><td><b>${esc(s.name)}</b></td><td class="small muted">${esc(s.format || "")}</td><td class="num">${s.coverage} / ${s.lines_total}</td>
    <td><details class="why"><summary>${qPill(s.quality.verdict)}</summary><ul>${s.quality.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></details></td>
    <td class="num">${s.payment_days != null ? s.payment_days + " days" : '<span class="muted">Not stated</span>'}</td>
    <td class="num">${s.lead_time_days != null ? s.lead_time_days + " days" : '<span class="muted">Not stated</span>'}</td>
    <td class="small">${s.discounts.length ? s.discounts.map((d) => `${d.percent ?? "?"}%${d.conditional ? " if " + esc(d.condition) : ""}`).join("; ") : '<span class="muted">None</span>'}</td>
    <td class="num">${s.open_items ? `<span class="pill warn">${s.open_items}</span>` : '<span class="pill ok">0</span>'}</td></tr>`;
}

''')
# matrix row: sticky line cell holding id + item
js = rep(js, '''  return `<tr><td>${l.id}</td><td>${esc(l.description)}<div class="tiny muted">${l.ply}-ply · ${esc(l.dimensions)}</div></td><td class="small">${l.plant}</td><td class="num small">${l.annual_qty.toLocaleString("en-IN")}</td>''',
 '''  return `<tr><td class="stick"><span class="lid">${l.id}</span> ${esc(l.description)}<div class="tiny muted">${l.ply}-ply · ${esc(l.dimensions)} · ${l.plant}</div></td><td class="num small">${l.annual_qty.toLocaleString("en-IN")}</td>''')

# ---------- analyst blocks: no internal ids in the header, cleaner tables
js = rep(js, '''"Computed · " + esc(b.source) + (b.source_label ? " · " + esc(b.source_label) : "")''',
 '''"Computed" + (b.source_label && b.source_label !== b.source_kind ? ": " + esc(b.source_label) : "")''')
js = rep(js, '<span class="pill ${b.source === "analyst" ? "warn" : "brand"} src-tag">', '<span class="pill ${b.source === "analyst" ? "warn" : "brand"} src-tag" title="${b.source === "analyst" ? "" : "Tool result " + esc(b.source)}">')
js = rep(js, "function tableHtml(b) {\n", '''function tableHtml(b) {
  // Hide raw id columns when a readable name column is there too.
  const hide = new Set(b.columns.map((c, k) => (c === "vendor_id" && b.columns.includes("vendor")) ? k : -1).filter((k) => k >= 0));
  if (hide.size) b = { ...b, columns: b.columns.filter((_, k) => !hide.has(k)), data: b.data.map((r) => r.filter((_, k) => !hide.has(k))) };
''')
js = rep(js, '''const fmtCell = (v, col) => v == null ? "–" : typeof v === "number" ? (/pct/.test(col) ? v.toFixed(1) + "%"''',
 '''const fmtCell = (v, col) => v == null ? "–" : typeof v === "number" ? (/_score$/.test(col) ? Math.round(v) : /share_pct/.test(col) ? Math.round(v) + "%" : /pct/.test(col) ? v.toFixed(1) + "%"''')
js = js.replace('vendor_id: "Vendor id"', 'vendor_id: "Vendor"')

# ---------- award page: rounding, names, icons
js = rep(js, '`<div class="gap">${ok ? "✅" : "⚠️"} ${t}</div>`', '`<div class="gap">${ok ? ICON.ok : ICON.warn} ${t}</div>`')
js = rep(js, 'r.spec_offers_excluded.map((k) => k.replace(":", " "))', 'r.spec_offers_excluded.map((k) => { const [v, l] = k.split(":"); return `${l} ${shortName(v)}`; })')
js = rep(js, '${r.by_vendor.map((b) => `${esc(shortName(b.vendor_id))} ${b.share_pct}%`).join(" · ")}', '${r.by_vendor.map((b) => `${esc(shortName(b.vendor_id))} ${Math.round(b.share_pct)}%`).join(" · ")}')
js = rep(js, '<th class="num">Cost</th><th class="num">Quality</th><th class="num">Delivery</th><th class="num">Weighted</th><th>Quality status</th>',
         '<th class="num">Cost score</th><th class="num">Quality score</th><th class="num">Delivery score</th><th class="num">Weighted</th><th>Quality status</th>')
js = rep(js, '<td><b>${esc(x.vendor)}</b></td><td class="num">${x.cost_score ?? "–"}</td><td class="num">${x.quality_score}</td><td class="num">${x.delivery_score}</td><td class="num"><b>${x.weighted_score}</b></td>',
         '<td><b title="${esc(x.vendor)}">${esc(shortName(x.vendor_id))}</b></td><td class="num">${x.cost_score == null ? "–" : Math.round(x.cost_score)}</td><td class="num">${Math.round(x.quality_score)}</td><td class="num">${Math.round(x.delivery_score)}</td><td class="num"><b>${x.weighted_score.toFixed(1)}</b></td>')
js = rep(js, '<b>${k}:</b> ${esc(v)}', '<b>${fieldLabel(k)}:</b> ${esc(v)}')
js = rep(js, '`<option value="single:${v}" ${sel === "single:" + v ? "selected" : ""}>Single vendor: ${esc(vendorName(v))}</option>`', '`<option value="single:${v}" ${sel === "single:" + v ? "selected" : ""}>Single vendor: ${esc(shortName(v))}</option>`')

# ---------- shortName: strip legal suffixes consistently
js = rep(js, '''const shortName = (id) => vendorName(id).replace(/ (Pvt Ltd|Industries|Corrugators|Packaging|Packers|Corrugated Boxes|\\(India\\)).*$/, "");''',
 '''const shortName = (id) => vendorName(id).replace(/ (Pvt Ltd|Industries|Corrugators|Packaging|Packers|Corrugated Boxes|\\(India\\)).*$/, "") || vendorName(id);''')

(APP / "app.js").write_text(js)

# ---------- CSS
css = rep(css, "--ink: #16181d; --ink-2: #4a4f5a; --ink-3: #7a808c;", "--ink: #16181d; --ink-2: #444a55; --ink-3: #646a76;")
css = rep(css, ".small { font-size: 12.5px; }\n.tiny { font-size: 11.5px; }", ".small { font-size: 13px; }\n.tiny { font-size: 12px; }")
css = rep(css, "table.t th { font-size: 11.5px;", "table.t th { font-size: 11.5px; z-index: 1;")
css += '''
/* polish pass */
.ic { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; font-size: 11px; font-weight: 700; margin-right: 6px; vertical-align: -3px; }
.ic.ok { background: var(--ok-bg); color: var(--ok); } .ic.warn { background: var(--warn-bg); color: var(--warn); }
.ainote { margin-top: 8px; font-size: 13px; color: var(--ink-2); display: flex; gap: 8px; align-items: baseline; }
.ailabel { flex: none; font-size: 10px; font-weight: 700; letter-spacing: .4px; color: var(--brand); background: var(--brand-2); border-radius: 4px; padding: 1px 5px; }
.msg.err { border-color: #f3c4bf; background: #fff8f7; }
.cmpbar { display: grid; grid-template-columns: 1fr auto; gap: 14px; align-items: stretch; }
.cmpbar .banner { margin: 0; }
.cmpbar .assump.card { padding: 10px 14px; margin: 0; }
.matrix-wrap { max-height: 68vh; }
.matrix th.stick, .matrix td.stick { position: sticky; left: 0; background: #fff; z-index: 2; min-width: 260px; max-width: 300px; box-shadow: 1px 0 0 var(--line); }
.matrix thead th.stick { z-index: 3; background: #fafbfc; }
.matrix tr:hover td.stick { background: #fafbfc; }
.lid { display: inline-block; font-size: 11px; font-weight: 600; color: var(--ink-3); width: 28px; }
.vtable td { vertical-align: middle; }
details.why summary { list-style: none; cursor: pointer; }
details.why summary::-webkit-details-marker { display: none; }
details.why ul { margin: 6px 0 0; padding-left: 16px; font-size: 12px; color: var(--ink-2); max-width: 340px; }
.upform { border: 1px solid var(--line); border-radius: 10px; padding: 14px; background: #fafbfc; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--ink-3); }
.field select, .field input { padding: 7px 9px; border: 1px solid #cfd3dc; border-radius: 8px; background: #fff; min-width: 260px; font-size: 13.5px; color: var(--ink); }
@media (max-width: 1000px) {
  .side { display: flex; flex-direction: row; align-items: center; gap: 4px; padding: 8px 10px; overflow-x: auto; position: sticky; top: 0; z-index: 20; }
  .brand { margin: 0 10px 0 0; } .brand-sub, .side-foot { display: none; }
  .nav { width: auto; white-space: nowrap; padding: 7px 9px; }
  .main { overflow: visible; } .app { height: auto; } .top { position: static; }
  .cmpbar { grid-template-columns: 1fr; }
  .drawer { width: 100vw; }
}
'''
(APP / "styles.css").write_text(css)
print("ok")
