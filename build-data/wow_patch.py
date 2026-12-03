"""Front-end patch (2026-12-03): clarification round-trip, should-cost + negotiation brief, voice input."""
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
js = (APP / "app.js").read_text()
html = (APP / "index.html").read_text()
css = (APP / "styles.css").read_text()
norm = (APP / "lib/normalize.js").read_text()


def rep(s, a, b):
    assert a in s, a[:90]
    return s.replace(a, b, 1)


# ---------- normalize: use the latest ISO certificate when several are on file
norm = rep(norm, '''  const isoDoc = (ext?.documents || []).find((d) => /iso\\s*9001/i.test(`${d.doc_type} ${d.note || ""}`));''',
 '''  const isoDocs = (ext?.documents || []).filter((d) => /iso\\s*9001/i.test(`${d.doc_type} ${d.note || ""}`) && d.valid_until);
  const isoDoc = isoDocs.sort((x, y) => (y.valid_until > x.valid_until ? 1 : -1))[0];''')

# ---------- nav: new step 4
html = rep(html, '''    <button class="nav" data-view="ask"><span class="n">4</span>Ask the analyst</button>
    <button class="nav" data-view="award"><span class="n">5</span>Award decision</button>''',
 '''    <button class="nav" data-view="clarify"><span class="n">4</span>Clarify and negotiate</button>
    <button class="nav" data-view="ask"><span class="n">5</span>Ask the analyst</button>
    <button class="nav" data-view="award"><span class="n">6</span>Award decision</button>''')
js = rep(js, '''  ask: ["Ask the analyst",''', '''  clarify: ["Clarify and negotiate", "Close the open items with each vendor, then go into the negotiation knowing what each box should cost"],
  ask: ["Ask the analyst",''')
js = rep(js, "({ rfx: renderRfx, responses: renderResponses, compare: renderCompare, ask: renderAsk, award: renderAward })[view]();",
         "({ rfx: renderRfx, responses: renderResponses, compare: renderCompare, clarify: renderClarify, ask: renderAsk, award: renderAward })[view]();")
js = rep(js, '$("#clar").addEventListener("click", showClarifications);', '$("#clar").addEventListener("click", () => go("clarify"));')
js = rep(js, 'import { normaliseRfx, EMPTY_HISTORY } from "/lib/rfx.js";', 'import { normaliseRfx, EMPTY_HISTORY } from "/lib/rfx.js";\nimport { shouldCost, negotiationTargets, DEFAULT_SC } from "/lib/shouldcost.js";')
js = rep(js, 'const WS_KEYS = ["extractions",', 'const WS_KEYS = ["clar", "nego", "sc", "extractions",')
js = rep(js, 'const blankWs = () => ({ extractions: {},', 'const blankWs = () => ({ clar: {}, nego: {}, sc: {}, extractions: {},')
js = rep(js, 'const blank = () => ({ active: "demo", stash: {}, publishedRfx: null, extractions: {},', 'const blank = () => ({ active: "demo", stash: {}, publishedRfx: null, clar: {}, nego: {}, sc: {}, extractions: {},')

# ---------- should-cost column in the grid
js = rep(js, '<th class="num">Qty / yr</th><th class="num">Last year</th>${vids.map(', '<th class="num">Qty / yr</th><th class="num">Last year</th><th class="num" title="What the box should cost from paper, conversion, print, margin and freight. Edit on Clarify and negotiate.">Should-cost</th>${vids.map(')
js = rep(js, '<td class="num small muted">${inr(HISTORY.fy26_contract_price[l.id])}</td>\n    ${cells.map((c) => {',
         '<td class="num small muted">${inr(HISTORY.fy26_contract_price[l.id])}</td><td class="num small muted">${inr(shouldCost(l, scParams())?.total)}</td>\n    ${cells.map((c) => {')
js = rep(js, '''<td class="num small muted">${base ? lakh(base) : "–"}</td>''', '''<td class="num small muted">${base ? lakh(base) : "–"}</td><td class="num small muted">${lakh(common.reduce((s, l) => s + (shouldCost(l, scParams())?.total || 0) * l.annual_qty, 0))}</td>''')
js = rep(js, '<tr><td class="stick">Lines priced</td><td></td><td></td>', '<tr><td class="stick">Lines priced</td><td></td><td></td><td></td>')
js = rep(js, '<tr><td class="stick">Quality</td><td></td><td></td>', '<tr><td class="stick">Quality</td><td></td><td></td><td></td>')

