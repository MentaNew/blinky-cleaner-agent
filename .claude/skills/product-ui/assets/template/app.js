/* Product UI template: queue + drawer + overview + settings, over window.APPDATA (data.js).
   Edit the CONFIG block for a new project; the rest is generic.
   Rules: facts only from data.js; derived fields say how they are computed; user fields live in localStorage
   and say so; every data string goes through esc(). */
(function () {
  "use strict";

  // ======================= CONFIG: edit per project =======================
  const CONFIG = {
    appName: "Product",
    entity: { one: "Request", many: "Requests" },
    storageKey: "product.ops.v1",
    // Raw status -> [colour, label, sort rank]. Colours: red | amber | green | grey (never the accent).
    status: (r) => r.status === "FAILED" && r.claim === "DONE" ? ["red", "Contradicted", 0]
      : r.status === "FAILED" ? ["amber", "Incomplete", 1]
      : r.status === "PASSED" ? ["green", "Verified", 2] : ["grey", "Out of scope", 3],
    mismatch: (r) => r.claim === "DONE" && r.status === "FAILED",     // the product's core story
    open: (r) => r.status === "FAILED",                                  // default workflow status Open vs Closed
    children: { label: "Records", field: "children" },                   // child list shown in the drawer
    bad: (child) => child.ok === false,                                  // child still violating
    gone: (child) => child.state === "ABSENT",                           // ghosted chip
    dueDays: 30,                                                         // default; editable in Settings
    dueFrom: "received_at", dueAt: "ref_at",                             // due = dueFrom + N days, measured at dueAt
    views: [
      ["all", "All", () => true],
      ["contradicted", "Contradicted", (r) => r.status === "FAILED" && r.claim === "DONE", "red"],
      ["open", "Needs action", (r) => r.status === "FAILED"],
      ["mine", "Assigned to me", (r, ops, k) => ops.me && ops.assign[k] === ops.me],
      ["verified", "Verified", (r) => r.status === "PASSED"],
    ],
    kpis: ["all", "contradicted", "open", "verified"],
  };
  // =========================================================================

  const A = window.APPDATA;
  const page = document.getElementById("page");
  if (!A) { page.innerHTML = '<div class="empty"><h3>No data</h3><p>Generate data.js with the export script.</p></div>'; return; }
  if (A._example) document.getElementById("banner").innerHTML = '<div class="example-banner">Example data. Replace data.js with your project\'s export before showing this.</div>';
  document.getElementById("brand-name").textContent = CONFIG.appName;
  document.title = `${CONFIG.appName} · ${CONFIG.entity.many}`;

  // ---------- local state (this browser only) ----------
  let ops;
  try { ops = JSON.parse(localStorage.getItem(CONFIG.storageKey) || "{}"); } catch (e) { ops = {}; }
  ops = Object.assign({ assign: {}, wf: {}, comments: {}, log: {}, dueDays: CONFIG.dueDays, me: "" }, ops);
  const save = () => { try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(ops)); } catch (e) { /* private mode */ } };
  const wsKeys = Object.keys(A.workspaces);
  const ui = { ws: wsKeys[0], view: "all", q: "", sort: ["id", 1], sel: new Set(), kb: 0, open: null, tab: "overview", evOpen: null };
  const K = (r) => `${ui.ws}:${r.id}`;
  const logAction = (r, text) => { (ops.log[K(r)] = ops.log[K(r)] || []).unshift({ t: new Date().toISOString(), text }); save(); };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (n, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const DAY = 864e5, D = (iso) => new Date(iso);
  const fmtD = (iso) => iso ? D(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";
  const fmtDT = (iso) => iso ? `${fmtD(iso)}, ${String(iso).slice(11, 16)}` : "—";
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const rowsAll = () => A.workspaces[ui.ws].rows;
  const kids = (r) => r[CONFIG.children.field] || [];
  const pill = (r) => { const [c, l] = CONFIG.status(r); return `<span class="pill ${c}">${esc(l)}</span>`; };
  const WF = { open: "Open", progress: "In progress", resolved: "Resolved", closed: "Closed" };
  const wfOf = (r) => ops.wf[K(r)] || (CONFIG.open(r) ? "open" : "closed");
  const due = (r) => +D(r[CONFIG.dueFrom]) + ops.dueDays * DAY;
  function dueCell(r) {
    const iso = new Date(due(r)).toISOString();
    if (!CONFIG.open(r) || ["resolved", "closed"].includes(wfOf(r))) return `<span class="due met">${fmtD(iso)}</span>`;
    const left = Math.round((due(r) - +D(r[CONFIG.dueAt])) / DAY);
    return `<span class="due ${left < 0 ? "late" : left <= 7 ? "soon" : ""}" title="Due ${fmtD(iso)}: ${ops.dueDays} days after receipt, measured at ${esc(CONFIG.dueAt)}">${left < 0 ? `${-left}d overdue` : `${left}d left`}</span>`;
  }
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join("") || "?";
  const assignee = (r) => { const a = ops.assign[K(r)]; return a ? `<span class="assignee"><span class="avatar">${esc(initials(a))}</span>${esc(a)}</span>` : '<span class="unassigned">Unassigned</span>'; };
  function toast(html, ms = 3200) { const t = document.getElementById("toast"); t.innerHTML = html; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms); }
  function download(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0); }
  function scrollWithin(box, el, center) {
    if (!box || !el) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (center) box.scrollTop += r.top - b.top - b.height / 3;
    else if (r.top < b.top + 36) box.scrollTop -= b.top + 36 - r.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }
  const viewFn = (k) => { const v = CONFIG.views.find((x) => x[0] === k); return (r) => v[2](r, ops, K(r)); };
  const count = (k) => rowsAll().filter(viewFn(k)).length;
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  // Per-row derived values, computed once (the grid re-renders on every keystroke and sort).
  const memo = new WeakMap();
  function M(r) {
    let m = memo.get(r);
    if (!m) {
      const bad = kids(r).filter(CONFIG.bad);
      m = { bad, types: [...new Set(bad.map((c) => c.type))], res: CONFIG.status(r),
        text: `${r.id} ${r.who} ${kids(r).map((c) => c.id).join(" ")}`.toLowerCase() };
      memo.set(r, m);
    }
    return m;
  }

  // ---------- queue: shell (rare) + toolbar + grid (on filter/sort/select) ----------
  const SORTS = {
    id: (r) => r.id, who: (r) => String(r.who).toLowerCase(), received: (r) => r[CONFIG.dueFrom], due: (r) => due(r),
    result: (r) => M(r).res[2], kids: (r) => -M(r).bad.length, assignee: (r) => ops.assign[K(r)] || "~",
    wf: (r) => Object.keys(WF).indexOf(wfOf(r)),
  };
  function rows() {
    const f = viewFn(ui.view), q = ui.q.trim().toLowerCase();
    const list = rowsAll().filter((r) => f(r) && (!q || M(r).text.includes(q)));
    const [k, dir] = ui.sort, g = SORTS[k];
    return list.sort((a, b) => { const x = g(a), y = g(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  }
  const isOpenRow = (r) => ["open", "progress"].includes(wfOf(r));
  function renderQueue() {
    const all = rowsAll();
    page.innerHTML = `
      <div class="ph"><div><h1>${esc(CONFIG.entity.many)}</h1><p>${plural(all.length, CONFIG.entity.one.toLowerCase())} in ${esc(A.workspaces[ui.ws].label)} · <b>${all.filter(isOpenRow).length} open</b> (needs action, not yet resolved)</p></div>
        <div class="actions"><button class="btn" id="exp">${icon("download")} Export CSV</button></div></div>
      <div class="views">${CONFIG.views.slice(0, 5).map(([k, l, , cls]) => { const n = count(k); return `<button data-view="${k}" aria-pressed="${ui.view === k}">${esc(l)}<span class="n ${cls && n ? cls : ""}">${n}</span></button>`; }).join("")}
        ${CONFIG.views.length > 5 ? `<label class="moreviews ${CONFIG.views.slice(5).some((v) => v[0] === ui.view) ? "on" : ""}"><select id="more" aria-label="More views"><option value="">More views</option>${CONFIG.views.slice(5).map(([k, l]) => `<option value="${k}" ${ui.view === k ? "selected" : ""}>${esc(l)} (${count(k)})</option>`).join("")}</select></label>` : ""}</div>
      <div class="toolbar" id="toolbar"></div>
      <div class="card" id="gridcard"></div>`;
    page.querySelectorAll("[data-view]").forEach((b) => b.onclick = () => { ui.view = b.dataset.view; ui.kb = 0; ui.sel.clear(); renderQueue(); });
    const more = document.getElementById("more");
    if (more) more.onchange = () => { ui.view = more.value || "all"; ui.kb = 0; ui.sel.clear(); renderQueue(); };
    document.getElementById("exp").onclick = () => exportCsv(rows());
    renderToolbar(); renderGrid(); nav();
  }
  function renderToolbar() {
    const tb = document.getElementById("toolbar");
    if (!tb) return;
    tb.innerHTML = (ui.sel.size ? `<div class="bulk"><b>${ui.sel.size} selected</b><button class="btn sm" data-bulk="assign">${icon("user")} Assign to ${esc(ops.me || "me")}</button>
          <button class="btn sm" data-bulk="progress">Mark in progress</button><button class="btn sm" data-bulk="export">${icon("download")} Export</button>
          <button class="iconbtn" data-bulk="clear" aria-label="Clear selection" style="color:#fff">${icon("close")}</button></div>`
        : `<label class="filter">${icon("search")}<input id="q" type="search" placeholder="Filter" value="${esc(ui.q)}" autocomplete="off"></label>`)
      + `<div class="right"><span><kbd>j</kbd> <kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>x</kbd> select</span></div>`;
    const q = document.getElementById("q");
    if (q) q.oninput = debounce(() => { ui.q = q.value; ui.kb = 0; renderGrid(); }, 90);   // never rebuild the input being typed in
    tb.querySelectorAll("[data-bulk]").forEach((b) => b.onclick = () => bulk(b.dataset.bulk));
  }
  function renderGrid() {
    const card = document.getElementById("gridcard");
    if (!card) return;
    const list = rows();
    if (ui.kb >= list.length) ui.kb = Math.max(0, list.length - 1);
    const th = (k, l, cls = "") => `<th class="sortable ${cls}" data-sort="${k}" ${ui.sort[0] === k ? `aria-sort="${ui.sort[1] > 0 ? "ascending" : "descending"}"` : ""}>${l} ${icon("sort")}</th>`;
    const prev = (card.querySelector(".gridwrap") || {}).scrollTop || 0;
    card.innerHTML = `<div class="gridwrap"><table class="grid"><thead><tr><th class="cb"><input type="checkbox" id="selall" aria-label="Select all"></th>
        ${th("id", "ID")}${th("who", "Requester", "opt")}${th("received", "Received", "opt")}${th("due", "Due", "opt")}<th class="opt">Claim</th>${th("result", "Result")}${th("kids", esc(CONFIG.children.label))}${th("wf", "Status", "opt")}</tr></thead>
        <tbody>${list.map((r, i) => { const m = M(r);
          return `<tr data-id="${esc(r.id)}" class="${ui.open === r.id ? "cur" : ""} ${i === ui.kb && ui.open !== r.id ? "kb" : ""}">
          <td class="cb"><input type="checkbox" data-sel="${esc(r.id)}" ${ui.sel.has(r.id) ? "checked" : ""} aria-label="Select ${esc(r.id)}"></td>
          <td class="id">${esc(r.id)}</td><td class="email id opt">${esc(String(r.who).toLowerCase())}</td><td class="opt">${fmtD(r[CONFIG.dueFrom])}</td><td class="opt">${dueCell(r)}</td>
          <td class="opt claim">${esc(r.claim)}</td><td>${pill(r)}</td>
          <td><span class="recs"><span class="n ${m.bad.length ? "" : "zero"}">${m.bad.length}</span>${m.types.map((t) => `<span class="schip alive">${icon(t)}</span>`).join("")}</span></td>
          <td class="opt"><span class="wf ${wfOf(r)}">${WF[wfOf(r)]}</span></td></tr>`; }).join("")}</tbody></table>
        ${list.length ? "" : `<div class="empty">${icon("search")}<h3>Nothing matches</h3><p>Try another view or clear the filter.</p></div>`}</div>
      <div class="gridfoot"><span>${plural(list.length, "row")}${ui.view !== "all" || ui.q ? ` of ${rowsAll().length}` : ""}</span><span>Due = received + ${ops.dueDays} days · change in Settings</span></div>`;
    card.querySelector(".gridwrap").scrollTop = prev;
    card.querySelectorAll("[data-sort]").forEach((h) => h.onclick = () => { ui.sort = [h.dataset.sort, ui.sort[0] === h.dataset.sort ? -ui.sort[1] : 1]; renderGrid(); });
    card.querySelector("tbody").onclick = (e) => {      // one delegated handler for all rows
      const tr = e.target.closest("tr[data-id]"); if (!tr) return;
      const cb = e.target.closest("[data-sel]");
      if (cb) { cb.checked ? ui.sel.add(cb.dataset.sel) : ui.sel.delete(cb.dataset.sel); renderToolbar(); return; }
      if (!e.target.closest(".cb")) go(`#/queue/${ui.ws}/${tr.dataset.id}`);
    };
    document.getElementById("selall").onchange = (e) => { list.forEach((r) => e.target.checked ? ui.sel.add(r.id) : ui.sel.delete(r.id)); renderToolbar(); renderGrid(); };
    scrollWithin(card.querySelector(".gridwrap"), card.querySelector("tr.kb, tr.cur"));
  }
  function moveKb(list) {   // keyboard highlight without re-rendering
    document.querySelectorAll("#gridcard tr.kb").forEach((t) => t.classList.remove("kb"));
    const r = list[ui.kb], tr = r && document.querySelector(`#gridcard tr[data-id="${CSS.escape(String(r.id))}"]`);
    if (tr) { tr.classList.add("kb"); scrollWithin(document.querySelector("#gridcard .gridwrap"), tr); }
  }
  function bulk(kind) {
    const sel = rowsAll().filter((r) => ui.sel.has(r.id));
    if (kind === "export") exportCsv(sel);
    if (kind === "assign") { if (!ops.me) { const n = prompt("Your name (saved in this browser):", ""); if (!n || !n.trim()) return; ops.me = n.trim().slice(0, 40); } sel.forEach((r) => { ops.assign[K(r)] = ops.me; logAction(r, `Assigned to ${ops.me}`); }); }
    if (kind === "progress") sel.forEach((r) => { ops.wf[K(r)] = "progress"; logAction(r, "Status set to In progress"); });
    if (kind !== "export") ui.sel.clear();
    save(); renderQueue();
  }
  function exportCsv(list) {
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    download(`${CONFIG.appName.toLowerCase()}-${ui.ws}.csv`, [["id", "requester", "received", "claim", "result", "assignee", "status"].join(",")]
      .concat(list.map((r) => [r.id, r.who, r[CONFIG.dueFrom], r.claim, CONFIG.status(r)[1], ops.assign[K(r)] || "", WF[wfOf(r)]].map(q).join(","))).join("\n") + "\n", "text/csv");
    toast(`Exported ${plural(list.length, "row")}`);
  }

  // ---------- drawer ----------
  const drawer = document.getElementById("drawer");
  function openDrawer(r, full) {
    ui.open = r.id; drawer.className = `drawer open ${full ? "full" : ""}`; drawer.setAttribute("aria-hidden", "false"); document.body.classList.toggle("drawer-open", !full);
    if (full) { page.innerHTML = ""; page.appendChild(drawer); } else if (drawer.parentNode !== document.body) document.body.appendChild(drawer);
    renderDrawer(r, full);
  }
  function closeDrawer() { if (drawer.parentNode !== document.body) document.body.appendChild(drawer); drawer.className = "drawer"; drawer.setAttribute("aria-hidden", "true"); drawer.innerHTML = ""; document.body.classList.remove("drawer-open"); ui.open = null; ui.evOpen = null; }
  function renderDrawer(r, full) {
    const tabs = [["overview", "Overview"], ["kids", CONFIG.children.label, kids(r).length], ["plan", "Plan", (r.steps || []).length], ["evidence", "Evidence"], ["activity", "Activity"]];
    drawer.innerHTML = `<div class="dh">
        <div class="row1"><h2>${esc(r.id)}</h2>${pill(r)}<div class="tools">
          <a class="iconbtn" href="${full ? `#/queue/${ui.ws}/${esc(r.id)}` : `#/item/${ui.ws}/${esc(r.id)}`}" title="${full ? "Back to the queue" : "Open full page"}">${icon(full ? "cases" : "external")}</a>
          <a class="iconbtn" href="#/queue" title="Close (Esc)">${icon("close")}</a></div></div>
        <div class="meta"><span class="id">${esc(r.who)}</span><span>Received ${fmtDT(r[CONFIG.dueFrom])}</span><span>Due ${dueCell(r)}</span>
          <label>${icon("user")}<input id="d-assign" placeholder="Unassigned" value="${esc(ops.assign[K(r)] || "")}" aria-label="Assignee"></label>
          <label>Status <select id="d-wf">${Object.entries(WF).map(([k, v]) => `<option value="${k}" ${wfOf(r) === k ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
        <div class="acts">${CONFIG.open(r) ? `<button class="btn primary" id="a-task">${icon("ticket")} Create task</button>` : ""}<button class="btn" id="a-pack">${icon("download")} Export evidence</button></div>
        <div class="tabs">${tabs.map(([k, l, n]) => `<button data-tab="${k}" aria-selected="${ui.tab === k}">${esc(l)}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div></div>
      <div class="db" id="db">${tabBody(r)}</div>`;
    drawer.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { ui.tab = b.dataset.tab; ui.evOpen = null; renderDrawer(r, full); });
    const as = document.getElementById("d-assign");
    as.onchange = () => { const v = as.value.trim().slice(0, 40); if (v) ops.assign[K(r)] = v; else delete ops.assign[K(r)]; logAction(r, v ? `Assigned to ${v}` : "Unassigned"); save(); behind(); renderDrawer(r, full); };
    document.getElementById("d-wf").onchange = (e) => { ops.wf[K(r)] = e.target.value; logAction(r, `Status set to ${WF[e.target.value]}`); save(); behind(); renderDrawer(r, full); };
    const t = document.getElementById("a-task");
    if (t) t.onclick = () => { download(`${r.id}-task.json`, JSON.stringify({ id: r.id, steps: r.steps || [], due: new Date(due(r)).toISOString() }, null, 2), "application/json"); logAction(r, "Task exported (JSON; no ticketing system connected)"); toast("Task exported as JSON. No ticketing system is connected."); };
    document.getElementById("a-pack").onclick = () => { download(`${r.id}-evidence.json`, JSON.stringify({ row: r, evidence: kids(r).map((c) => A.evidence[c.ev]).filter(Boolean) }, null, 2), "application/json"); logAction(r, "Evidence exported"); toast("Evidence exported"); };
    wire(r, full);
  }
  const behind = () => { if (route.page === "queue") renderGrid(); nav(); };
  function tabBody(r) {
    if (ui.tab === "kids") return `<div class="card"><table class="sub"><thead><tr><th>${esc(CONFIG.children.label)}</th><th>Type</th><th>Required</th><th>State</th><th>Evidence</th><th></th></tr></thead><tbody>
      ${kids(r).map((c) => `<tr><td><span class="recid ${CONFIG.bad(c) ? "alive" : CONFIG.gone(c) ? "gone" : ""}"><span class="chip">${icon(c.type)}</span><span class="name">${esc(c.id)}</span></span></td>
        <td>${esc(c.type)}</td><td>${esc(c.required || "")}</td><td><span class="state ${CONFIG.bad(c) ? "bad" : ""}">${esc(c.state)}</span></td>
        <td>${c.ev ? `<button class="evlink" data-ev="${esc(c.ev)}">${esc(c.ev)}</button>` : "—"}</td>
        <td>${c.ok === true ? '<span class="pill green">OK</span>' : c.ok === false ? '<span class="pill red">Violation</span>' : '<span class="pill grey">Unverified</span>'}</td></tr>`).join("")}</tbody></table></div>`;
    if (ui.tab === "plan") return `<div class="card"><ol class="plan">${(r.steps || []).map((s) => `<li class="${esc(s.phase)}"><span class="no">${s.no}</span><span class="ph2">${esc(String(s.phase).toLowerCase())}</span><span class="what"><b>${esc(s.op)}</b> <span class="id">${esc(s.target)}</span></span><span>${s.ev ? `<button class="evlink" data-ev="${esc(s.ev)}">${esc(s.ev)}</button>` : ""}</span></li>`).join("") || '<li class="muted">No steps.</li>'}</ol></div>`;
    if (ui.tab === "evidence") {
      const ids = [...new Set(kids(r).map((c) => c.ev).filter(Boolean))];
      return `<div class="card"><table class="sub"><thead><tr><th>Evidence</th><th>Type</th><th>Captured</th></tr></thead><tbody>${ids.map((id) => { const e = A.evidence[id] || {};
        return `<tr class="evrow ${ui.evOpen === id ? "open" : ""}" data-evk="${esc(id)}"><td class="id">${esc(id)}</td><td>${icon(e.kind || "record")} ${esc(e.kind || "")}</td><td>${fmtDT(e.t)}</td></tr>
        ${ui.evOpen === id ? `<tr class="evdetail"><td colspan="3">${e.path && e.kind === "image" ? `<a class="evimg" href="${esc(e.path)}" target="_blank" rel="noopener"><img src="${esc(e.path)}" alt="${esc(id)}"></a>` : ""}<pre class="raw">${esc(e.text || "")}</pre></td></tr>` : ""}`; }).join("")}</tbody></table></div>`;
    }
    if (ui.tab === "activity") {
      const items = [{ t: r[CONFIG.dueFrom], i: "comment", text: "Received" }, { t: r[CONFIG.dueAt], i: "clock", text: `Checked: ${CONFIG.status(r)[1]}` }]
        .concat((ops.log[K(r)] || []).map((l) => ({ t: l.t, i: "user", text: l.text, sub: "This browser", user: 1 })))
        .concat((ops.comments[K(r)] || []).map((l) => ({ t: l.t, i: "comment", text: `${l.who} commented`, comment: l.text, user: 1 })))
        .sort((a, b) => (a.t < b.t ? 1 : -1));
      return `<div class="card"><div class="compose"><textarea id="cmt" placeholder="Add a comment (saved in this browser)"></textarea><button class="btn" id="cmt-add">Comment</button></div>
        <ul class="feed">${items.map((x) => `<li class="${x.user ? "user" : ""}"><span class="dot">${icon(x.i)}</span><div class="body">${esc(x.text)}${x.sub ? `<small>${esc(x.sub)}</small>` : ""}${x.comment ? `<div class="comment">${esc(x.comment)}</div>` : ""}</div><span class="when">${fmtDT(x.t)}</span></li>`).join("")}</ul></div>`;
    }
    const bad = kids(r).filter(CONFIG.bad);
    return `<div class="card"><div class="summary">
        <div><div class="k">Claim</div><div class="v">${esc(r.claim)}</div></div>
        <div><div class="k">Result</div><div class="v">${pill(r)}</div><div class="s">Checked ${fmtDT(r[CONFIG.dueAt])}</div></div>
        <div class="finding ${bad.length ? "" : "ok"}">${icon(bad.length ? "ghost" : "remediation")}<div>${bad.length ? `${plural(bad.length, CONFIG.children.label.toLowerCase().replace(/s$/, ""))} still in violation: ${bad.map((c) => esc(c.id)).join(", ")}.` : "Everything is as required."}</div></div></div></div>
      ${r.text ? `<div class="card"><div class="card-h">${icon("comment")} Original input</div><div class="card-b"><p class="reqtext">${esc(r.text)}</p></div></div>` : ""}
      ${(r.notes || []).length ? `<div class="card"><div class="card-h">Notes</div><ul class="notes-list">${r.notes.map((n) => `<li><span class="tag ${n.warn ? "warn" : ""}">${esc(n.kind)}</span><span>${esc(n.text)}</span></li>`).join("")}</ul></div>` : ""}`;
  }
  function wire(r, full) {
    const db = document.getElementById("db");
    db.querySelectorAll("[data-evk]").forEach((tr) => tr.onclick = () => { ui.evOpen = ui.evOpen === tr.dataset.evk ? null : tr.dataset.evk; renderDrawer(r, full); });
    drawer.querySelectorAll("[data-ev]").forEach((b) => b.onclick = () => { ui.tab = "evidence"; ui.evOpen = b.dataset.ev; renderDrawer(r, full); scrollWithin(document.getElementById("db"), document.querySelector("tr.evrow.open"), true); });
    const add = document.getElementById("cmt-add");
    if (add) add.onclick = () => { const t = document.getElementById("cmt").value.trim(); if (!t) return; (ops.comments[K(r)] = ops.comments[K(r)] || []).push({ t: new Date().toISOString(), text: t.slice(0, 2000), who: ops.me || "You" }); save(); renderDrawer(r, full); };
  }

  // ---------- overview & settings ----------
  function renderOverview() {
    const all = rowsAll(), pct = (a, b) => b ? Math.round((100 * a) / b) : 0;
    const byMonth = {};
    all.forEach((r) => { const m = String(r[CONFIG.dueFrom]).slice(0, 7); byMonth[m] = byMonth[m] || { red: 0, amber: 0, green: 0, grey: 0 }; byMonth[m][CONFIG.status(r)[0]]++; });
    const months = Object.keys(byMonth).sort(), max = Math.max(1, ...months.map((m) => Object.values(byMonth[m]).reduce((a, b) => a + b, 0)));
    page.innerHTML = `<div class="ph"><div><h1>Overview</h1><p>${esc(A.workspaces[ui.ws].label)} · ${plural(all.length, CONFIG.entity.one.toLowerCase())}</p></div></div>
      <div class="kpis">${CONFIG.kpis.map((k) => { const v = CONFIG.views.find((x) => x[0] === k), n = count(k);
        return `<div class="card kpi ${v[3] || ""}" data-go="${k}"><div class="k">${esc(v[1])}</div><div class="v">${n}</div><div class="s">${pct(n, all.length)}% of ${all.length}</div></div>`; }).join("")}</div>
      <div class="card"><div class="card-h">Result by month received<span class="r">${esc(CONFIG.entity.many.toLowerCase())}</span></div><div class="bars">
        ${months.map((m) => { const b = byMonth[m]; return `<div class="bar"><span>${esc(m)}</span><span class="track">${["red", "amber", "green", "grey"].map((c) => b[c] ? `<i class="c-${c}" style="width:${(100 * b[c]) / max}%"></i>` : "").join("")}</span><span class="num">${b.red + b.amber + b.green + b.grey}</span></div>`; }).join("")}</div></div>`;
    page.querySelectorAll("[data-go]").forEach((k) => k.onclick = () => { ui.view = k.dataset.go; go("#/queue"); });
  }
  function renderSettings() {
    page.innerHTML = `<div class="ph"><div><h1>Settings</h1><p>Stored in this browser only.</p></div></div><div class="card settings">
      <div class="row"><div><b>Deadline (days)</b><p>Due = received + this many days.</p></div><input id="s-due" type="number" min="1" max="365" value="${ops.dueDays}"></div>
      <div class="row"><div><b>Your name</b><p>Used for assignments and comments.</p></div><input id="s-me" value="${esc(ops.me)}" maxlength="40"></div></div>`;
    document.getElementById("s-due").onchange = (e) => { ops.dueDays = Math.max(1, Math.min(365, parseInt(e.target.value, 10) || CONFIG.dueDays)); save(); toast("Saved"); };
    document.getElementById("s-me").onchange = (e) => { ops.me = e.target.value.trim().slice(0, 40); save(); toast("Saved"); };
  }

  // ---------- shell, routing, keys ----------
  const NAV = [["overview", "Overview", "overview"], ["queue", CONFIG.entity.many, "cases"], ["settings", "Settings", "settings"]];
  function nav() {
    const p = route.page === "item" ? "queue" : route.page;
    document.getElementById("nav").innerHTML = NAV.map(([k, l, i]) => `<a href="#/${k}" ${p === k ? 'aria-current="page"' : ""}>${icon(i)}${esc(l)}${k === "queue" ? `<span class="cnt" title="Needs action and not yet resolved">${rowsAll().filter(isOpenRow).length} open</span>` : ""}</a>`).join("");
    document.getElementById("side-foot").innerHTML = `${plural(rowsAll().length, CONFIG.entity.one.toLowerCase())} in this workspace<br>Exported <b>${esc(String(A.generated_at || "").slice(0, 16).replace("T", " "))}</b>`;
  }
  const wsSel = document.getElementById("ws");
  wsSel.innerHTML = wsKeys.map((k) => `<option value="${esc(k)}">${esc(A.workspaces[k].label)}</option>`).join("");
  wsSel.onchange = () => { ui.ws = wsSel.value; ui.sel.clear(); go(route.page === "overview" ? "#/overview" : "#/queue"); };
  function go(h) { if (location.hash === h) route(); else location.hash = h; }
  function crumb(parts) { document.getElementById("crumb").innerHTML = parts.join('<span class="sep">/</span>'); }
  function route() {
    const h = location.hash || "#/queue";
    let m;
    if ((m = h.match(/^#\/(queue|item)\/([^/]+)\/(.+)$/)) && A.workspaces[m[2]]) {
      ui.ws = m[2]; wsSel.value = ui.ws;
      const r = rowsAll().find((x) => String(x.id) === decodeURIComponent(m[3]));
      if (!r) { go("#/queue"); return; }
      if (ui.open !== r.id) { ui.tab = "overview"; ui.evOpen = null; }
      route.page = m[1];
      crumb([`<a href="#/queue">${esc(CONFIG.entity.many)}</a>`, `<span class="id">${esc(r.id)}</span>`]);
      if (m[1] === "queue") { ui.open = r.id; ui.kb = Math.max(0, rows().findIndex((x) => x.id === r.id)); renderQueue(); }
      openDrawer(r, m[1] === "item"); nav(); return;
    }
    closeDrawer();
    route.page = (h.match(/^#\/(\w+)/) || [, "queue"])[1];
    crumb([esc({ overview: "Overview", settings: "Settings" }[route.page] || CONFIG.entity.many)]);
    if (route.page === "overview") renderOverview(); else if (route.page === "settings") renderSettings(); else { route.page = "queue"; renderQueue(); }
    nav();
  }
  const gq = document.getElementById("gq");
  gq.oninput = debounce(() => { ui.q = gq.value; ui.view = "all"; if (route.page !== "queue" || ui.open) go("#/queue"); else renderGrid(); }, 90);
  document.addEventListener("keydown", (e) => {
    const t = e.target, typing = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
    if (e.key === "Escape") { if (typing) t.blur(); else if (ui.open) go(route.page === "item" ? `#/queue/${ui.ws}/${ui.open}` : "#/queue"); return; }
    if (typing) return;
    if (e.key === "/") { e.preventDefault(); gq.focus(); return; }
    if (route.page !== "queue") return;
    const list = rows();
    if (e.key === "j" || e.key === "k") { ui.kb = Math.max(0, Math.min(list.length - 1, ui.kb + (e.key === "j" ? 1 : -1))); if (ui.open && list[ui.kb]) go(`#/queue/${ui.ws}/${list[ui.kb].id}`); else moveKb(list); e.preventDefault(); }
    else if (e.key === "Enter" && list[ui.kb]) go(`#/queue/${ui.ws}/${list[ui.kb].id}`);
    else if (e.key === "x" && list[ui.kb]) { const id = list[ui.kb].id; ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id); renderToolbar(); renderGrid(); }
  });
  window.addEventListener("hashchange", route);
  route();
})();
