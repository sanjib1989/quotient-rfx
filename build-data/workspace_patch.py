"""Front-end patch (2026-12-03): crop image evidence to the row; run the whole flow on a
co-pilot-drafted RFx as its own workspace, next to the demo RFx."""
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
js = (APP / "app.js").read_text()


def rep(a, b, count=1):
    global js
    assert a in js, a[:90]
    js = js.replace(a, b, count)


rep('import { buildComparison,', 'import { normaliseRfx, EMPTY_HISTORY } from "/lib/rfx.js";\nimport { buildComparison,')

# ---------- workspaces
rep('const blank = () => ({ extractions: {},', 'const WS_KEYS = ["extractions", "extMeta", "files", "overrides", "audit", "assumptions", "ask", "uploads", "award", "clarify"];\nconst blankWs = () => ({ extractions: {}, extMeta: {}, files: {}, overrides: {}, audit: [], assumptions: {}, ask: [], uploads: [], award: { preset: "cleared_only" }, clarify: {} });\nconst blank = () => ({ active: "demo", stash: {}, publishedRfx: null, extractions: {},')
rep('let RFX, HISTORY, SNAP = null;', '''let RFX, HISTORY, SNAP = null, DEMO_RFX, DEMO_HISTORY;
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
const rfxBody = () => (isDemo() ? {} : { rfx: S.publishedRfx });''')

# sidebar switcher
idx = (APP / "index.html").read_text()
idx = idx.replace('<div class="brand-sub">RFx to award, without the spreadsheet</div>',
                  '<div class="brand-sub">RFx to award, without the spreadsheet</div>\n    <div id="ws-switch"></div>')
(APP / "index.html").write_text(idx)
rep('function render() {\n  recompute();', '''function renderSwitch() {
  const el = $("#ws-switch"); if (!el) return;
  if (!S.publishedRfx) { el.innerHTML = ""; return; }
  el.innerHTML = `<label class="ws"><span>Working on</span><select id="ws-sel"><option value="demo" ${isDemo() ? "selected" : ""}>${esc(DEMO_RFX.title)}</option><option value="draft" ${!isDemo() ? "selected" : ""}>${esc(S.publishedRfx.title)} (your draft)</option></select></label>`;
  $("#ws-sel").addEventListener("change", (e) => switchWorkspace(e.target.value));
}
function render() {
  renderSwitch();
  recompute();''')

# RFx page: first tab shows the active RFx
rep('data-t="sent">RFx ${esc(RFX.id)} (sent)</button>', 'data-t="sent">${isDemo() ? "RFx " + esc(RFX.id) + " (sent)" : "Your RFx (sent)"}</button>')
rep('  const spend = r.lines.reduce((s, l) => s + HISTORY.fy26_contract_price[l.id] * l.annual_qty, 0);',
    '  const spend = isDemo() ? r.lines.reduce((s, l) => s + HISTORY.fy26_contract_price[l.id] * l.annual_qty, 0) : null;')
rep('This RFx went to five vendors on ${r.issued}, responses due ${r.due}. All five replied, none in the template. Go to <a href="#responses">Vendor responses</a> to read them.',
    '${isDemo() ? `This RFx went to five vendors on ${r.issued}, responses due ${r.due}. All five replied, none in the template. Go to <a href="#responses">Vendor responses</a> to read them.` : `You drafted this RFx with the co-pilot and sent it (stubbed email). Add each vendor\'s reply on <a href="#responses">Vendor responses</a>: any format works.`}')
rep('2 plants · last year\'s prices × these quantities = ${crore(spend)}', '${new Set(r.lines.map((l) => l.plant)).size} plant(s)${spend ? ` · last year\'s prices × these quantities = ${crore(spend)}` : " · new RFx, no prior prices"}')

# publish from the send modal
rep('''Please also answer the ${d.questionnaire.length} questions in the supplier questionnaire.<br><br>Regards,<br>${esc(RFX.buyer.name)}</div></div>`).join("")}`);''',
'''Please also answer the ${d.questionnaire.length} questions in the supplier questionnaire.<br><br>Regards,<br>${esc(RFX.buyer.name)}</div></div>`).join("")}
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
    });''')

# responses
rep('const body = uploads ? { vendor_id: vid, vendor_name: vendorName(vid), uploads } : { vendor_id: vid, files: DEMO[vid].files };',
    'const body = uploads ? { vendor_id: vid, vendor_name: vendorName(vid), uploads, ...rfxBody() } : { vendor_id: vid, files: DEMO[vid].files };')
rep('''  $("#topright").innerHTML = `<button class="btn" id="rec" ${anyBusy ? "disabled" : ""}>Load recorded run</button><button class="btn primary" id="readall" ${anyBusy ? "disabled" : ""}>Read all with AI (live)</button>`;''',
    '''  $("#topright").innerHTML = isDemo() ? `<button class="btn" id="rec" ${anyBusy ? "disabled" : ""}>Load recorded run</button><button class="btn primary" id="readall" ${anyBusy ? "disabled" : ""}>Read all with AI (live)</button>` : "";''')
rep('''<b>Read all</b> sends every response to Claude now (about 40 seconds, in parallel). <b>Load recorded run</b> shows the output of an earlier live run of this same code, with no API call.''',
    '''${isDemo() ? "<b>Read all</b> sends every response to Claude now (about 40 seconds, in parallel). <b>Load recorded run</b> shows the output of an earlier live run of this same code, with no API call." : "In this prototype you add each reply below as it arrives. It is read live against your RFx."}''')