# ---------- the new page
js = rep(js, "function clarificationsFor(vid) {", r'''// ================================================================== 4. Clarify and negotiate
const DEMO_CLAR = {
  V1: ["V1_ShreeBalaji_clarification.eml"],
  V2: ["V2_Deccan_clarification.eml", "V2_Deccan_ISO9001_Renewed.pdf"],
  V4: ["V4_Unnati_clarification.eml"],
  V5: ["V5_Mahalaxmi_clarification.eml"],
};
let CLAR_SNAP = null;
async function clarSnapshot() { if (!CLAR_SNAP) { try { CLAR_SNAP = await (await fetch("/data/clarify_snapshot.json")).json(); } catch { CLAR_SNAP = {}; } } return CLAR_SNAP; }
const scParams = () => ({ ...DEFAULT_SC, ...(S.sc || {}) });
let clarTab = "clarify";

function openItemsFor(vid) {
  const s = CMP.vendorSummary[vid]; const items = [];
  for (const l of RFX.lines) {
    const c = CMP.cells[`${vid}:${l.id}`];
    if (!(["review", "unreadable", "unresolved", "spec"].includes(c.status) && !c.accepted) && !S.clarify[c.key]) continue;
    const r = c.raw || {};
    items.push({ rfx_line_id: l.id, issue: c.flags.join("; ") || STATUS[c.status]?.[1], current: { basis: r.basis, price: r.price, price_unit: r.price_unit, currency: r.currency, gst_treatment: r.gst_treatment, rate_per_kg: r.rate_per_kg, offered_spec: r.offered_spec || "" } });
  }
  const other = [];
  if (["not_assessed", "provisional"].includes(s.quality.verdict)) other.push("Supplier questionnaire not answered in this RFx; current ISO 9001 certificate needed");
  if (s.quality.verdict === "not_cleared") other.push("Quality not cleared: " + s.quality.reasons.join("; "));
  if (s.freight.some((f) => f.basis === "extra_at_actuals")) other.push("Freight is 'at actuals': fixed rate per piece to each plant needed");
  if (s.payment_days != null && s.payment_days < 60) other.push(`Payment ${s.payment_days} days vs 60 asked`);
  for (const o of other) items.push({ rfx_line_id: null, issue: o });
  return items;
}

function patchedExtraction(vid, result, picks, replyName) {
  const ext = JSON.parse(JSON.stringify(S.extractions[vid]));
  const stamp = new Date().toISOString().slice(0, 10);
  for (const [i, u] of (result.line_updates || []).entries()) {
    if (!picks.lines.has(i)) continue;
    const base = ext.lines.find((l) => l.rfx_line_id === u.rfx_line_id) || { rfx_line_id: u.rfx_line_id, currency: "INR", price_unit: "per_piece", gst_treatment: "excluded" };
    const keepPrice = u.price == null && (u.basis || base.basis) === "explicit";
    const next = { ...base,
      basis: u.basis || base.basis || "explicit",
      price: keepPrice ? base.price : u.price, price_text: keepPrice ? base.price_text : (u.price_text || ""),
      currency: keepPrice ? base.currency : (u.currency || base.currency || "INR"),
      price_unit: keepPrice ? base.price_unit : (u.price_unit || base.price_unit || "per_piece"),
      gst_treatment: u.gst_treatment && u.gst_treatment !== "not_stated" ? u.gst_treatment : base.gst_treatment,
      rate_per_kg: u.basis === "derived_from_rate_per_kg" ? (u.rate_per_kg ?? base.rate_per_kg) : null,
      offered_spec: u.offered_spec ?? base.offered_spec ?? "",
      freight_per_piece: u.freight_per_piece ?? base.freight_per_piece ?? null,
      value_confidence: u.confidence || "medium", mapping_confidence: "high",
      evidence_file: replyName, evidence_location: `clarification reply, ${stamp}`, evidence_quote: u.evidence_quote, evidence_check: u.evidence_check, evidence_box: [],
      note: `Clarified by the vendor (${u.change_type.replace(/_/g, " ")})${u.note ? ": " + u.note : ""}` };
    ext.lines = [...ext.lines.filter((l) => l.rfx_line_id !== u.rfx_line_id), next];
    ext.not_quoted = (ext.not_quoted || []).filter((n) => n.rfx_line_id !== u.rfx_line_id);
  }
  const cu = result.commercial_updates || {};
  if (picks.terms) {
    if (cu.payment_days != null) ext.commercial.payment_days = cu.payment_days;
    if (cu.payment_terms_text) ext.commercial.payment_terms_text = cu.payment_terms_text;
    if (cu.lead_time_days != null) ext.commercial.lead_time_days = cu.lead_time_days;
    for (const f of cu.freight || []) {
      ext.commercial.freight = (ext.commercial.freight || []).filter((x) => x.plant !== f.plant && !(f.plant === "All"));
      if (f.plant !== "All") ext.commercial.freight = ext.commercial.freight.filter((x) => x.plant !== "All" || true);
      ext.commercial.freight.push(f);
    }
    for (const d of cu.discounts || []) ext.commercial.discounts = [...(ext.commercial.discounts || []).filter((x) => x.percent !== d.percent), d];
  }
  if (picks.quality) {
    for (const q of result.questionnaire_updates || []) ext.questionnaire = [...(ext.questionnaire || []).filter((x) => x.qid !== q.qid), q];
    ext.documents = [...(ext.documents || []), ...(result.documents || []).map((d) => ({ issuer: "", ...d }))];
  }
  return ext;
}

function renderClarify() {
  if (!CMP) { $("#page").innerHTML = `<div class="card"><h3>Read the responses first</h3><button class="btn primary" onclick="location.hash='responses'">Go to vendor responses</button></div>`; return; }
  $("#page").innerHTML = `<div class="row" style="margin-bottom:14px">
    <button class="btn ${clarTab === "clarify" ? "primary" : ""}" data-ct="clarify">Clarification round</button>
    <button class="btn ${clarTab === "nego" ? "primary" : ""}" data-ct="nego">Should-cost and negotiation</button></div><div id="ctbody"></div>`;
  document.querySelectorAll("[data-ct]").forEach((b) => b.addEventListener("click", () => { clarTab = b.dataset.ct; renderClarify(); }));
  clarTab === "clarify" ? renderClarRound() : renderNego();
}

function clarEmail(vid, items) {
  const s = CMP.vendorSummary[vid];
  return `Subject: RFQ ${RFX.id}: clarifications needed before award\n\nDear ${s.name} team,\n\nThank you for your quotation. Before we can finalise the award, please confirm the following:\n\n${items.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\nA reply in any format is fine. We plan to close the evaluation this week.\n\nRegards,\n${RFX.buyer.name}\n${RFX.buyer.role}`;
}

function renderClarRound() {
  const vids = CMP.vendors;
  const cards = vids.map((vid) => {
    const s = CMP.vendorSummary[vid];
    const st = S.clar[vid] || { status: "draft" };
    const text = clarificationsFor(vid);
    if (!text.length && st.status === "draft") return `<div class="card clar"><div class="row"><b>${esc(s.name)}</b><span class="pill ok">Nothing to clarify</span></div></div>`;
    const pill = { draft: ["", `${text.length} point${text.length === 1 ? "" : "s"} to send`], sent: ["warn", "Sent, waiting for reply"], received: ["brand", "Reply read: review the changes"], applied: ["ok", "Changes applied"] }[st.status];
    let body = "";
    if (st.status === "draft") {
      body = `<details class="small"><summary class="muted">Drafted email (${text.length} points, built from the open flags)</summary><pre class="src" style="max-height:none;margin-top:8px">${esc(clarEmail(vid, text))}</pre></details>
        <div class="row" style="margin-top:10px"><button class="btn primary sm" data-csend="${vid}">Send (stubbed)</button><button class="btn sm" data-ccopy="${vid}">Copy email</button></div>`;
    } else if (st.status === "sent") {
      const demo = isDemo() && DEMO_CLAR[vid];
      body = `<div class="small muted">Sent ${new Date(st.sentAt).toLocaleString()} to ${esc(RFX.vendors.find((v) => v.id === vid)?.email || "the vendor")}.</div>
        ${busy["c" + vid] ? `<div class="row small" style="margin-top:10px"><span class="spin"></span> Reading the reply against ${openItemsFor(vid).length} open items…</div>` : `
        <div class="row" style="margin-top:10px">${demo ? `<span class="small">Reply received: ${DEMO_CLAR[vid].map((f) => `<span class="att" data-cview="${esc(f)}">${esc(f)}</span>`).join("")}</span>
          <button class="btn primary sm" data-cread="${vid}">Read reply with AI</button><button class="btn sm" data-crec="${vid}">Recorded</button>` : ""}
          <label class="btn sm">Upload their reply<input type="file" hidden multiple data-cup="${vid}" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.eml,.txt"></label></div>`}`;
    } else if (st.status === "received") {
      body = clarDiff(vid, st);
    } else {
      body = `<div class="small">${esc(st.reply?.result?.summary || "")}</div><div class="small muted" style="margin-top:6px">Applied ${new Date(st.appliedAt).toLocaleString()}: ${st.appliedCount} change(s). ${st.reply?.result?.still_open?.length ? "Still open: " + st.reply.result.still_open.map((x) => esc(x.item)).join("; ") : ""}</div>`;
    }
    return `<div class="card clar"><div class="row"><b>${esc(s.name)}</b><span class="pill ${pill[0]}">${pill[1]}</span><span style="flex:1"></span>${qPill(s.quality.verdict)}${s.open_items ? `<span class="pill warn">${s.open_items} open</span>` : ""}</div><div style="margin-top:10px">${body}</div></div>`;
  });
  const sentAll = vids.every((v) => !clarificationsFor(v).length || (S.clar[v] && S.clar[v].status !== "draft"));
  $("#ctbody").innerHTML = `<div class="banner info" style="margin-bottom:14px"><div style="flex:1">After the first read, most of a buyer's time goes on chasing vendors. Each email below is drafted from that vendor's open flags. When a reply comes back, the AI reads it against <b>only those open items</b> and proposes changes you approve one by one. Nothing changes until you apply it.</div>
    ${!sentAll ? `<button class="btn primary" id="csendall">Send all (stubbed)</button>` : ""}</div>${cards.join("")}`;
  const now = new Date().toISOString();
  $("#csendall")?.addEventListener("click", () => { for (const v of vids) if (clarificationsFor(v).length && !(S.clar[v] && S.clar[v].status !== "draft")) S.clar[v] = { status: "sent", sentAt: now, items: openItemsFor(v) }; S.audit.push({ at: now, what: "Clarification emails sent to all vendors with open items (stubbed)" }); save(); renderClarRound(); });
  document.querySelectorAll("[data-csend]").forEach((b) => b.addEventListener("click", () => { const v = b.dataset.csend; S.clar[v] = { status: "sent", sentAt: new Date().toISOString(), items: openItemsFor(v) }; S.audit.push({ at: new Date().toISOString(), what: `Clarification email sent to ${vendorName(v)} (stubbed)` }); save(); renderClarRound(); }));
  document.querySelectorAll("[data-ccopy]").forEach((b) => b.addEventListener("click", () => { navigator.clipboard.writeText(clarEmail(b.dataset.ccopy, clarificationsFor(b.dataset.ccopy))); toast("Copied"); }));
  document.querySelectorAll("[data-cview]").forEach((b) => b.addEventListener("click", async () => {
    const f = b.dataset.cview, url = `/vendor-files/clarify/${encodeURIComponent(f)}`;
    openModal(f, f.endsWith(".pdf") ? `<iframe src="${url}" style="width:100%;height:72vh;border:0"></iframe>` : `<pre class="src" style="max-height:none">${esc(await (await fetch(url)).text())}</pre>`);
  }));
  document.querySelectorAll("[data-cread]").forEach((b) => b.addEventListener("click", () => readClarification(b.dataset.cread, { files: DEMO_CLAR[b.dataset.cread] })));
  document.querySelectorAll("[data-crec]").forEach((b) => b.addEventListener("click", async () => {
    const v = b.dataset.crec, snap = await clarSnapshot();
    if (!snap[v]) return toast("No recorded reply for this vendor yet. Use Read reply with AI.");
    S.clar[v] = { ...S.clar[v], status: "received", reply: snap[v], picks: null }; save(); renderClarRound();
  }));
  document.querySelectorAll("[data-cup]").forEach((inp) => inp.addEventListener("change", async () => {
    const files = [...inp.files]; if (!files.length) return;
    const uploads = await Promise.all(files.map((f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res({ name: f.name, data_b64: String(r.result).split(",")[1] }); r.readAsDataURL(f); })));
    readClarification(inp.dataset.cup, { uploads });
  }));
  wireClarDiff();
}

async function readClarification(vid, src) {
  busy["c" + vid] = true; renderClarRound();
  try {
    const items = S.clar[vid]?.items || openItemsFor(vid);
    const j = await api("/api/clarify", { vendor_id: vid, vendor_name: vendorName(vid), open_items: items, ...src, ...rfxBody() });
    S.clar[vid] = { ...S.clar[vid], status: "received", reply: j, picks: null };
    S.audit.push({ at: new Date().toISOString(), what: `AI read ${vendorName(vid)}'s clarification reply (${(j.meta.ms / 1000).toFixed(0)}s)` });
    save();
  } catch (e) { toast(e.message); }
  delete busy["c" + vid]; if (view === "clarify") renderClarRound();
}

function clarDiff(vid, st) {
  const r = st.reply.result, replyName = st.reply.files?.[0]?.name || "reply";
  const allLines = new Set((r.line_updates || []).map((_, i) => i));
  const picks = st.picks ? { lines: new Set(st.picks.lines), terms: st.picks.terms, quality: st.picks.quality } : { lines: allLines, terms: true, quality: true };
  const after = buildComparison({ rfx: rfxWithUploads(), history: HISTORY, extractions: { ...S.extractions, [vid]: patchedExtraction(vid, r, { lines: allLines, terms: true, quality: true }, replyName) }, overrides: Object.fromEntries(Object.entries(S.overrides).filter(([k]) => !k.startsWith(vid + ":"))), assumptions: S.assumptions });
  const ev = (x) => x === "found" ? '<span class="pill ok">In reply</span>' : x === "not_found" ? '<span class="pill bad">Not found</span>' : '<span class="pill">Check</span>';
  const cu = r.commercial_updates || {};
  const termRows = [
    cu.payment_days != null ? `Payment: ${CMP.vendorSummary[vid].payment_days ?? "not stated"} → <b>${cu.payment_days} days</b>` : "",
    cu.lead_time_days != null ? `Lead time: ${CMP.vendorSummary[vid].lead_time_days ?? "not stated"} → <b>${cu.lead_time_days} days</b>` : "",
    ...(cu.freight || []).map((f) => `Freight ${esc(f.plant)}: <b>${esc(f.basis.replace(/_/g, " "))}${f.value != null ? " " + f.value : ""}</b> <span class="muted">"${esc(f.evidence_quote || "")}"</span>`),
    ...(cu.discounts || []).map((d) => `Discount: <b>${d.percent ?? "?"}% ${d.conditional ? "if " + esc(d.condition) : ""}</b>`),
  ].filter(Boolean);
  const qRows = [...(r.questionnaire_updates || []).map((q) => `${q.qid}: <b>${esc(q.status.replace(/_/g, " "))}</b>, ${esc(q.answer_summary)} ${ev(q.evidence_check)}`), ...(r.documents || []).map((d) => `Document: <b>${esc(d.doc_type)}</b>${d.valid_until ? ", valid to " + esc(d.valid_until) : ""}`)];
  const sAfter = after.vendorSummary[vid];
  return `<div class="small" style="margin-bottom:10px">${aiNote(r.summary || "")}</div>
    ${(r.line_updates || []).length ? `<table class="t diff"><thead><tr><th></th><th>Line</th><th>What changed</th><th class="num">Before</th><th class="num">After</th><th>Vendor wrote</th></tr></thead><tbody>
    ${r.line_updates.map((u, i) => { const b = CMP.cells[`${vid}:${u.rfx_line_id}`], a = after.cells[`${vid}:${u.rfx_line_id}`]; const l = RFX.lines.find((x) => x.id === u.rfx_line_id);
      return `<tr><td><input type="checkbox" data-pick="${i}" ${picks.lines.has(i) ? "checked" : ""}></td><td><b>${u.rfx_line_id}</b> <span class="small">${esc(l?.description || "")}</span></td><td class="small">${esc(u.change_type.replace(/_/g, " "))}${u.note ? `<div class="tiny muted">${esc(u.note)}</div>` : ""}</td>
      <td class="num"><span class="st ${b?.status}"></span>${inr(b?.landed_inr)}<div class="tiny muted">${esc(STATUS[b?.status]?.[1] || "")}</div></td>
      <td class="num"><span class="st ${a?.status}"></span><b>${inr(a?.landed_inr)}</b><div class="tiny muted">${esc(STATUS[a?.status]?.[1] || "")}</div></td>
      <td class="small"><span class="mono">"${esc(u.evidence_quote || "")}"</span> ${ev(u.evidence_check)}</td></tr>`; }).join("")}</tbody></table>` : ""}
    ${termRows.length ? `<div class="dgroup"><label><input type="checkbox" data-pterms ${picks.terms ? "checked" : ""}> <b>Terms</b></label>${termRows.map((t) => `<div class="small">${t}</div>`).join("")}</div>` : ""}
    ${qRows.length ? `<div class="dgroup"><label><input type="checkbox" data-pqual ${picks.quality ? "checked" : ""}> <b>Questionnaire and documents</b></label>${qRows.map((t) => `<div class="small">${t}</div>`).join("")}<div class="small muted" style="margin-top:4px">Quality after this: ${qPill(sAfter.quality.verdict)} ${esc(sAfter.quality.reasons.slice(0, 2).join("; "))}</div></div>` : ""}
    ${(r.conditional_offers || []).length ? `<div class="dgroup"><b>Offers that need your decision</b>${r.conditional_offers.map((o) => `<div class="small">${esc(o.text)}</div>`).join("")}</div>` : ""}
    ${(r.still_open || []).length ? `<div class="dgroup warnbox"><b>Still open after this reply</b>${r.still_open.map((o) => `<div class="small">${esc(o.item)}${o.why ? ` <span class="muted">(${esc(o.why)})</span>` : ""}</div>`).join("")}</div>` : ""}
    <div class="row" style="margin-top:12px"><button class="btn primary" data-capply="${vid}">Apply selected changes</button><span class="small muted">Read in ${((st.reply.meta?.ms || 0) / 1000).toFixed(0)}s · $${(st.reply.meta?.cost_usd || 0).toFixed(3)}. Every applied change is logged and can be traced to the reply.</span></div>`;
}

function wireClarDiff() {
  document.querySelectorAll("[data-capply]").forEach((btn) => {
    const vid = btn.dataset.capply, card = btn.closest(".clar"), st = S.clar[vid];
    const read = () => ({ lines: new Set([...card.querySelectorAll("[data-pick]")].filter((x) => x.checked).map((x) => +x.dataset.pick)), terms: !!card.querySelector("[data-pterms]")?.checked, quality: !!card.querySelector("[data-pqual]")?.checked });
    card.querySelectorAll("input[type=checkbox]").forEach((x) => x.addEventListener("change", () => { const p = read(); st.picks = { lines: [...p.lines], terms: p.terms, quality: p.quality }; save(); }));
    btn.addEventListener("click", () => {
      const p = read(), r = st.reply.result, replyName = st.reply.files?.[0]?.name || "reply";
      S.extractions[vid] = patchedExtraction(vid, r, p, replyName);
      for (const i of p.lines) { const id = r.line_updates[i].rfx_line_id; delete S.overrides[`${vid}:${id}`]; delete S.clarify[`${vid}:${id}`]; }
      S.files[vid] = [...(S.files[vid] || []).filter((f) => !(st.reply.files || []).some((x) => x.name === f.name)), ...(st.reply.files || [])];
      const n = p.lines.size + (p.terms ? 1 : 0) + (p.quality ? 1 : 0);
      S.clar[vid] = { ...st, status: "applied", appliedAt: new Date().toISOString(), appliedCount: n };
      S.audit.push({ at: new Date().toISOString(), what: `Applied ${p.lines.size} price change(s)${p.terms ? ", terms" : ""}${p.quality ? ", questionnaire" : ""} from ${vendorName(vid)}'s clarification reply` });
      save(); render(); toast(`${vendorName(vid)}: changes applied`);
    });
  });
}

// ---------- should-cost and negotiation
function renderNego() {
  const p = scParams();
  const rows = CMP.vendors.map((v) => ({ v, t: negotiationTargets(CMP, rfxWithUploads(), v, p) }));
  const brief = (v) => S.nego[v];
  $("#ctbody").innerHTML = `
  <div class="card"><div class="assump"><b>Should-cost model</b>
    <label>Kraft paper ₹/kg <input type="number" step="0.5" id="sc-k" value="${p.kraft_inr_per_kg}"></label>
    <label>Conversion ₹/kg <input type="number" step="0.5" id="sc-c" value="${p.conversion_inr_per_kg}"></label>
    <label>Waste <input type="number" step="1" id="sc-w" value="${p.wastage_pct}"> %</label>
    <label>Margin <input type="number" step="1" id="sc-m" value="${p.margin_pct}"> %</label>
    <label>Freight <input type="number" step="0.5" id="sc-f" value="${p.freight_pct}"> %</label>
    <span class="small muted">Board weight × (kraft + grade premium + waste) + conversion + print + margin + freight. 5-ply adds ₹2/kg and 7-ply ₹4/kg for stronger liners.</span></div></div>
  <div class="card"><h3>Where each vendor stands</h3>
    <table class="t"><thead><tr><th>Vendor</th><th class="num">Like-for-like lines</th><th class="num">Value</th><th class="num">vs should-cost</th><th class="num">Lowest bid on</th><th class="num">Negotiable a year</th><th>Watch</th><th></th></tr></thead><tbody>
    ${rows.map(({ v, t }) => `<tr><td><b>${esc(shortName(v))}</b></td><td class="num">${t.lines_priced_like_for_like}</td><td class="num">${lakh(t.annual_value_inr)}</td>
      <td class="num ${t.vs_should_cost_pct > 5 ? "warn-t" : t.vs_should_cost_pct < -5 ? "bad-t" : ""}">${pct(t.vs_should_cost_pct)}</td><td class="num">${t.lines_ranked_first} line${t.lines_ranked_first === 1 ? "" : "s"}</td>
      <td class="num"><b>${lakh(t.annual_opportunity_inr)}</b> <span class="tiny muted">${Math.round(t.opportunity_pct)}%</span></td>
      <td class="small">${t.lines_below_cost.length ? `<span class="pill bad">${t.lines_below_cost.length} lines below cost</span>` : ""}</td>
      <td>${busy["n" + v] ? '<span class="spin"></span>' : `<button class="btn sm ${brief(v) ? "" : "primary"}" data-nego="${v}">${brief(v) ? "Rewrite brief" : "Negotiation brief"}</button>`}</td></tr>`).join("")}
    </tbody></table>
    <div class="small muted" style="margin-top:8px">Target per line = the higher of should-cost and the best rival like-for-like bid, never above their own price. Lines more than 10% below should-cost are flagged: an abnormally low bid is a supply risk, not a win.</div></div>
  ${CMP.vendors.filter((v) => brief(v)).map((v) => briefCard(v, rows.find((r) => r.v === v).t)).join("")}`;
  const setSc = () => { S.sc = { kraft_inr_per_kg: +$("#sc-k").value, conversion_inr_per_kg: +$("#sc-c").value, wastage_pct: +$("#sc-w").value, margin_pct: +$("#sc-m").value, freight_pct: +$("#sc-f").value }; save(); renderNego(); };
  ["#sc-k", "#sc-c", "#sc-w", "#sc-m", "#sc-f"].forEach((s) => $(s).addEventListener("change", setSc));
  document.querySelectorAll("[data-nego]").forEach((b) => b.addEventListener("click", async () => {
    const v = b.dataset.nego; busy["n" + v] = true; renderNego();
    try {
      const j = await api("/api/negotiate", { vendor_id: v, should_cost_params: S.sc, state: { extractions: S.extractions, overrides: S.overrides, assumptions: S.assumptions, extra_vendors: S.uploads }, ...rfxBody() });
      S.nego[v] = { brief: j.brief, meta: j.meta, at: new Date().toISOString() };
      S.audit.push({ at: new Date().toISOString(), what: `Negotiation brief drafted for ${vendorName(v)}` }); save();
    } catch (e) { toast(e.message); }
    delete busy["n" + v]; if (view === "clarify") renderNego();
    document.getElementById(`brief-${v}`)?.scrollIntoView({ behavior: "smooth" });
  }));
  document.querySelectorAll("[data-ncopy]").forEach((b) => b.addEventListener("click", () => { const n = S.nego[b.dataset.ncopy].brief; navigator.clipboard.writeText(`Subject: ${n.email_subject}\n\n${n.email_body}`); toast("Copied"); }));
}

function briefCard(v, t) {
  const n = S.nego[v].brief, byId = Object.fromEntries(t.lines.map((l) => [l.line_id, l]));
  return `<div class="card" id="brief-${v}"><div class="row"><h3 style="margin:0">Negotiation brief: ${esc(vendorName(v))}</h3><span style="flex:1"></span><span class="tiny muted">AI-written from computed targets · $${(S.nego[v].meta?.cost_usd || 0).toFixed(3)}</span></div>
    <p style="margin:10px 0 4px"><b>${esc(n.headline)}</b></p><p class="small" style="margin:0 0 10px">${esc(n.objective)}</p>
    <table class="t"><thead><tr><th>Line</th><th class="num">Their price</th><th class="num">Should-cost</th><th class="num">Best rival</th><th class="num">Target</th><th class="num">A year</th><th>Ask and why</th></tr></thead><tbody>
    ${(n.priority_lines || []).map((p) => { const l = byId[p.line_id] || {}; return `<tr><td><b>${p.line_id}</b> <span class="small">${esc(l.description || "")}</span></td><td class="num">${inr(l.price_inr)}</td><td class="num">${inr(l.should_cost_inr)}</td><td class="num">${inr(l.best_rival_inr)}</td><td class="num"><b>${inr(l.target_inr)}</b></td><td class="num">${lakh(l.annual_opportunity_inr)}</td><td class="small"><b>${esc(p.ask)}</b><div class="muted">${esc(p.why)}</div></td></tr>`; }).join("")}</tbody></table>
    <div class="grid3" style="margin-top:12px">
      <div><b class="small">Leverage</b><ul class="small tight">${(n.leverage || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
      <div><b class="small">What you can give</b><ul class="small tight">${(n.concessions || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
      <div><b class="small">Risks</b><ul class="small tight">${(n.risks || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul><div class="small"><b>Walk away if:</b> ${esc(n.walk_away || "")}</div></div></div>
    <details style="margin-top:10px"><summary class="small"><b>Email to send</b></summary><pre class="src" style="max-height:none;margin-top:8px">Subject: ${esc(n.email_subject)}\n\n${esc(n.email_body)}</pre><button class="btn sm" data-ncopy="${v}">Copy email</button></details></div>`;
}

function clarificationsFor(vid) {''')

