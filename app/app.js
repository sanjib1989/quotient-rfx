import { normaliseRfx, EMPTY_HISTORY } from "/lib/rfx.js";
import { buildComparison, runScenario, scoreVendors, SCORE_RULES, DEFAULT_ASSUMPTIONS, QUALITY_LABEL } from "/lib/normalize.js";

// ------------------------------------------------------------------ data + state
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inr = (x, d = 2) => (x == null ? "–" : "₹" + Number(x).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }));
const lakh = (x) => (x == null ? "–" : "₹" + (x / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " L");
const crore = (x) => (x == null ? "–" : "₹" + (x / 1e7).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " Cr");
const FIELD = { price_basis: "Price basis", payment: "Payment", validity: "Validity", quality: "Quality", evaluation: "Evaluation", delivery: "Delivery", response_format: "Response format",
  due_date: "Due date", issue_date: "Issue date", contract_period: "Contract period", currency: "Currency", category: "Category", plants: "Plants" };
const fieldLabel = (k) => FIELD[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, " ");
const ICON = { ok: '<span class="ic ok" aria-label="OK">&#10003;</span>', warn: '<span class="ic warn" aria-label="Open">!</span>' };
const aiNote = (t) => `<div class="ainote"><span class="ailabel">AI</span>${esc(t)}</div>`;
const pct = (x) => (x == null ? "–" : (x > 0 ? "+" : "") + x.toFixed(1) + "%");

const DEMO = {
  V1: { received: "18 Nov 2026, 16:02", subject: "Quotation SBC/Q/26-27/318 – your RFQ 014", icon: "xlsx", files: ["V1_ShreeBalaji_Quotation.xlsx", "V1_ShreeBalaji_ISO9001.pdf"], blurb: "A tidy Excel in their own layout: own item codes, own order, three sheets." },
  V2: { received: "19 Nov 2026, 11:40", subject: "Offer against RFQ KHA/PKG/2027/014", icon: "pdf", files: ["V2_Deccan_Quotation.pdf", "V2_Deccan_ISO9001_Certificate.pdf"], blurb: "PDF on letterhead. Some items priced per 100 nos. Read the small print." },
  V3: { received: "20 Nov 2026, 10:15", subject: "Pacific Fibre offer – corrugated CY2027", icon: "docx", files: ["V3_PacificFibre_Offer.docx", "V3_PacificFibre_ISO9001.pdf", "V3_PacificFibre_FSC_Certificate.pdf"], blurb: "Word letter. USD per 1000 pcs, inserts priced in a paragraph." },
  V4: { received: "20 Nov 2026, 18:22", subject: "Fwd: rate list (photo from WhatsApp)", icon: "jpg", files: ["V4_Unnati_RateCard_photo.jpg"], blurb: "A phone photo of a printed rate card, taken at an angle." },
  V5: { received: "20 Nov 2026, 21:47", subject: "Re: RFQ KHA/PKG/2027/014", icon: "eml", files: ["V5_Mahalaxmi_email.eml"], blurb: "One line, sent from a phone." },
};

const KEY = "quotient.state.v1";
const WS_KEYS = ["extractions", "extMeta", "files", "overrides", "audit", "assumptions", "ask", "uploads", "award", "clarify"];
const blankWs = () => ({ extractions: {}, extMeta: {}, files: {}, overrides: {}, audit: [], assumptions: {}, ask: [], uploads: [], award: { preset: "cleared_only" }, clarify: {} });
const blank = () => ({ active: "demo", stash: {}, publishedRfx: null, extractions: {}, extMeta: {}, files: {}, overrides: {}, audit: [], assumptions: {}, ask: [], copilot: { messages: [], draft: null }, uploads: [], award: { preset: "cleared_only" }, clarify: {} });
let S = (() => { try { return { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return blank(); } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { console.warn("state not saved", e); } };

let RFX, HISTORY, SNAP = null, DEMO_RFX, DEMO_HISTORY;
const isDemo = () => S.active !== "draft";
const demoFor = (vid) => (isDemo() ? DEMO[vid] : null);
function setActiveRfx() {
  if (!isDemo() && S.publishedRfx) { RFX = S.publishedRfx; HISTORY = EMPTY_HISTORY; }
  else { S.active = "demo"; RFX = DEMO_RFX; HISTORY = DEMO_HISTORY; }
}
function switchWorkspace(to, fresh = false) {
  if (S.active === to && !fresh) return;
  S.stash ||= {};
  S.stash[S.active || "demo"] = Object.fromEntries(WS_KEYS.map((k) => [k, S[k]]));
  Object.assign(S, fresh ? blankWs() : (S.stash[to] || blankWs()));
  S.active = to; setActiveRfx(); save(); render();
}
const rfxBody = () => (isDemo() ? {} : { rfx: S.publishedRfx });
let view = location.hash.slice(1) || "rfx";
const busy = {}; // transient: vendor reading flags, ask/copilot in flight
let CMP = null;

function rfxWithUploads() { return S.uploads.length ? { ...RFX, vendors: [...RFX.vendors, ...S.uploads] } : RFX; }
function recompute() { CMP = Object.keys(S.extractions).length ? buildComparison({ rfx: rfxWithUploads(), history: HISTORY, extractions: S.extractions, overrides: S.overrides, assumptions: S.assumptions }) : null; }
const vendorName = (id) => rfxWithUploads().vendors.find((v) => v.id === id)?.name || id;
const shortName = (id) => vendorName(id).replace(/ (Pvt Ltd|Industries|Corrugators|Packaging|Packers|Corrugated Boxes|\(India\)).*$/, "") || vendorName(id);

function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2600); }

async function api(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let j; try { j = await r.json(); } catch { j = { error: `Server error (${r.status})` }; }
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

function md(text) {
  const lines = esc(text || "").split("\n");
  let html = "", list = false, para = [];
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>");
  const flush = () => { if (para.length) { html += `<p>${inline(para.join(" "))}</p>`; para = []; } };
  for (const l of lines) {
    if (/^\s*[-*] /.test(l)) { flush(); if (!list) { html += "<ul>"; list = true; } html += `<li>${inline(l.replace(/^\s*[-*] /, ""))}</li>`; continue; }
    if (list) { html += "</ul>"; list = false; }
    if (!l.trim()) flush(); else para.push(l);
  }
  flush(); if (list) html += "</ul>";
  return html;
}

const STATUS = { ok: ["ok", "Read and checked"], review: ["warn", "Needs review"], spec: ["spec", "Spec deviation"], missing: ["", "Not quoted"], unreadable: ["bad", "Unreadable"], unresolved: ["bad", "Unresolved"], excluded: ["", "Excluded by buyer"] };
const statusPill = (st, accepted) => accepted ? `<span class="pill ok">Confirmed by buyer</span>` : `<span class="pill ${STATUS[st]?.[0] || ""}">${STATUS[st]?.[1] || st}</span>`;
const qPill = (v) => `<span class="pill ${{ cleared: "ok", provisional: "warn", not_cleared: "bad", not_assessed: "" }[v]}">${QUALITY_LABEL[v]}</span>`;
const openKeys = () => CMP ? Object.values(CMP.cells).filter((c) => ["review", "spec", "unreadable", "unresolved"].includes(c.status) && !c.accepted).map((c) => c.key) : [];

// ------------------------------------------------------------------ shell
const TITLES = {
  rfx: ["RFx and co-pilot", "Talk an RFx into existence, or open the one already out with vendors"],
  responses: ["Vendor responses", "Replies arrive however vendors like. The AI reads each one against the RFx."],
  compare: ["Levelled comparison", "Same lines, same unit, same currency, ex-GST, landed at the plant. Click any price to see where it came from."],
  ask: ["Ask the analyst", "Plain-language questions over the levelled data. Every figure in a table or chart comes from a computed result."],
  award: ["Award decision", "Pick a scenario, clear what blocks it, export the award pack"],
};

function renderSwitch() {
  const el = $("#ws-switch"); if (!el) return;
  if (!S.publishedRfx) { el.innerHTML = ""; return; }
  el.innerHTML = `<label class="ws"><span>Working on</span><select id="ws-sel"><option value="demo" ${isDemo() ? "selected" : ""}>${esc(DEMO_RFX.title)}</option><option value="draft" ${!isDemo() ? "selected" : ""}>${esc(S.publishedRfx.title)} (your draft)</option></select></label>`;
  $("#ws-sel").addEventListener("change", (e) => switchWorkspace(e.target.value));
}
function renderEventBar() {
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
  renderSwitch();
  recompute();
  document.querySelectorAll(".nav").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
  const done = { rfx: true, responses: Object.keys(S.extractions).length >= 5, compare: CMP && openKeys().length === 0, ask: S.ask.length > 0, award: false };
  document.querySelectorAll(".nav").forEach((b) => b.classList.toggle("done", !!done[b.dataset.view] && b.dataset.view !== view));
  const ok = openKeys().length; const nb = $("#nav-open"); nb.hidden = !ok; nb.textContent = ok;
  $("#title").textContent = TITLES[view][0]; $("#subtitle").textContent = TITLES[view][1]; $("#topright").innerHTML = "";
  closeDrawer();
  renderEventBar();
  ({ rfx: renderRfx, responses: renderResponses, compare: renderCompare, ask: renderAsk, award: renderAward })[view]();
}
function go(v) { view = v; location.hash = v; render(); $(".main").scrollTop = 0; }
document.querySelectorAll(".nav").forEach((b) => b.addEventListener("click", () => go(b.dataset.view)));
window.addEventListener("hashchange", () => { const v = location.hash.slice(1); if (v && v !== view && TITLES[v]) { view = v; render(); } });
$("#reset").addEventListener("click", (e) => { e.preventDefault(); if (confirm("Clear all reads, reviews and chats in this browser?")) { S = blank(); save(); go("rfx"); } });

// ------------------------------------------------------------------ 1. RFx
let rfxTab = "sent";
function renderRfx() {
  const p = $("#page");
  p.innerHTML = `<div class="row" style="margin-bottom:14px">
      <button class="btn ${rfxTab === "sent" ? "primary" : ""}" data-t="sent">${isDemo() ? "RFx " + esc(RFX.id) + " (sent)" : "Your RFx (sent)"}</button>
      <button class="btn ${rfxTab === "draft" ? "primary" : ""}" data-t="draft">Draft a new RFx with the co-pilot</button></div><div id="rfxbody"></div>`;
  p.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", () => { rfxTab = b.dataset.t; renderRfx(); }));
  rfxTab === "sent" ? renderSentRfx() : renderCopilot();
}

function rfxLinesTable(lines) {
  return `<div class="scroll" style="max-height:420px"><table class="t"><thead><tr><th>#</th><th>Item</th><th>Ply</th><th>Size</th><th>Board GSM</th><th>Print</th><th>Plant</th><th class="num">Annual qty</th></tr></thead><tbody>
    ${lines.map((l) => `<tr><td>${esc(l.id)}</td><td>${esc(l.description)}<div class="tiny muted">${esc(l.type || "")}</div></td><td>${esc(l.ply)}</td><td>${esc(l.dimensions)}</td><td>${esc(l.board_gsm)}</td><td>${esc(l.printing)}</td><td>${esc(l.plant)}</td><td class="num">${Number(l.annual_qty || 0).toLocaleString("en-IN")}</td></tr>`).join("")}
  </tbody></table></div>`;
}
function questionnaireTable(qs) {
  return `<table class="t"><thead><tr><th>#</th><th>Question</th><th>Pass rule</th><th></th></tr></thead><tbody>${qs.map((q) => `<tr><td>${esc(q.id)}</td><td>${esc(q.text)}</td><td class="small">${esc(q.pass_rule)}</td><td>${q.mandatory ? '<span class="pill bad">Mandatory</span>' : '<span class="pill">Scored</span>'}</td></tr>`).join("")}</tbody></table>`;
}

function renderSentRfx() {
  const r = RFX;
  const spend = isDemo() ? r.lines.reduce((s, l) => s + HISTORY.fy26_contract_price[l.id] * l.annual_qty, 0) : null;
  $("#rfxbody").innerHTML = `
  <div class="banner info" style="margin-bottom:14px">${isDemo() ? `This RFx went to five vendors on ${r.issued}, responses due ${r.due}. All five replied, none in the template. Go to <a href="#responses">Vendor responses</a> to read them.` : `You drafted this RFx with the co-pilot and sent it (stubbed email). Add each vendor's reply on <a href="#responses">Vendor responses</a>: any format works.`}</div>
  <div class="grid3">
    <div class="card"><div class="muted small">RFx</div><div class="big" style="font-size:17px">${esc(r.title)}</div><div class="small muted">${esc(r.id)} · ${esc(r.category)}</div></div>
    <div class="card"><div class="muted small">Scope</div><div class="big">${r.lines.length} lines</div><div class="small muted">${new Set(r.lines.map((l) => l.plant)).size} plant(s)${spend ? ` · last year's prices × these quantities = ${crore(spend)}` : " · new RFx, no prior prices"}</div></div>
    <div class="card"><div class="muted small">Buyer</div><div class="big" style="font-size:17px">${esc(r.buyer.name)}</div><div class="small muted">${esc(r.buyer.role)} · ${esc(r.buyer.company)}</div></div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Scope and terms</h3><p class="small" style="margin-top:0">${esc(r.scope)}</p>
    <dl class="kv">${Object.entries(r.terms).map(([k, v]) => `<dt>${esc(fieldLabel(k))}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>
  <div class="card"><h3>Line items</h3>${rfxLinesTable(r.lines)}</div>
  <div class="card"><h3>Supplier questionnaire</h3>${questionnaireTable(r.questionnaire)}</div>
  <div class="card"><h3>Invited vendors</h3><table class="t"><tbody>${r.vendors.map((v) => `<tr><td><b>${esc(v.name)}</b></td><td>${esc(v.city)}</td><td>${esc(v.contact)}</td><td class="muted">${esc(v.email)}</td></tr>`).join("")}</tbody></table></div>`;
}

const COPILOT_STARTERS = [
  "I need an annual rate contract for corrugated boxes for our Chakan plant next year. Mostly 3-ply unit cartons for mixer grinders and kettles, a few 5-ply master cartons, about 8 SKUs and roughly ₹60 lakh a year. Quotes due in 10 days.",
  "Add a question on FSC-certified kraft, make it scored not mandatory, and change payment terms to 75 days.",
  "Invite Shree Balaji Corrugators, Deccan Packaging Industries and Mahalaxmi Packers.",
];
function renderCopilot() {
  const c = S.copilot;
  const d = c.draft;
  const rd = c.readiness;
  $("#rfxbody").innerHTML = `<div class="copilot">
    <div class="card chatcol"><h3>Co-pilot</h3>
      <div class="chatlog" id="cplog">${c.messages.length ? c.messages.map((m) => `<div class="msg ${m.role === "user" ? "user" : "bot"}">${m.role === "user" ? esc(m.content) : md(m.content)}${m.changes?.length ? `<div class="change">Changed: ${m.changes.map(esc).join(" · ")}</div>` : ""}</div>`).join("") : `<div class="muted small">Describe what you need the way you would to a colleague. The co-pilot drafts the RFx on the right and asks only what it cannot infer.</div><div class="chips" style="margin-top:10px">${COPILOT_STARTERS.slice(0, 1).map((s) => `<button class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join("")}</div>`}
      ${busy.copilot ? `<div class="msg bot"><span class="spin"></span> <span class="muted small">Drafting…</span></div>` : ""}</div>
      ${c.messages.length ? `<div class="chips" style="margin-top:10px">${COPILOT_STARTERS.slice(1).map((s) => `<button class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
      <div class="composer"><textarea id="cpin" placeholder="e.g. add a 7-ply heavy-duty carton for air coolers, 15,000 a year"></textarea><button class="btn primary" id="cpsend" ${busy.copilot ? "disabled" : ""}>Send</button></div>
      ${c.messages.length ? `<button class="btn ghost sm" id="cpclear">Start over</button>` : ""}
    </div>
    <div>${d ? `
      <div class="card"><div class="row"><h3 style="margin:0">${esc(d.header.title || "Untitled RFx")}</h3><span class="grow" style="flex:1"></span>${rd?.ready ? '<span class="pill ok">Ready to send</span>' : `<span class="pill warn">${rd?.gaps.length || 0} gap(s)</span>`}<button class="btn sm" id="cpsendrfx">Send to vendors…</button></div>
        <p class="small muted">${esc(d.header.scope || "")}</p>
        ${rd && !rd.ready ? `<div>${rd.gaps.map((g) => `<div class="gap">${ICON.warn} ${esc(g)}</div>`).join("")}</div>` : ""}
        <dl class="kv" style="margin-top:8px">${Object.entries(d.header).filter(([k, v]) => v && k !== "title" && k !== "scope").map(([k, v]) => `<dt>${esc(fieldLabel(k))}</dt><dd>${esc(Array.isArray(v) ? v.join(", ") : v)}</dd>`).join("")}</dl></div>
      <div class="card"><h3>Line items (${d.lines.length})</h3>${d.lines.length ? rfxLinesTable(d.lines) : '<div class="muted small">None yet</div>'}</div>
      <div class="card"><h3>Questionnaire</h3>${d.questionnaire.length ? questionnaireTable(d.questionnaire) : '<div class="muted small">None yet</div>'}</div>
      <div class="card"><h3>Terms</h3><dl class="kv">${Object.entries(d.terms).map(([k, v]) => `<dt>${esc(fieldLabel(k))}</dt><dd>${esc(v)}</dd>`).join("") || '<span class="muted small">None yet</span>'}</dl></div>
      <div class="card"><h3>Vendors</h3>${d.vendors.length ? d.vendors.map((v) => `<div>${esc(v.name)} <span class="muted small">${esc(v.email || "")}</span></div>`).join("") : '<div class="muted small">None yet</div>'}</div>`
      : `<div class="card"><h3>Draft RFx</h3><div class="muted">The draft builds here as you talk. Each change is applied by code through a tool call, so you can see exactly what moved.</div></div>`}</div></div>`;
  const send = async (text) => {
    text = (text || "").trim(); if (!text || busy.copilot) return;
    c.messages.push({ role: "user", content: text }); busy.copilot = true; save(); renderCopilot();
    try {
      const j = await api("/api/copilot", { messages: c.messages.map((m) => ({ role: m.role, content: m.content })), draft: c.draft });
      c.messages.push({ role: "assistant", content: j.reply, changes: j.changes }); c.draft = j.draft; c.readiness = j.readiness;
    } catch (e) { c.messages.push({ role: "assistant", content: "**Something went wrong:** " + e.message }); }
    busy.copilot = false; save(); if (view === "rfx" && rfxTab === "draft") renderCopilot();
    const log = $("#cplog"); if (log) log.scrollTop = log.scrollHeight;
  };
  $("#cpsend")?.addEventListener("click", () => send($("#cpin").value));
  $("#cpin")?.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e.target.value); } });
  document.querySelectorAll("#rfxbody .chip").forEach((b) => b.addEventListener("click", () => send(b.dataset.s)));
  $("#cpclear")?.addEventListener("click", () => { S.copilot = { messages: [], draft: null }; save(); renderCopilot(); });
  $("#cpsendrfx")?.addEventListener("click", () => {
    const vs = d.vendors.length ? d.vendors : [{ name: "(no vendors yet)" }];
    openModal("Outbound email (stubbed channel)", `<p class="small muted">In production this goes through the buyer's mailbox or an SMTP relay. Each vendor gets a unique reply-to address so replies thread back to this RFx, in any format.</p>
      ${vs.map((v, i) => `<div class="card"><div class="small"><b>To:</b> ${esc(v.name)} &lt;${esc(v.email || "vendor@example")}&gt;<br><b>Reply-to:</b> rfx-${i + 1}-${Date.now().toString(36).slice(-5)}@inbound.quotient.example<br><b>Subject:</b> RFQ: ${esc(d.header.title)}</div><div class="hr"></div>
      <div class="small">Dear ${esc(v.name)},<br><br>Please quote for the ${d.lines.length} items in the attached RFx (Excel template attached, but reply in whatever format suits you: your own quotation, a PDF or a short email all work). Responses are due ${esc(d.header.due_date || "[date]")}. Please also answer the ${d.questionnaire.length} questions in the supplier questionnaire.<br><br>Regards,<br>${esc(RFX.buyer.name)}</div></div>`).join("")}
      <div class="row" style="justify-content:flex-end;margin-top:6px"><span class="small muted">Sending is stubbed. This opens a workspace for this RFx where you add replies as they come in.</span><button class="btn primary" id="publish">Send and open this RFx</button></div>`);
    $("#publish").addEventListener("click", () => {
      if (!d.lines.length) return toast("Add line items first");
      const stamp = new Date().toISOString().slice(0, 10);
      S.publishedRfx = normaliseRfx({ ...d, id: `RFX-${stamp}-${Date.now().toString(36).slice(-4).toUpperCase()}`, buyer: DEMO_RFX.buyer });
      S.publishedRfx.issued = stamp;
      $("#modal").classList.remove("open");
      switchWorkspace("draft", true);
      S.audit.push({ at: new Date().toISOString(), what: `RFx ${S.publishedRfx.id} sent to ${S.publishedRfx.vendors.length} vendor(s) (stubbed)` }); save();
      go("responses");
    });
  });
  const log = $("#cplog"); if (log) log.scrollTop = log.scrollHeight;
}

// ------------------------------------------------------------------ 2. Responses
async function ensureSnapshot() { if (!SNAP) SNAP = await (await fetch("/data/snapshot.json")).json(); return SNAP; }

async function readVendor(vid, uploads) {
  busy[vid] = Date.now(); renderIf("responses");
  const tick = setInterval(() => { const el = document.getElementById(`el-${vid}`); if (el) el.textContent = Math.round((Date.now() - busy[vid]) / 1000) + "s"; }, 1000);
  try {
    const body = uploads ? { vendor_id: vid, vendor_name: vendorName(vid), uploads, ...rfxBody() } : { vendor_id: vid, files: DEMO[vid].files };
    const j = await api("/api/extract", body);
    S.extractions[vid] = j.extraction; S.extMeta[vid] = { ...j.meta, live: true }; S.files[vid] = j.files;
    for (const k of Object.keys(S.overrides)) if (k.startsWith(vid + ":")) delete S.overrides[k];
    S.audit.push({ at: new Date().toISOString(), what: `AI read ${vendorName(vid)}'s response (${j.meta.model}, ${(j.meta.ms / 1000).toFixed(0)}s)` });
    save();
  } catch (e) { toast(`${vendorName(vid)}: ${e.message}`); }
  clearInterval(tick); delete busy[vid]; renderIf("responses");
}
function renderIf(v) { if (view === v) render(); }

async function loadRecorded(vids) {
  const snap = await ensureSnapshot();
  for (const vid of vids) {
    const v = snap.vendors[vid]; if (!v) continue;
    S.extractions[vid] = v.extraction; S.extMeta[vid] = { ...v.meta, live: false, recorded_at: snap.recorded_at }; S.files[vid] = v.files;
  }
  S.audit.push({ at: new Date().toISOString(), what: `Loaded recorded AI read for ${vids.join(", ")} (from ${snap.recorded_at})` });
  save(); render();
}

const ficon = (k) => `<div class="ficon f-${k}">${k.toUpperCase()}</div>`;
function renderResponses() {
  const vs = rfxWithUploads().vendors;
  const anyBusy = vs.some((v) => busy[v.id]);
  $("#topright").innerHTML = isDemo() ? `<button class="btn" id="rec" ${anyBusy ? "disabled" : ""}>Load recorded run</button><button class="btn primary" id="readall" ${anyBusy ? "disabled" : ""}>Read all with AI (live)</button>` : "";
  $("#page").innerHTML = `
  <div class="card"><div class="row"><div style="flex:1"><h3 style="margin:0 0 4px">Channel: email (stubbed)</h3>
    <div class="small muted">Each vendor got a unique reply-to address for this RFx. Replies and attachments land here as they arrive. Nobody was forced into the template. ${isDemo() ? "<b>Read all</b> sends every response to Claude now (about 40 seconds, in parallel). <b>Load recorded run</b> shows the output of an earlier live run of this same code, with no API call." : "In this prototype you add each reply below as it arrives. It is read live against your RFx."}</div></div></div></div>
  <div class="card"><h3>Inbox: ${esc(RFX.id)}</h3>${vs.length ? vs.map(respRow).join("") : '<div class="small muted">No vendors invited yet. Add a reply below as a new vendor.</div>'}</div>
  <div class="card"><h3>${isDemo() ? "Try it with your own file" : "Add a vendor's reply"}</h3><div class="small muted" style="margin-bottom:8px">Drop any vendor reply: PDF, photo, Excel, Word or email text (4 MB max). It is read live against the ${RFX.lines.length} lines of this RFx, and joins the comparison.</div>
    ${pendingUpload ? uploadForm() : `<div class="drop" id="drop">Drop files here or <label class="btn sm" style="margin-left:6px">choose files<input type="file" id="upfile" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.docx,.eml,.txt"></label></div>`}</div>`;
  if (isDemo()) {
  $("#readall").addEventListener("click", () => { for (const v of RFX.vendors) if (!busy[v.id]) readVendor(v.id); });
  $("#rec").addEventListener("click", () => loadRecorded(RFX.vendors.map((v) => v.id)));
  }
  document.querySelectorAll("[data-read]").forEach((b) => b.addEventListener("click", () => readVendor(b.dataset.read)));
  document.querySelectorAll("[data-rec]").forEach((b) => b.addEventListener("click", () => loadRecorded([b.dataset.rec])));
  document.querySelectorAll("[data-file]").forEach((b) => b.addEventListener("click", () => viewFile(b.dataset.v, b.dataset.file)));
  document.querySelectorAll("[data-goc]").forEach((b) => b.addEventListener("click", () => go("compare")));
  if (pendingUpload) { wireUploadForm(); return; }
  const drop = $("#drop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("on"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("on"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("on"); handleUpload([...e.dataTransfer.files]); });
  $("#upfile").addEventListener("change", (e) => handleUpload([...e.target.files]));
}

function respRow(v) {
  const d = demoFor(v.id);
  const ext = S.extractions[v.id], meta = S.extMeta[v.id];
  const icon = d ? d.icon : S.extractions[v.id] ? "up" : "eml";
  let right;
  if (busy[v.id]) right = `<div class="row small"><span class="spin"></span> Reading… <span id="el-${v.id}" class="muted">0s</span></div>`;
  else if (ext) {
    const s = CMP?.vendorSummary[v.id];
    right = `<div style="text-align:right" class="small"><div><b>${s?.coverage ?? ext.lines.length}/${RFX.lines.length}</b> lines priced · <b>${s?.open_items ?? 0}</b> to review</div>
      <div class="muted tiny">${meta?.live ? "Read live" : "Recorded run " + (meta?.recorded_at || "")} · ${esc(meta?.model || "")} · ${((meta?.ms || 0) / 1000).toFixed(0)}s · $${(meta?.cost_usd || 0).toFixed(3)}</div>
      <div class="row" style="justify-content:flex-end;margin-top:6px">${d ? `<button class="btn sm" data-read="${v.id}">Re-read live</button>` : ""}<button class="btn sm primary" data-goc="1">Compare</button></div></div>`;
  } else right = `<div class="row">${d ? `<button class="btn sm" data-rec="${v.id}">Recorded</button><button class="btn sm primary" data-read="${v.id}">Read with AI</button>` : '<span class="pill">Waiting for reply</span>'}</div>`;
  const files = d ? d.files : (S.files[v.id] || []).map((f) => f.name);
  return `<div class="resp">${ficon(icon)}<div><div><b>${esc(v.name)}</b> <span class="muted small">${esc(v.city || "")}</span></div>
    <div class="small">${esc(d?.subject || (S.extractions[v.id] ? "Reply added by the buyer" : "Invited"))}${d?.received ? ` <span class="muted">· ${esc(d.received)}</span>` : ""}</div>
    <div class="small muted">${esc(d?.blurb || v.format || "")}</div>
    <div>${files.map((f) => `<span class="att" data-v="${v.id}" data-file="${esc(f)}">${esc(f)}</span>`).join("")}</div>
    ${ext ? aiNote(ext.summary) : ""}</div>${right}</div>`;
}

async function viewFile(vid, name) {
  const url = `/vendor-files/${encodeURIComponent(name)}`;
  const isDemo = !!demoFor(vid);
  const ext = name.split(".").pop().toLowerCase();
  let body = "";
  const known = (S.files[vid] || []).find((f) => f.name === name);
  if (["jpg", "jpeg", "png", "webp"].includes(ext) && isDemo) body = `<img src="${url}" style="max-width:100%">`;
  else if (ext === "pdf" && isDemo) body = `<iframe src="${url}" style="width:100%;height:72vh;border:0"></iframe>`;
  else if (ext === "xlsx" && isDemo && window.XLSX) {
    const wb = XLSX.read(await (await fetch(url)).arrayBuffer());
    body = wb.SheetNames.map((n) => `<h4>Sheet: ${esc(n)}</h4><div class="scroll" style="max-height:50vh">${XLSX.utils.sheet_to_html(wb.Sheets[n]).replace("<table", '<table class="t"')}</div>`).join("");
  } else if (ext === "eml" && isDemo) body = `<pre class="src" style="max-height:none">${esc(await (await fetch(url)).text())}</pre>`;
  else if (known?.text) body = `<div class="small muted">Text as extracted from the file (layout simplified):</div><pre class="src" style="max-height:none">${esc(known.text)}</pre>`;
  else if (ext === "docx") { await ensureSnapshot(); const t = SNAP.vendors[vid]?.files.find((f) => f.name === name)?.text; body = `<div class="small muted">Word document text (tables flattened):</div><pre class="src" style="max-height:none">${esc(t || "")}</pre>`; }
  else body = `<a href="${url}" target="_blank">Open file</a>`;
  openModal(`${vendorName(vid)} · ${name}`, body + (isDemo ? `<p class="small"><a href="${url}" target="_blank" download>Download original</a></p>` : ""));
}
function openModal(title, html) { $("#modal-title").textContent = title; $("#modal-bd").innerHTML = html; $("#modal").classList.add("open"); }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") e.currentTarget.classList.remove("open"); });

let pendingUpload = null; // files picked, waiting for "who sent this?"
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
      <label class="field"><span>Who sent this?</span><select id="up-who">${RFX.vendors.filter((v) => !S.extractions[v.id]).map((v) => `<option value="${v.id}">From ${esc(v.name)}</option>`).join("")}<option value="new">A new vendor</option>${RFX.vendors.filter((v) => S.extractions[v.id]).map((v) => `<option value="${v.id}">${S.extractions[v.id] ? "Replaces " + esc(v.name) + "'s reply" : "From " + esc(v.name)}</option>`).join("")}</select></label>
      <label class="field" id="up-name-wrap"><span>Vendor name</span><input id="up-name" placeholder="e.g. Sai Kraft Packaging"></label>
      <button class="btn primary" id="up-go">Read with AI</button><button class="btn" id="up-cancel">Cancel</button>
    </div>
    <div class="tiny muted" style="margin-top:8px">Read live against the same 30 lines, usually in 15 to 45 seconds.</div></div>`;
}
function wireUploadForm() {
  const who = $("#up-who"), wrap = $("#up-name-wrap");
  const sync = () => { wrap.style.display = who.value === "new" ? "" : "none"; }; sync();
  who.addEventListener("change", sync);
  $("#up-cancel").addEventListener("click", () => { pendingUpload = null; renderResponses(); });
  $("#up-go").addEventListener("click", async () => {
    const files = pendingUpload;
    let vid = who.value;
    if (vid === "new") {
      const name = $("#up-name").value.trim();
      if (!name) { $("#up-name").focus(); return toast("Add the vendor's name"); }
      vid = "V" + (RFX.vendors.length + S.uploads.length + 1);
      S.uploads.push({ id: vid, name, city: "", format: "Uploaded file" }); save();
    }
    pendingUpload = null;
    const uploads = await Promise.all(files.map((f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res({ name: f.name, data_b64: String(r.result).split(",")[1] }); r.readAsDataURL(f); })));
    S.files[vid] = files.map((f) => ({ name: f.name, kind: "upload", text: null }));
    render();
    readVendor(vid, uploads);
  });
}

// ------------------------------------------------------------------ 3. Compare
let cmpFilter = "all";
function renderCompare() {
  if (!CMP) { $("#page").innerHTML = `<div class="card"><h3>Nothing to compare yet</h3><p class="muted">Read the vendor responses first.</p><button class="btn primary" onclick="location.hash='responses'">Go to vendor responses</button></div>`; return; }
  const a = CMP.assumptions;
  const open = openKeys();
  const nb = $("#nav-open"); nb.hidden = !open.length; nb.textContent = open.length;
  $("#topright").innerHTML = `<button class="btn" id="xls">Export comparison (Excel)</button>`;
  $("#xls").addEventListener("click", exportComparison);
  const vids = CMP.vendors;
  const lines = RFX.lines.filter((l) => cmpFilter === "all" || vids.some((v) => { const c = CMP.cells[`${v}:${l.id}`]; return cmpFilter === "open" ? open.includes(c.key) : c.status !== "ok"; }));
  $("#page").innerHTML = `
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
    <tbody>${lines.map((l) => matrixRow(l, vids)).join("")}</tbody>${matrixFoot(vids)}</table></div></div>
  <div class="card"><h3>Vendors</h3><table class="t vtable"><thead><tr><th>Vendor</th><th>Sent</th><th class="num">Lines priced</th><th>Quality</th><th class="num">Payment</th><th class="num">Lead time</th><th>Discount</th><th class="num">To review</th></tr></thead>
    <tbody>${vids.map((v) => vendorRow(v)).join("")}</tbody></table></div>`;
  $("#rev")?.addEventListener("click", () => openCell(open[0]));
  const setA = () => { S.assumptions = { fx_usd_inr: +$("#a-fx").value || DEFAULT_ASSUMPTIONS.fx_usd_inr, freight_pct_if_extra: +$("#a-fr").value || 0, apply_conditional_discounts: $("#a-cd").checked }; S.audit.push({ at: new Date().toISOString(), what: `Assumptions set: USD/INR ${S.assumptions.fx_usd_inr}, freight ${S.assumptions.freight_pct_if_extra}%, conditional discounts ${S.assumptions.apply_conditional_discounts ? "on" : "off"}` }); save(); render(); };
  ["#a-fx", "#a-fr", "#a-cd"].forEach((s) => $(s).addEventListener("change", setA));
  $("#flt").addEventListener("change", (e) => { cmpFilter = e.target.value; renderCompare(); });
  document.querySelectorAll("td.cell").forEach((td) => td.addEventListener("click", () => openCell(td.dataset.k)));
}

function vendorRow(v) {
  const s = CMP.vendorSummary[v];
  return `<tr><td><b>${esc(s.name)}</b></td><td class="small muted">${esc(s.format || "")}</td><td class="num">${s.coverage} / ${s.lines_total}</td>
    <td><details class="why"><summary>${qPill(s.quality.verdict)}</summary><ul>${s.quality.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></details></td>
    <td class="num">${s.payment_days != null ? s.payment_days + " days" : '<span class="muted">Not stated</span>'}</td>
    <td class="num">${s.lead_time_days != null ? s.lead_time_days + " days" : '<span class="muted">Not stated</span>'}</td>
    <td class="small">${s.discounts.length ? s.discounts.map((d) => `${d.percent ?? "?"}%${d.conditional ? " if " + esc(d.condition) : ""}`).join("; ") : '<span class="muted">None</span>'}</td>
    <td class="num">${s.open_items ? `<span class="pill warn">${s.open_items}</span>` : '<span class="pill ok">0</span>'}</td></tr>`;
}

function matrixRow(l, vids) {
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

// cell drawer
function closeDrawer() { $("#drawer").classList.remove("open"); document.querySelectorAll("td.cell.sel").forEach((t) => t.classList.remove("sel")); }
function highlight(text, quote) {
  if (!text) return null;
  const q = String(quote || "").trim();
  const find = (needle) => { const i = text.toLowerCase().indexOf(needle.toLowerCase()); return i; };
  let i = q ? find(q) : -1, len = q.length;
  if (i < 0 && q) { const part = q.split(/\s*(?:\.\.\.|…)\s*/)[0].slice(0, 40); i = find(part); len = part.length; }
  if (i < 0) return `<div class="src">${esc(text.slice(0, 1500))}${text.length > 1500 ? "…" : ""}</div>`;
  const s = Math.max(0, i - 400), e = Math.min(text.length, i + len + 400);
  return `<div class="src">${s > 0 ? "…" : ""}${esc(text.slice(s, i))}<mark>${esc(text.slice(i, i + len))}</mark>${esc(text.slice(i + len, e))}${e < text.length ? "…" : ""}</div>`;
}

function imgEvidence(fileName, raw) {
  const url = `/vendor-files/${encodeURIComponent(fileName)}`;
  const b = raw.evidence_box || [];
  if (b.length !== 4) return `<img class="srcimg" src="${url}"><div class="tiny muted">Look for: ${esc(raw.evidence_location || "")}</div>`;
  // Pad the model's box so the buyer sees the row in context, then crop with CSS.
  const pad = 35, x0 = Math.max(0, b[0] - pad), y0 = Math.max(0, b[1] - pad * 2), x1 = Math.min(1000, b[2] + pad), y1 = Math.min(1000, b[3] + pad * 2);
  const w = (x1 - x0) / 1000, h = (y1 - y0) / 1000;
  return `<div class="crop" data-w="${w}" data-h="${h}"><img src="${url}" style="width:${100 / w}%;left:${(-x0 / 1000 / w) * 100}%;top:${(-y0 / 1000 / h) * 100}%" onload="const c=this.parentElement;c.style.aspectRatio=(this.naturalWidth*${w})+' / '+(this.naturalHeight*${h})"></div>
    <div class="row tiny muted" style="margin-top:4px"><span>Cropped to the area the AI says it read (${esc(raw.evidence_location || "")}).</span><a href="#" onclick="this.closest('.bd').querySelector('.fullimg').hidden=false;this.remove();return false">Show full photo</a></div>
    <img class="srcimg fullimg" hidden src="${url}">`;
}
function openCell(key) {
  recompute();
  const c = CMP.cells[key]; if (!c) return;
  const line = RFX.lines.find((l) => l.id === c.lineId);
  const raw = c.raw || {};
  const fileName = raw.evidence_file || (S.files[c.vendorId] || [])[0]?.name;
  const f = (S.files[c.vendorId] || []).find((x) => x.name === fileName);
  const isImg = /\.(jpe?g|png|webp)$/i.test(fileName || "");
  const evPill = { found: '<span class="pill ok">Found word for word in the source</span>', not_found: '<span class="pill bad">Not found in source text</span>', not_checkable: '<span class="pill">Image: check by eye</span>', missing: '<span class="pill">No quote given</span>' }[raw.evidence_check] || "";
  const open = openKeys(); const idx = open.indexOf(key);
  // "Like this" = same vendor, same reason for doubt. Lets the buyer clear an issue once, not 18 times.
  const sig = (x) => `${x.vendorId}|${x.status}|${x.raw?.basis}|${x.raw?.value_confidence}|${x.raw?.mapping_confidence}|${(x.raw?.note || "").slice(0, 25)}`;
  const similar = c.status === "spec" || c.accepted || c.landed_inr == null || c.raw?.value_confidence === "low" ? [] : open.map((k) => CMP.cells[k]).filter((x) => x.landed_inr != null && sig(x) === sig(c));
  document.querySelectorAll("td.cell.sel").forEach((t) => t.classList.remove("sel"));
  document.querySelector(`td.cell[data-k="${key}"]`)?.classList.add("sel");
  $("#drawer-hd").innerHTML = `<div><div class="small muted">${esc(vendorName(c.vendorId))}</div><div style="font-weight:700;font-size:16px">${line.id} · ${esc(line.description)}</div><div class="small muted">${line.ply}-ply · ${esc(line.dimensions)} · ${esc(line.board_gsm)} GSM · ${line.plant} · ${line.annual_qty.toLocaleString("en-IN")}/yr</div></div><button class="x" id="dx">×</button>`;
  const hist = S.audit.filter((a) => a.key === key);
  $("#drawer-bd").innerHTML = `
    <div class="row" style="margin-bottom:12px"><div class="big">${c.landed_inr != null ? inr(c.landed_inr) : "No price"}</div><span class="muted small">per ${line.uom}, landed, ex-GST</span><span style="flex:1"></span>${statusPill(c.status, c.accepted)}</div>
    ${c.landed_inr != null ? `<div class="small muted" style="margin-top:-8px;margin-bottom:12px">Annual at RFx quantity: ${lakh(c.landed_inr * line.annual_qty)} · last year ${inr(HISTORY.fy26_contract_price[line.id])}</div>` : ""}
    ${raw.evidence_quote || raw.vendor_item_text ? `<h4 style="margin:0 0 6px">What the vendor wrote</h4>
      <div class="evq">${esc(raw.evidence_quote || raw.vendor_item_text)}</div>
      <div class="row small" style="margin:6px 0 14px">${evPill}<span class="muted">${esc(fileName || "")} · ${esc(raw.evidence_location || "")}</span></div>` : ""}
    ${raw.note ? aiNote(raw.note) : ""}
    <h4 style="margin:0 0 6px">How the number was made (code, not the model)</h4><ol class="steps">${c.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    ${c.flags.length ? `<h4 style="margin:14px 0 6px">Flags</h4><ul class="flags">${c.flags.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    <div class="small muted" style="margin:10px 0">Reading confidence: <b>${esc(raw.value_confidence || "unknown")}</b> · Line match: <b>${esc(raw.mapping_confidence || "unknown")}</b></div>
    <h4 style="margin:14px 0 6px">Source</h4>
    ${isImg && !demoFor(c.vendorId) ? `<div class="small muted">Uploaded image (not stored on the server). Look for: ${esc(raw.evidence_location || "")}</div>` : isImg ? imgEvidence(fileName, raw) : (highlight(f?.text, raw.evidence_quote) || `<div class="small muted">Source text not available. <a href="#" id="dsrc">Open file</a></div>`)}
    <div id="corr" hidden style="margin-top:14px" class="card"><h4 style="margin:0 0 8px">Correct the reading</h4>
      <div class="row small"><label>Price <input id="cp" type="number" step="0.01" value="${raw.price ?? ""}" style="width:90px"></label>
      <select id="cu"><option value="per_piece">per piece/box</option><option value="per_100">per 100</option><option value="per_1000">per 1000</option><option value="per_kg">per kg</option></select>
      <select id="cc"><option>INR</option><option>USD</option></select>
      <select id="cg"><option value="excluded">GST excluded</option><option value="included">GST included</option></select></div>
      <input id="cn" placeholder="Why (e.g. vendor confirmed on call)" style="width:100%;margin-top:8px;padding:6px;border:1px solid var(--line);border-radius:6px">
      <div class="row" style="margin-top:8px"><button class="btn primary sm" id="csave">Save correction</button></div></div>
    ${hist.length ? `<h4 style="margin:14px 0 6px">History</h4>${hist.map((h) => `<div class="tiny muted">${new Date(h.at).toLocaleString()} · ${esc(h.what)}</div>`).join("")}` : ""}`;
  $("#drawer-ft").innerHTML = `
    ${c.landed_inr != null && !c.accepted ? `<button class="btn primary sm" id="dacc">Confirm as read</button>` : ""}
    ${similar.length > 1 ? `<button class="btn sm" id="dall">Confirm all ${similar.length} like this</button>` : ""}
    <button class="btn sm" id="dcor">Correct</button>
    <button class="btn sm" id="dexc">${c.status === "excluded" ? "Include again" : "Exclude from award"}</button>
    <button class="btn sm" id="dask">${S.clarify[key] ? "Added to clarifications" : "Ask vendor"}</button>
    ${c.override ? `<button class="btn sm ghost" id="dundo">Undo my change</button>` : ""}
    <span style="flex:1"></span>${open.length ? `<span class="tiny muted">${idx >= 0 ? idx + 1 : "–"} of ${open.length} open</span><button class="btn sm" id="dnext">Next ›</button>` : ""}`;
  const after = (what) => { S.audit.push({ at: new Date().toISOString(), key, what: `${c.vendorId} ${line.id}: ${what}` }); save(); recompute(); if (view === "compare") renderCompare(); const nxt = openKeys(); openCell(nxt.includes(key) || !nxt.length ? key : nxt[Math.max(0, Math.min(idx, nxt.length - 1))]); };
  $("#dx").onclick = closeDrawer;
  $("#dacc") && ($("#dacc").onclick = () => { S.overrides[key] = { action: "accept", at: new Date().toISOString() }; delete S.clarify[key]; after(`confirmed ${inr(c.landed_inr)} as read`); });
  $("#dall") && ($("#dall").onclick = () => { for (const x of similar) { S.overrides[x.key] = { action: "accept", at: new Date().toISOString(), bulk: true }; delete S.clarify[x.key]; } after(`confirmed ${similar.length} cells with the same flag in one go (${similar.map((x) => x.lineId).join(", ")})`); });
  $("#dcor").onclick = () => { $("#corr").hidden = false; $("#cu").value = ["per_100", "per_1000", "per_kg"].includes(raw.price_unit) ? raw.price_unit : "per_piece"; $("#cc").value = raw.currency === "USD" ? "USD" : "INR"; $("#cg").value = raw.gst_treatment === "included" ? "included" : "excluded"; $("#cp").focus(); };
  $("#csave").onclick = () => { const price = parseFloat($("#cp").value); if (!isFinite(price)) return toast("Enter a price"); S.overrides[key] = { action: "correct", price, price_unit: $("#cu").value, currency: $("#cc").value, gst_treatment: $("#cg").value, note: $("#cn").value, at: new Date().toISOString() }; delete S.clarify[key]; after(`corrected to ${$("#cc").value} ${price} ${$("#cu").value}${$("#cn").value ? " (" + $("#cn").value + ")" : ""}`); };
  $("#dexc").onclick = () => { if (c.status === "excluded") { delete S.overrides[key]; after("included again"); } else { S.overrides[key] = { action: "exclude", note: "excluded by buyer", at: new Date().toISOString() }; after("excluded from award"); } };
  $("#dask").onclick = () => { if (S.clarify[key]) delete S.clarify[key]; else S.clarify[key] = { at: new Date().toISOString() }; save(); openCell(key); toast(S.clarify[key] ? "Added to the clarification email for this vendor (Award page)" : "Removed from clarification"); };
  $("#dundo") && ($("#dundo").onclick = () => { delete S.overrides[key]; after("buyer change undone"); });
  $("#dnext") && ($("#dnext").onclick = () => { const o = openKeys(); openCell(o[(o.indexOf(key) + 1) % o.length] || o[0]); });
  $("#dsrc") && ($("#dsrc").onclick = (e) => { e.preventDefault(); viewFile(c.vendorId, fileName); });
  $("#drawer").classList.add("open");
}

function exportComparison() {
  if (!window.XLSX) return toast("Excel library still loading");
  const vids = CMP.vendors;
  const rows = RFX.lines.map((l) => {
    const r = { Line: l.id, Item: l.description, Ply: l.ply, Size: l.dimensions, Plant: l.plant, "Annual qty": l.annual_qty, "Last year (INR)": HISTORY.fy26_contract_price[l.id] };
    for (const v of vids) { const c = CMP.cells[`${v}:${l.id}`]; r[`${shortName(v)} landed INR`] = c.landed_inr; r[`${shortName(v)} status`] = c.accepted ? "confirmed" : c.status; }
    return r;
  });
  const prov = [];
  for (const c of Object.values(CMP.cells)) prov.push({ Vendor: vendorName(c.vendorId), Line: c.lineId, "Landed INR": c.landed_inr, Status: c.accepted ? "confirmed" : c.status, "Vendor wrote": c.raw?.evidence_quote || "", Where: `${c.raw?.evidence_file || ""} ${c.raw?.evidence_location || ""}`, Calculation: c.steps.join(" -> "), Flags: c.flags.join(" | ") });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Comparison");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(prov), "Provenance");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Object.entries(CMP.assumptions).map(([k, v]) => ({ Assumption: k, Value: String(v) }))), "Assumptions");
  XLSX.writeFile(wb, `Quotient_${RFX.id.replace(/\//g, "-")}_comparison.xlsx`);
}

// ------------------------------------------------------------------ 4. Ask
const STARTERS = [
  "Rank the vendors on our RFx criteria: 60% landed cost, 25% quality, 15% delivery.",
  "What if we split it, cheapest per line, but only among vendors who cleared the quality questionnaire?",
  "Which vendor responses can I not trust yet, and why?",
  "What is the cheapest single-vendor award, and what does it cost us versus splitting?",
  "How exposed are we to the dollar if we use Pacific Fibre? Show the award at 85, 88 and 92 rupees.",
  "Is Mahalaxmi's per-kg offer really as cheap as it looks? Compare their 5-ply lines against the others.",
  "Draft my award recommendation for the VP: two scenarios, the one I should pick, and the risks.",
];
const GENERIC_STARTERS = [
  "Rank the vendors on our RFx criteria.",
  "Which responses can I not trust yet, and why?",
  "What is the cheapest award per line, and which vendors did not clear quality?",
  "Which lines have no usable price yet?",
];
let charts = [];
function renderAsk() {
  if (!CMP) { $("#page").innerHTML = `<div class="card"><h3>Read the responses first</h3><button class="btn primary" onclick="location.hash='responses'">Go to vendor responses</button></div>`; return; }
  charts.forEach((c) => c.destroy()); charts = [];
  const open = openKeys().length;
  $("#topright").innerHTML = S.ask.length ? `<button class="btn sm" id="clr">Clear chat</button>` : "";
  $("#clr")?.addEventListener("click", () => { S.ask = []; save(); renderAsk(); });
  $("#page").innerHTML = `<div class="chat" id="chat" style="max-width:980px">
    ${open ? `<div class="banner warn small">${open} cells are still open for review. Answers use them as read and will say so in the caveats.</div>` : ""}
    ${!S.ask.length ? `<div class="card"><h3>Ask anything about the ${CMP.vendors.length} responses</h3><div class="small muted" style="margin-bottom:10px">The analyst picks which analyses to run. The analyses are deterministic code over the levelled data, so the model never types a number into a table. Expand "How this was worked out" under any answer to see the calls.</div><div class="chips">${(isDemo() ? STARTERS : GENERIC_STARTERS).map((s) => `<button class="chip" data-q="${esc(s)}">${esc(s)}</button>`).join("")}</div></div>` : ""}
    ${S.ask.map((t, i) => `<div class="msg user">${esc(t.q)}</div>${t.a ? answerHtml(t.a, i) : t.err ? `<div class="msg bot err"><b>Something went wrong.</b> ${esc(t.err)}</div>` : `<div class="msg bot"><span class="spin"></span> <span class="muted small">Working it out…</span></div>`}`).join("")}
    <div class="composer"><textarea id="askin" placeholder="Ask about prices, splits, risk, quality, what-ifs…"></textarea><button class="btn primary" id="asksend" ${busy.ask ? "disabled" : ""}>Ask</button></div></div>`;
  S.ask.forEach((t, i) => t.a && (t.a.blocks || []).forEach((b, j) => b.type === "chart" && drawChart(`ch-${i}-${j}`, b)));
  document.querySelectorAll("[data-q]").forEach((b) => b.addEventListener("click", () => ask(b.dataset.q)));
  $("#asksend").addEventListener("click", () => ask($("#askin").value));
  $("#askin").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(e.target.value); } });
  document.querySelectorAll("[data-exp]").forEach((b) => b.addEventListener("click", () => exportBlock(b.dataset.exp)));
  document.querySelectorAll("[data-png]").forEach((b) => b.addEventListener("click", () => { const a = document.createElement("a"); a.href = document.getElementById(b.dataset.png).toDataURL("image/png"); a.download = "chart.png"; a.click(); }));
  document.querySelectorAll("[data-pin]").forEach((b) => b.addEventListener("click", () => { S.award = { preset: "pinned", pinned: JSON.parse(b.dataset.pin) }; save(); go("award"); }));
  document.querySelectorAll("[data-memo]").forEach((b) => b.addEventListener("click", () => exportMemo(+b.dataset.memo)));
  const last = document.querySelector("#chat .msg:last-of-type"); if (last && busy.ask) last.scrollIntoView({ block: "end" });
}

function answerHtml(a, i) {
  const scen = (a.trace || []).filter((t) => t.tool === "run_scenario");
  return `<div class="msg bot">${md(a.answer)}
    ${(a.blocks || []).map((b, j) => `<div class="blk"><div class="bh">${esc(b.title || "")}<span class="pill ${b.source === "analyst" ? "warn" : "brand"} src-tag" title="${b.source === "analyst" ? "" : "Tool result " + esc(b.source)}">${b.source === "analyst" ? "Written by the analyst" : "Computed" + (b.source_label && b.source_label !== b.source_kind ? ": " + esc(b.source_label) : "")}</span><span style="flex:1"></span>
      ${b.type === "table" ? `<button class="btn sm ghost" data-exp="${i}:${j}">Excel</button>` : `<button class="btn sm ghost" data-png="ch-${i}-${j}">PNG</button>`}</div>
      <div class="bb">${b.type === "table" ? tableHtml(b) : `<canvas id="ch-${i}-${j}" height="${b.chart === "horizontal_bar" ? Math.max(160, b.labels.length * 26) : 220}"></canvas>`}</div></div>`).join("")}
    ${a.caveats?.length ? `<div class="caveat"><b>Before you act on this</b><ul>${a.caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>` : ""}
    <details class="trace"><summary>How this was worked out (${(a.trace || []).length} tool call${(a.trace || []).length === 1 ? "" : "s"} · ${((a.meta?.ms || 0) / 1000).toFixed(1)}s · $${(a.meta?.cost_usd || 0).toFixed(3)})</summary>
      ${(a.trace || []).map((t) => `<div style="margin-top:4px"><code>${esc(t.result_id || "")} ${esc(t.tool)}(${esc(JSON.stringify(t.input))})</code>${t.error ? ` <span class="pill bad">${esc(t.error)}</span>` : ""}</div>`).join("")}</details>
    <div class="row" style="margin-top:10px">${scen.map((t) => `<button class="btn sm" data-pin='${esc(JSON.stringify(t.input))}'>Use “${esc(t.input.name || t.input.strategy)}” for award</button>`).join("")}<button class="btn sm ghost" data-memo="${i}">Export answer</button></div>
    ${a.followups?.length ? `<div class="chips" style="margin-top:10px">${a.followups.map((f) => `<button class="chip" data-q="${esc(f)}">${esc(f)}</button>`).join("")}</div>` : ""}</div>`;
}
const LABELS = { rank: "#", cost_score: "Cost score", quality_score: "Quality score", delivery_score: "Delivery score", weighted_score: "Weighted", basket_value_lakh: "Basket (₹ L)", line_id: "Line", description: "Item", plant: "Plant", annual_qty: "Qty/yr", vendor: "Vendor", vendor_id: "Vendor", price_inr: "Price ₹", annual_value_inr: "Annual ₹", annual_value_lakh: "Annual (₹ L)", fy26_price_inr: "Last year ₹", change_vs_fy26_pct: "vs last year %", cell_status: "Cell status", lines: "Lines", share_pct: "Share %", quality: "Quality", scenario: "Scenario", total_annual_cr: "Total (₹ Cr)", total_annual_lakh: "Total (₹ L)", vendor_count: "Vendors", lines_covered: "Lines covered", unverified_cells_used: "Unverified cells", vendors: "Split", landed_inr: "Landed ₹", ex_works_inr: "Ex-works ₹", status: "Status", flags: "Flags", coverage: "Lines priced", lines_priced: "Lines priced", annual_landed_quoted_lines_lakh: "Quoted lines (₹ L)", quality_reasons: "Why", payment: "Payment", lead_time_days: "Lead time (days)", open_review_items: "Open items", qid: "Q", question: "Question", answer: "Answer", mandatory: "Mandatory" };
const fmtCell = (v, col) => v == null ? "–" : typeof v === "number" ? (col === "weighted_score" ? v.toFixed(1) : /_score$/.test(col) ? Math.round(v) : /share_pct/.test(col) ? Math.round(v) + "%" : /pct/.test(col) ? v.toFixed(1) + "%" : /inr/.test(col) && v > 1e5 ? lakh(v) : v.toLocaleString("en-IN", { maximumFractionDigits: 2 })) : typeof v === "boolean" ? (v ? "Yes" : "No") : esc(v);
function tableHtml(b) {
  // Hide raw id columns when a readable name column is there too.
  const hide = new Set(b.columns.map((c, k) => (c === "vendor_id" && b.columns.includes("vendor")) ? k : -1).filter((k) => k >= 0));
  if (hide.size) b = { ...b, columns: b.columns.filter((_, k) => !hide.has(k)), data: b.data.map((r) => r.filter((_, k) => !hide.has(k))) };
  return `<table class="t"><thead><tr>${b.columns.map((c) => `<th>${esc(LABELS[c] || c)}</th>`).join("")}</tr></thead><tbody>${b.data.map((r) => `<tr>${r.map((v, k) => `<td class="${typeof v === "number" ? "num" : ""}">${fmtCell(v, b.columns[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
function drawChart(id, b) {
  const el = document.getElementById(id); if (!el) return;
  if (!window.Chart) return setTimeout(() => drawChart(id, b), 300); // Chart.js loads deferred from the CDN
  const palette = ["#3b4cca", "#2e9e63", "#e09a1a", "#8b4fd1", "#d33a2f", "#16a3b8"];
  const type = b.chart === "pie" ? "doughnut" : "bar";
  charts.push(new Chart(el, { type, data: { labels: b.labels.map((l) => String(l).length > 28 ? String(l).slice(0, 26) + "…" : l), datasets: b.datasets.map((d, k) => ({ label: LABELS[d.label] || d.label, data: d.data, backgroundColor: type === "doughnut" ? palette : palette[k % palette.length], borderRadius: 4 })) },
    options: { indexAxis: b.chart === "horizontal_bar" ? "y" : "x", responsive: true, maintainAspectRatio: false, plugins: { legend: { display: b.datasets.length > 1 || type === "doughnut" } }, scales: type === "doughnut" ? {} : { x: { stacked: b.chart === "stacked_bar" }, y: { stacked: b.chart === "stacked_bar" } } } }));
  el.parentElement.style.height = (b.chart === "horizontal_bar" ? Math.max(180, b.labels.length * 28) : 260) + "px";
}
function exportBlock(ref) {
  const [i, j] = ref.split(":").map(Number); const b = S.ask[i].a.blocks[j];
  if (!window.XLSX) return toast("Excel library still loading");
  const ws = XLSX.utils.aoa_to_sheet([b.columns.map((c) => LABELS[c] || c), ...b.data]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Result"); XLSX.writeFile(wb, `${(b.title || "result").replace(/[^\w]+/g, "_").slice(0, 40)}.xlsx`);
}
function exportMemo(i) {
  const t = S.ask[i]; const a = t.a;
  const w = window.open("", "_blank");
  w.document.write(`<html><head><title>Quotient analysis</title><link rel="stylesheet" href="/styles.css"><style>body{padding:30px;background:#fff;max-width:900px}</style></head><body>
    <div class="small muted">Quotient · RFx ${esc(RFX.id)} · ${new Date().toLocaleString()}</div><h2>${esc(t.q)}</h2>${md(a.answer)}
    ${(a.blocks || []).filter((b) => b.type === "table").map((b) => `<h4>${esc(b.title)}</h4>${tableHtml(b)}<div class="tiny muted">Source: ${esc(b.source)}</div>`).join("")}
    ${a.caveats?.length ? `<div class="caveat"><b>Caveats</b><ul>${a.caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>` : ""}
    <p class="tiny muted">Assumptions: USD/INR ${CMP.assumptions.fx_usd_inr}; freight ${CMP.assumptions.freight_pct_if_extra}% where extra; conditional discounts ${CMP.assumptions.apply_conditional_discounts ? "applied" : "not applied"}. Open review items at time of export: ${openKeys().length}.</p>
    <script>setTimeout(()=>print(),400)<\/script></body></html>`);
  w.document.close();
}
async function ask(q) {
  q = (q || "").trim(); if (!q || busy.ask) return;
  const history = S.ask.filter((t) => t.a).slice(-4).flatMap((t) => [{ role: "user", content: t.q }, { role: "assistant", content: t.a.answer }]);
  S.ask.push({ q }); busy.ask = true; save(); renderAsk();
  const t = S.ask[S.ask.length - 1];
  try {
    t.a = await api("/api/ask", { question: q, history, state: { extractions: S.extractions, overrides: S.overrides, assumptions: S.assumptions, extra_vendors: S.uploads }, ...rfxBody() });
  } catch (e) { t.err = e.message; }
  busy.ask = false; save(); if (view === "ask") renderAsk();
  document.querySelectorAll("#chat .msg.user")[S.ask.length - 1]?.scrollIntoView({ block: "start", behavior: "smooth" });
}

// ------------------------------------------------------------------ 5. Award
function scenarioCompare(cmp, sel) {
  const rows = [...Object.entries(PRESETS).map(([k, v]) => [k, v]), ...cmp.vendors.map((v) => [`single:${v}`, { name: `Single vendor: ${shortName(v)}`, strategy: "single_vendor", single_vendor_id: v }])];
  const res = rows.map(([k, o]) => [k, runScenario(cmp, rfxWithUploads(), HISTORY, { ...o, include_spec_deviations: !!S.award.include_spec })]);
  const ok = res.filter(([, r]) => r.lines_covered > 0);
  const best = Math.min(...ok.filter(([, r]) => r.lines_covered === r.lines_total).map(([, r]) => r.total_annual_inr));
  return `<div class="card" style="margin-top:14px"><div class="row"><h3 style="margin:0">Scenarios side by side</h3><span class="muted small">Click a row to make it the selected scenario.</span></div>
    <table class="t scen" style="margin-top:8px"><thead><tr><th>Scenario</th><th class="num">Annual value</th><th class="num">vs last year</th><th class="num">Lines covered</th><th>Split</th><th class="num">Unverified prices used</th><th>Quality of awarded vendors</th></tr></thead><tbody>
    ${res.map(([k, r]) => { const bad = r.by_vendor.filter((b) => cmp.vendorSummary[b.vendor_id].quality.verdict !== "cleared").length; return `<tr data-scen="${k}" class="${k === sel ? "on" : ""}"><td><b>${esc(r.name)}</b></td>
      <td class="num">${r.lines_covered ? crore(r.total_annual_inr) : "–"}${r.total_annual_inr === best ? ' <span class="pill ok">Lowest full award</span>' : ""}</td><td class="num">${pct(r.change_vs_fy26_pct)}</td>
      <td class="num ${r.lines_covered < r.lines_total ? "warn-t" : ""}">${r.lines_covered} / ${r.lines_total}</td>
      <td class="small">${r.by_vendor.map((b) => `${esc(shortName(b.vendor_id))} ${Math.round(b.share_pct)}%`).join(", ") || "–"}</td>
      <td class="num ${r.unverified_cells_used ? "warn-t" : ""}">${r.unverified_cells_used}</td>
      <td>${!r.lines_covered ? "–" : bad ? `<span class="pill warn">${bad} not cleared</span>` : '<span class="pill ok">All cleared</span>'}</td></tr>`; }).join("")}
    </tbody></table></div>`;
}
const PRESETS = {
  cleared_only: { name: "Cheapest per line, cleared vendors only", strategy: "lowest_per_line", quality_gate: "cleared_only" },
  cleared_or_provisional: { name: "Cheapest per line, cleared or provisional", strategy: "lowest_per_line", quality_gate: "cleared_or_provisional" },
  any: { name: "Cheapest per line, any vendor", strategy: "lowest_per_line", quality_gate: "any" },
  verified_any: { name: "Cheapest per line, verified prices only", strategy: "lowest_per_line", quality_gate: "any", include_unverified: false },
};
function renderAward() {
  if (!CMP) { $("#page").innerHTML = `<div class="card"><h3>Read the responses first</h3><button class="btn primary" onclick="location.hash='responses'">Go to vendor responses</button></div>`; return; }
  const sel = S.award.preset;
  const opts = sel === "pinned" ? S.award.pinned : sel.startsWith("single:") ? { name: `Single vendor: ${vendorName(sel.slice(7))}`, strategy: "single_vendor", single_vendor_id: sel.slice(7) } : PRESETS[sel] || PRESETS.cleared_only;
  const cmp = opts.assumption_overrides ? buildComparison({ rfx: rfxWithUploads(), history: HISTORY, extractions: S.extractions, overrides: S.overrides, assumptions: { ...S.assumptions, ...opts.assumption_overrides } }) : CMP;
  const r = runScenario(cmp, rfxWithUploads(), HISTORY, { ...opts, include_spec_deviations: !!S.award.include_spec });
  const sc = scoreVendors(cmp, rfxWithUploads(), { weights: S.award.weights });
  const unverified = r.lines.filter((x) => x.vendor_id && x.cell_status !== "ok" && !cmp.cells[`${x.vendor_id}:${x.line_id}`].accepted);
  const badQ = r.by_vendor.filter((b) => cmp.vendorSummary[b.vendor_id].quality.verdict !== "cleared");
  const checks = [
    [unverified.length === 0, unverified.length ? `${unverified.length} awarded price(s) still need review: ${unverified.map((x) => `<a href="#" data-cell="${x.vendor_id}:${x.line_id}">${x.line_id} ${esc(shortName(x.vendor_id))}</a>`).join(", ")}` : "Every awarded price is verified or confirmed"],
    [badQ.length === 0, badQ.length ? `Awarded vendors not cleared on quality: ${badQ.map((b) => `${esc(b.vendor)} (${QUALITY_LABEL[cmp.vendorSummary[b.vendor_id].quality.verdict]})`).join(", ")}` : "All awarded vendors cleared the quality questionnaire"],
    [r.uncovered_lines.length === 0, r.uncovered_lines.length ? `Lines with no award: ${r.uncovered_lines.join(", ")}` : `All ${r.lines_total} lines covered`],
    [true, r.include_spec_deviations ? "Lower-spec offers are included in this award (your choice)" : `Like for like only: ${r.spec_offers_excluded.length} lower-spec offer(s) left out${r.spec_offers_excluded.length ? " (" + r.spec_offers_excluded.map((k) => { const [v, l] = k.split(":"); return `${l} ${shortName(v)}`; }).join(", ") + ")" : ""}`],
    [true, `Assumptions in effect: USD/INR ${cmp.assumptions.fx_usd_inr}, freight ${cmp.assumptions.freight_pct_if_extra}% where extra, conditional discounts ${cmp.assumptions.apply_conditional_discounts ? "applied" : "not applied"}`],
  ];
  if (r.lines_covered === 0) checks.splice(0, 2);
  const ready = checks.every((c) => c[0]);
  $("#topright").innerHTML = `<button class="btn" id="clar">Vendor clarifications</button><button class="btn primary" id="pack">Export award pack</button>`;
  $("#page").innerHTML = `
  <div class="card"><div class="row"><b>Scenario</b><select id="psel" class="btn">
    ${sel === "pinned" ? `<option value="pinned" selected>From the analyst: ${esc(S.award.pinned.name || "pinned")}</option>` : ""}
    ${Object.entries(PRESETS).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(v.name)}</option>`).join("")}
    ${cmp.vendors.map((v) => `<option value="single:${v}" ${sel === "single:" + v ? "selected" : ""}>Single vendor: ${esc(shortName(v))}</option>`).join("")}</select>
    <label class="small"><input type="checkbox" id="pspec" ${S.award.include_spec ? "checked" : ""}> Include lower-spec offers</label>
    <span class="muted small">Computed by the same code the analyst uses.</span></div></div>
  <div class="card" style="margin-top:14px"><div class="row"><h3 style="margin:0">Weighted evaluation (RFx criteria)</h3><span style="flex:1"></span>
    <span class="small">Cost <input type="number" id="w-c" value="${sc.weights.cost}" style="width:52px"> Quality <input type="number" id="w-q" value="${sc.weights.quality}" style="width:52px"> Delivery <input type="number" id="w-d" value="${sc.weights.delivery}" style="width:52px"></span></div>
    <table class="t" style="margin-top:8px"><thead><tr><th>#</th><th>Vendor</th><th class="num">Cost score</th><th class="num">Quality score</th><th class="num">Delivery score</th><th class="num">Weighted</th><th>Quality status</th><th class="num">Lead time</th><th class="num">Lines</th></tr></thead><tbody>
    ${sc.rows.map((x) => `<tr><td>${x.rank}</td><td><b title="${esc(x.vendor)}">${esc(shortName(x.vendor_id))}</b></td><td class="num">${x.cost_score == null ? "–" : Math.round(x.cost_score)}</td><td class="num">${Math.round(x.quality_score)}</td><td class="num">${Math.round(x.delivery_score)}</td><td class="num"><b>${x.weighted_score.toFixed(1)}</b></td><td>${esc(x.quality)}</td><td class="num">${x.lead_time_days ?? "–"}</td><td class="num">${x.lines_priced}</td></tr>`).join("")}</tbody></table>
    <details class="small muted" style="margin-top:6px"><summary>Scoring rules</summary>${sc.note} ${Object.entries(SCORE_RULES).map(([k, v]) => `<div><b>${fieldLabel(k)}:</b> ${esc(v)}</div>`).join("")}</details></div>
  ${r.lines_covered === 0 ? `<div class="banner warn" style="margin-top:14px"><div><b>No line can be awarded under this scenario.</b> ${r.quality_gate !== "any" ? "No vendor has cleared the quality questionnaire yet. Pick “Cheapest per line, any vendor” to see the price position, or send the clarification emails first." : "No vendor has a usable price on any line yet."}</div></div>` : ""}
  <div class="grid3" style="grid-template-columns:repeat(4,1fr);margin-top:14px;${r.lines_covered === 0 ? "display:none" : ""}">
    <div class="card"><div class="muted small">Annual value (landed, ex-GST)</div><div class="big">${crore(r.total_annual_inr)}</div></div>
    <div class="card"><div class="muted small">vs last year, same lines</div><div class="big" style="color:${r.change_vs_fy26_pct > 0 ? "var(--bad)" : "var(--ok)"}">${pct(r.change_vs_fy26_pct)}</div></div>
    <div class="card"><div class="muted small">Vendors</div><div class="big">${r.vendor_count}</div><div class="small muted">${r.by_vendor.map((b) => `${esc(shortName(b.vendor_id))} ${Math.round(b.share_pct)}%`).join(" · ")}</div></div>
    <div class="card"><div class="muted small">Lines covered</div><div class="big">${r.lines_covered}/${r.lines_total}</div></div></div>
  ${scenarioCompare(cmp, sel)}
  <div class="card" style="margin-top:14px"><h3>Can I defend this award? ${ready ? '<span class="pill ok">Ready</span>' : '<span class="pill warn">Not yet</span>'}</h3>${checks.map(([ok, t]) => `<div class="gap">${ok ? ICON.ok : ICON.warn} ${t}</div>`).join("")}</div>
  <div class="card"><h3>Award by line</h3><div class="scroll" style="max-height:none"><table class="t"><thead><tr><th>Line</th><th>Item</th><th>Plant</th><th>Vendor</th><th class="num">Price ₹</th><th class="num">Annual</th><th class="num">vs last year</th><th>Status</th></tr></thead><tbody>
    ${r.lines.map((x) => { const c = cmp.cells[`${x.vendor_id}:${x.line_id}`]; return `<tr><td>${x.line_id}</td><td>${esc(x.description)}</td><td class="small">${x.plant}</td><td>${esc(x.vendor_id ? shortName(x.vendor_id) : "Not covered")}</td><td class="num">${inr(x.price_inr)}</td><td class="num">${lakh(x.annual_value_inr)}</td><td class="num">${pct(x.change_vs_fy26_pct)}</td><td>${x.vendor_id ? `<a href="#" data-cell="${x.vendor_id}:${x.line_id}">${statusPill(x.cell_status, c?.accepted)}</a>` : ""}</td></tr>`; }).join("")}
  </tbody></table></div></div>
  <div class="card"><h3>Decision log</h3>${S.audit.length ? S.audit.slice(-15).reverse().map((h) => `<div class="tiny muted">${new Date(h.at).toLocaleString()} · ${esc(h.what)}</div>`).join("") : '<div class="small muted">No buyer actions yet.</div>'}</div>`;
  $("#pspec").addEventListener("change", (e) => { S.award = { ...S.award, include_spec: e.target.checked }; S.audit.push({ at: new Date().toISOString(), what: `Lower-spec offers ${e.target.checked ? "included in" : "left out of"} awards` }); save(); renderAward(); });
  ["#w-c", "#w-q", "#w-d"].forEach((id) => $(id).addEventListener("change", () => { S.award = { ...S.award, weights: { cost: +$("#w-c").value || 0, quality: +$("#w-q").value || 0, delivery: +$("#w-d").value || 0 } }; save(); renderAward(); }));
  document.querySelectorAll("tr[data-scen]").forEach((tr) => tr.addEventListener("click", () => { S.award = { ...S.award, preset: tr.dataset.scen }; save(); renderAward(); document.querySelector(".scen")?.closest(".card")?.nextElementSibling?.scrollIntoView({ behavior: "smooth", block: "start" }); }));
  $("#psel").addEventListener("change", (e) => { S.award = { ...S.award, preset: e.target.value }; save(); renderAward(); });
  document.querySelectorAll("[data-cell]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); openCell(a.dataset.cell); }));
  $("#pack").addEventListener("click", () => exportAwardPack(r, cmp, checks));
  $("#clar").addEventListener("click", showClarifications);
}

function clarificationsFor(vid) {
  const s = CMP.vendorSummary[vid]; const items = [];
  for (const l of RFX.lines) {
    const c = CMP.cells[`${vid}:${l.id}`];
    if (!(["review", "unreadable", "unresolved", "spec"].includes(c.status) && !c.accepted) && !S.clarify[c.key]) continue;
    const why = c.status === "spec" ? `you offered ${c.raw?.offered_spec} GSM against our ${l.board_gsm}. Please quote the RFx spec or confirm the offered spec meets the BCT requirement`
      : c.status === "unreadable" ? "we could not read the rate" : c.status === "unresolved" ? "you referred to last year's rate, but we have no rate on file for this item"
      : c.raw?.basis === "reference_to_previous_rates" ? `please confirm last year's rate of ₹${HISTORY.vendor_fy26_prices?.[vid]?.[l.id]} still applies`
      : c.raw?.basis === "derived_from_rate_per_kg" ? `please confirm the per-box price (our spec weight is ${l.spec_weight_kg} kg${c.raw?.mapping_confidence !== "high" ? ", and whether your per-kg rate covers this item" : ""})`
      : `please confirm the rate${c.raw?.note ? ` (${c.raw.note.replace(/\.$/, "")})` : ""}`;
    items.push(`${l.id} ${l.description} (${l.dimensions}): ${why}.`);
  }
  if (["not_assessed", "provisional"].includes(s.quality.verdict)) items.push(`Please complete the supplier questionnaire (${RFX.questionnaire.length} questions) and attach a current ISO 9001 certificate.`);
  if (s.quality.verdict === "not_cleared" && s.quality.reasons.some((r) => /expired/i.test(r))) items.push("The ISO 9001 certificate you sent has expired. Please send the renewed certificate.");
  if (s.freight.some((f) => f.basis === "extra_at_actuals")) items.push("Please quote freight to each plant as a fixed rate per piece, or confirm delivered prices.");
  if (s.payment_days != null && s.payment_days < 60) items.push(`Our terms are 60 days from GRN; you quoted ${s.payment_days}. Please confirm whether 60 days is possible.`);
  return items;
}
function showClarifications() {
  const html = CMP.vendors.map((v) => {
    const items = clarificationsFor(v); const s = CMP.vendorSummary[v];
    if (!items.length) return `<div class="card"><b>${esc(s.name)}</b> <span class="pill ok">Nothing to clarify</span></div>`;
    const text = `Subject: RFQ ${RFX.id}: clarifications needed before award\n\nDear ${s.name} team,\n\nThank you for your quotation. Before we can finalise the award, please confirm the following:\n\n${items.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\nA reply in any format is fine. We plan to close the evaluation this week.\n\nRegards,\n${RFX.buyer.name}\n${RFX.buyer.role}`;
    return `<div class="card"><div class="row"><b>${esc(s.name)}</b><span class="pill warn">${items.length} point${items.length > 1 ? "s" : ""}</span><span style="flex:1"></span><button class="btn sm" data-copy="${esc(text)}">Copy email</button></div><pre class="src" style="max-height:none;margin-top:8px">${esc(text)}</pre></div>`;
  }).join("");
  openModal("Clarification emails, drafted from the open items", `<p class="small muted">Built from every open flag and every cell you marked "Ask vendor". Sending is stubbed: copy into your mail client.</p>${html}`);
  document.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => { navigator.clipboard.writeText(b.dataset.copy); toast("Copied"); }));
}
function exportAwardPack(r, cmp, checks) {
  if (!window.XLSX) return toast("Excel library still loading");
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["RFx", RFX.id], ["Scenario", r.name], ["Annual value INR (landed, ex-GST)", r.total_annual_inr], ["Change vs last year %", r.change_vs_fy26_pct], ["Lines covered", `${r.lines_covered}/${r.lines_total}`], [], ["Readiness check"], ...checks.map(([ok, t]) => [ok ? "OK" : "OPEN", t.replace(/<[^>]+>/g, "")]), [], ["Split by vendor"], ["Vendor", "Lines", "Annual INR", "Share %", "Quality"], ...r.by_vendor.map((b) => [b.vendor, b.lines, b.annual_value_inr, b.share_pct, b.quality])]), "Summary");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.lines.map((x) => ({ Line: x.line_id, Item: x.description, Plant: x.plant, "Annual qty": x.annual_qty, Vendor: x.vendor, "Price INR": x.price_inr, "Annual INR": x.annual_value_inr, "Last year INR": x.fy26_price_inr, "Change %": x.change_vs_fy26_pct, Status: x.cell_status, Calculation: x.vendor_id ? cmp.cells[`${x.vendor_id}:${x.line_id}`].steps.join(" -> ") : "" }))), "Award by line");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cmp.vendors.map((v) => { const s = cmp.vendorSummary[v]; return { Vendor: s.name, "Lines priced": s.coverage, Quality: QUALITY_LABEL[s.quality.verdict], Reasons: s.quality.reasons.join("; "), "Payment days": s.payment_days, "Lead time days": s.lead_time_days, Discounts: s.discounts.map((d) => `${d.percent}% ${d.conditional ? "if " + d.condition : ""}`).join("; "), "Open items": s.open_items }; })), "Vendors");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(S.audit.map((a) => ({ When: a.at, Action: a.what }))), "Decision log");
  XLSX.writeFile(wb, `Quotient_award_${RFX.id.replace(/\//g, "-")}.xlsx`);
}

// ------------------------------------------------------------------ boot
(async () => {
  [DEMO_RFX, DEMO_HISTORY] = await Promise.all([fetch("/data/rfx.json").then((r) => r.json()), fetch("/data/history.json").then((r) => r.json())]);
  S.stash ||= {}; S.active ||= "demo";
  setActiveRfx();
  if (!TITLES[view]) view = "rfx";
  // Demo links: ?load=recorded preloads the recorded AI run; &cell=V4:L09 opens that cell's evidence.
  const qs = new URLSearchParams(location.search);
  if (qs.get("load") === "recorded" && isDemo() && !Object.keys(S.extractions).length) await loadRecorded(RFX.vendors.map((v) => v.id));
  render();
  if (qs.get("cell") && view === "compare") setTimeout(() => openCell(qs.get("cell")), 50);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDrawer(); $("#modal").classList.remove("open"); } });
})();