rep('<h3>Inbox: ${vs.length} responses to ${esc(RFX.id)}</h3>${vs.map(respRow).join("")}',
    '<h3>Inbox: ${esc(RFX.id)}</h3>${vs.length ? vs.map(respRow).join("") : \'<div class="small muted">No vendors invited yet. Add a reply below as a new vendor.</div>\'}')
rep('<h3>Try it with your own file</h3>', '<h3>${isDemo() ? "Try it with your own file" : "Add a vendor\'s reply"}</h3>')
rep('It is read live against the same 30 lines, and joins the comparison as a new vendor or replaces one.', 'It is read live against the ${RFX.lines.length} lines of this RFx, and joins the comparison.')
rep('''  $("#readall").addEventListener("click",''', '''  if (isDemo()) {
  $("#readall").addEventListener("click",''')
rep('''  $("#rec").addEventListener("click", () => loadRecorded(RFX.vendors.map((v) => v.id)));''', '''  $("#rec").addEventListener("click", () => loadRecorded(RFX.vendors.map((v) => v.id)));
  }''')
rep('  const d = DEMO[v.id];', '  const d = demoFor(v.id);')
rep('''  } else right = `<div class="row">${d ? `<button class="btn sm" data-rec="${v.id}">Recorded</button><button class="btn sm primary" data-read="${v.id}">Read with AI</button>` : ""}</div>`;''',
    '''  } else right = `<div class="row">${d ? `<button class="btn sm" data-rec="${v.id}">Recorded</button><button class="btn sm primary" data-read="${v.id}">Read with AI</button>` : '<span class="pill">Waiting for reply</span>'}</div>`;''')
rep('${esc(d?.subject || "Uploaded response")} <span class="muted">· ${esc(d?.received || "")}</span>', '${esc(d?.subject || (S.extractions[v.id] ? "Reply added by the buyer" : "Invited"))}${d?.received ? ` <span class="muted">· ${esc(d.received)}</span>` : ""}')
rep('  const isDemo = !!DEMO[vid];', '  const isDemo = !!demoFor(vid);')
rep('''<option value="${v.id}">Replaces ${esc(v.name)}'s response</option>''', '''<option value="${v.id}">${S.extractions[v.id] ? "Replaces " + esc(v.name) + "'s reply" : "From " + esc(v.name)}</option>''')
rep('''<option value="new">A new vendor</option>${RFX.vendors.map(''', '''${RFX.vendors.filter((v) => !S.extractions[v.id]).map((v) => `<option value="${v.id}">From ${esc(v.name)}</option>`).join("")}<option value="new">A new vendor</option>${RFX.vendors.filter((v) => S.extractions[v.id]).map(''')
rep('who.addEventListener("change", () => { wrap.style.display = who.value === "new" ? "" : "none"; });',
    'const sync = () => { wrap.style.display = who.value === "new" ? "" : "none"; }; sync();\n  who.addEventListener("change", sync);')
rep('vid = "V" + (5 + S.uploads.length + 1);', 'vid = "V" + (RFX.vendors.length + S.uploads.length + 1);')

# ask
rep('Ask anything about the five responses</h3>', 'Ask anything about the ${CMP.vendors.length} responses</h3>')
rep('${STARTERS.map((s) =>', '${(isDemo() ? STARTERS : GENERIC_STARTERS).map((s) =>')
rep('let charts = [];', '''const GENERIC_STARTERS = [
  "Rank the vendors on our RFx criteria.",
  "Which responses can I not trust yet, and why?",
  "What is the cheapest award per line, and which vendors did not clear quality?",
  "Which lines have no usable price yet?",
];
let charts = [];''')
rep('state: { extractions: S.extractions, overrides: S.overrides, assumptions: S.assumptions, extra_vendors: S.uploads } });',
    'state: { extractions: S.extractions, overrides: S.overrides, assumptions: S.assumptions, extra_vendors: S.uploads }, ...rfxBody() });')

# award
rep('"All 30 lines covered"]', '`All ${r.lines_total} lines covered`]')

# ---------- image evidence crop
rep('''    ${isImg ? `<img class="srcimg" src="/vendor-files/${encodeURIComponent(fileName)}"><div class="tiny muted">Look for: ${esc(raw.evidence_location || "")}</div>` :''',
    '''    ${isImg && !demoFor(c.vendorId) ? `<div class="small muted">Uploaded image (not stored on the server). Look for: ${esc(raw.evidence_location || "")}</div>` : isImg ? imgEvidence(fileName, raw) :''')
rep('function openCell(key) {', '''function imgEvidence(fileName, raw) {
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
function openCell(key) {''')

(APP / "app.js").write_text(js)

css = (APP / "styles.css").read_text()
css += '''
.crop { position: relative; overflow: hidden; width: 100%; aspect-ratio: 4 / 1; border: 2px solid var(--brand); border-radius: 6px; background: #222; }
.crop img { position: absolute; max-width: none; }
.ws { display: flex; flex-direction: column; gap: 4px; margin: 0 6px 14px; font-size: 11px; color: #8a90a2; }
.ws select { background: #1b2033; color: #fff; border: 1px solid #353c58; border-radius: 6px; padding: 5px 6px; font-size: 12.5px; max-width: 196px; }
@media (max-width: 1000px) { .ws { margin: 0 8px 0 0; } .ws span { display: none; } }
'''
(APP / "styles.css").write_text(css)
print("ok")