# ---------- voice input
js = rep(js, "// ------------------------------------------------------------------ boot", r'''// ------------------------------------------------------------------ voice input
// Uses the browser's own speech recognition (Chrome, Edge, Safari). Hidden where unsupported.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function attachMic(textareaSel, sendFn) {
  const ta = $(textareaSel); if (!ta || !SR || ta.dataset.mic) return;
  ta.dataset.mic = "1";
  const btn = document.createElement("button");
  btn.className = "btn mic"; btn.type = "button"; btn.title = "Speak instead of typing"; btn.setAttribute("aria-label", "Speak");
  btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  ta.after(btn);
  let rec = null;
  btn.addEventListener("click", () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "en-IN"; rec.interimResults = true; rec.continuous = true;
    const start = ta.value ? ta.value.trim() + " " : "";
    rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; ta.value = start + t; };
    rec.onend = () => { btn.classList.remove("on"); rec = null; if (ta.value.trim() && sendFn) sendFn(ta.value); };
    rec.onerror = (e) => { toast(e.error === "not-allowed" ? "Microphone access was blocked" : "Voice input stopped"); };
    btn.classList.add("on"); rec.start(); toast("Listening… click the mic again to finish");
  });
}

// ------------------------------------------------------------------ boot''')
js = rep(js, "  const log = $(\"#cplog\"); if (log) log.scrollTop = log.scrollHeight;\n}\n\n// ------------------------------------------------------------------ 2. Responses",
 "  const log = $(\"#cplog\"); if (log) log.scrollTop = log.scrollHeight;\n  attachMic(\"#cpin\", send);\n}\n\n// ------------------------------------------------------------------ 2. Responses")
js = rep(js, '''  $("#askin").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(e.target.value); } });''',
 '''  $("#askin").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(e.target.value); } });
  attachMic("#askin", ask);''')

css += '''
/* clarify and negotiate */
.clar .diff td { vertical-align: middle; }
.mono { font-family: var(--mono); font-size: 11.5px; }
.dgroup { margin-top: 12px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: #fafbfc; display: flex; flex-direction: column; gap: 4px; }
.dgroup.warnbox { background: var(--warn-bg); border-color: #f0d9a8; }
.bad-t { color: var(--bad); }
ul.tight { margin: 4px 0 8px; padding-left: 16px; }
.mic { padding: 0 12px; }
.mic.on { background: var(--bad); border-color: var(--bad); color: #fff; animation: pulse 1.2s infinite; }
@keyframes pulse { 50% { opacity: .7; } }
'''

(APP / "app.js").write_text(js)
(APP / "index.html").write_text(html)
(APP / "styles.css").write_text(css)
(APP / "lib/normalize.js").write_text(norm)
print("ok")
