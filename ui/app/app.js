/* Ghost Data: product UI over the exported audit results (../data.js).
   Audit facts (status, steps, records, evidence) come only from the export.
   Operational fields the dataset does not contain are derived (response due = received + 1 calendar month,
   GDPR Art. 12(3), judged at the audit cutoff) or entered by the user and kept in this browser only (assignee,
   workflow status, comments). Nothing is invented. All dataset text goes through esc(). */
(function () {
  "use strict";
  const G = window.GHOST;
  const page = document.getElementById("page");
  if (!G) { page.innerHTML = '<div class="empty"><h3>No data</h3><p>Run <code>.venv/bin/python ui/build_data.py</code> first.</p></div>'; return; }

  // ---------- local workspace state (this browser only) ----------
  const LS = "ghostdata.ops.v1";
  const OPS_DEFAULT = { assign: {}, wf: {}, comments: {}, log: {}, me: "", debug: false, cols: { assignee: false, recur: false } };
  let ops;
  try { ops = JSON.parse(localStorage.getItem(LS) || "{}"); } catch (e) { ops = {}; }
  ops = Object.assign(JSON.parse(JSON.stringify(OPS_DEFAULT)), ops);
  ops.cols = Object.assign({ assignee: false, recur: false }, ops.cols);
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(ops)); } catch (e) { /* private mode: state lasts for this tab only */ } };
  const ui = { ws: "eval", view: "all", q: "", sort: ["id", 1], sel: new Set(), kb: 0, open: null, tab: "overview", evOpen: null };
  const ck = (c) => `${ui.ws}:${c.id}`;
  function logAction(c, text) { (ops.log[ck(c)] = ops.log[ck(c)] || []).unshift({ t: new Date().toISOString(), text }); save(); }

  // ---------- vocab ----------
  const PRESENT = new Set(["PRESENT", "IDENTIFIABLE", "ACTIVE"]);
  const GONE = new Set(["ABSENT", "DISABLED", "BLOCKED"]);
  const SYS = { account_service: "Account", search_service: "Search index", analytics_platform: "Analytics", support_platform: "Support",
    export_service: "Export", integration_service: "Data flow", backup_service: "Backup", security_service: "Security log",
    identity_service: "Identity / tombstone", marketing_platform: "Marketing", object_storage: "File storage", legal_service: "Legal hold",
    email_delivery_service: "Email delivery", cache_service: "Cache" };
  const OPS = {
    REPORT_REMAINING_RECORD: "Record still present", REPORT_EXPOSED_PII: "Identifiers still exposed",
    REPORT_ACTIVE_DATA_FLOW: "Data flow still active", REPORT_RESTORE_RISK: "Backup can restore data",
    DISABLE_DATA_FLOW: "Disable data flow", BLOCK_RESTORE: "Block restore", DELETE_RECORD: "Delete record",
    REDACT_RECORD: "Redact identifiers", ANONYMIZE_RECORD: "Anonymize record",
    VERIFY_RECORD_ABSENT: "Verify absent", VERIFY_RECORD_PRESENT: "Verify retained", VERIFY_RECORD_REDACTED: "Verify redacted",
    VERIFY_RECORD_ANONYMIZED: "Verify anonymized", VERIFY_DATA_FLOW_DISABLED: "Verify flow disabled", VERIFY_RESTORE_BLOCKED: "Verify restore blocked",
  };
  const TARGET = { DELETE: "Delete", REDACT: "Redact", ANONYMIZE: "Anonymize", RETAIN: "Retain", DISABLE: "Disable", BLOCK: "Block restore" };
  const KIND = { db: "SQL snapshot", log: "Log file", record: "Record export", pdf: "PDF", image: "Screenshot", activity: "Workflow event" };
  const WF = { open: "Open", progress: "In progress", resolved: "Resolved", closed: "Closed" };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (n, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const sysIcon = (s) => icon(SYS[s] ? s : "record");
  const D = (iso) => new Date(iso);
  const DAY = 864e5;
  const fmtD = (t) => t ? new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";
  const fmtDT = (iso) => iso ? `${fmtD(iso)}, ${String(iso).slice(11, 16)}` : "—";
  const evKind = (eid) => (G.evidence[eid] || {}).kind || (String(eid).startsWith("activity_") ? "activity" : "record");
  const cases = () => G[ui.ws];
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const title = (s) => String(s).replace(/_/g, " ").toLowerCase().replace(/^./, (x) => x.toUpperCase());
  const isDel = (c) => c.status !== "NOT_APPLICABLE";
  const contradicted = (c) => c.reported_status === "COMPLETE" && c.status === "INCOMPLETE";
  const key = (s) => [s.phase, s.system_id, s.resource_id, s.operation, s.state, s.evidence_id].join("|");
  const exactMatch = (c) => c.gold && c.gold.status === c.status && JSON.stringify(c.gold.steps.map(key)) === JSON.stringify(c.steps.map(key));
  const goneState = (r) => GONE.has(r.state) || r.state === "REDACTED" || r.state === "ANONYMIZED";
  function addMonth(iso) {           // one calendar month later, clamped to the month's last day (31 Jan -> 28/29 Feb)
    const d = D(iso), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes());
  }

  // Everything per case is computed once (the grid re-renders on every keystroke and sort).
  const memo = new WeakMap();
  function M(c) {
    let m = memo.get(c);
    if (m) return m;
    const ids = (o) => [...new Set(c.steps.filter((s) => o.includes(s.operation)).map((s) => s.resource_id))];
    const surv = ids(["REPORT_REMAINING_RECORD", "REPORT_EXPOSED_PII"]), recur = ids(["REPORT_ACTIVE_DATA_FLOW", "REPORT_RESTORE_RISK"]);
    const sysOf = (rid) => (c.steps.find((s) => s.resource_id === rid) || {}).system_id || (c.resources.find((r) => r.id === rid) || {}).system;
    const res = !isDel(c) ? ["grey", "Not a deletion", 3] : contradicted(c) ? ["red", "Contradicted", 0] : c.status === "INCOMPLETE" ? ["amber", "Incomplete", 1] : ["green", "Verified", 2];
    const due = addMonth(c.requested_at);
    m = {
      surv, recur, res, due, pastDue: +D(c.audit_at) > due,
      survSys: [...new Set(surv.map(sysOf))], recurSys: [...new Set(recur.map(sysOf))],
      goneSys: [...new Set(c.resources.filter((r) => r.compliant === true && goneState(r)).map((r) => r.system))],
      review: c.flags.some((f) => /^(workflow_ambiguous|identity_conflict|no_resources_found|expected_)/.test(f)),
      text: `${c.id} ${c.email} ${c.resources.map((r) => r.id).join(" ")}`.toLowerCase(),
      n: +c.id.split("_")[1], sysOf,
    };
    memo.set(c, m);
    return m;
  }
  const survivors = (c) => M(c).surv, recur = (c) => M(c).recur, result = (c) => M(c).res;
  const pill = (c) => { const [cl, t] = result(c); return `<span class="pill ${cl}">${t}</span>`; };
  const wfOf = (c) => ops.wf[ck(c)] || (c.status === "INCOMPLETE" ? "open" : "closed");
  const isOpen = (c) => wfOf(c) === "open" || wfOf(c) === "progress";
  const DUE_RULE = "Response due = received + 1 calendar month (GDPR Art. 12(3)), judged at the audit cutoff";
  const dueCell = (c) => !isDel(c) ? '<span class="muted">—</span>'
    : `<span class="due" title="${DUE_RULE}">${fmtD(M(c).due)}</span>${M(c).pastDue ? ' <span class="tag warn" title="The audit cutoff is after the response deadline">past due at audit</span>' : ""}`;
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join("") || "?";
  const assigneeCell = (c) => { const a = ops.assign[ck(c)]; return a ? `<span class="assignee"><span class="avatar">${esc(initials(a))}</span>${esc(a)}</span>` : '<span class="unassigned">—</span>'; };
  const chip = (sys, kind) => `<span class="schip ${kind}" title="${esc(SYS[sys] || sys)}${kind === "ghost" ? ": deleted as required" : kind === "risk" ? ": can bring data back" : ": data still there"}">${sysIcon(sys)}</span>`;
  function toast(html, ms = 3200) { const t = document.getElementById("toast"); t.innerHTML = html; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms); }
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }
  function scrollWithin(box, el, center) {
    if (!box || !el) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (center) box.scrollTop += r.top - b.top - b.height / 3;
    else if (r.top < b.top + 36) box.scrollTop -= b.top + 36 - r.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  // ---------- views ----------
  // Main tabs stay few and in priority order; the rest live under "More views".
  const VIEWS = [
    ["all", "All cases", () => true, "", 1],
    ["contradicted", "Contradicted", contradicted, "red", 1],
    ["survives", "Data survives", (c) => survivors(c).length > 0, "", 1],
    ["review", "Needs review", (c) => M(c).review, "", 1],
    ["mine", "Assigned to me", (c) => ops.me && ops.assign[ck(c)] === ops.me, "", 1],
    ["recur", "Can recur", (c) => recur(c).length > 0, "", 0],
    ["verified", "Verified", (c) => c.status === "COMPLETE", "", 0],
    ["na", "Not a deletion", (c) => !isDel(c), "", 0],
    ["open", "Open", isOpen, "", 0],
  ];
  const viewOf = (k) => VIEWS.find((v) => v[0] === k) || VIEWS[0];
  const SORTS = {
    id: (c) => M(c).n, email: (c) => c.email.toLowerCase(), received: (c) => c.requested_at, due: (c) => M(c).due,
    result: (c) => result(c)[2], surv: (c) => -survivors(c).length, recur: (c) => -recur(c).length,
    assignee: (c) => ops.assign[ck(c)] || "~", wf: (c) => ["open", "progress", "resolved", "closed"].indexOf(wfOf(c)),
  };
  function rows() {
    const f = viewOf(ui.view)[2], q = ui.q.trim().toLowerCase();
    const list = cases().filter((c) => f(c) && (!q || M(c).text.includes(q)));
    const [k, dir] = ui.sort, g = SORTS[k];
    return list.sort((a, b) => { const x = g(a), y = g(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || (M(a).n - M(b).n); });
  }

  // ---------- Cases page: shell (rendered rarely) + grid (rendered on filter/sort/select) ----------
  function renderCases() {
    const all = cases(), open = all.filter(isOpen).length, na = all.filter((c) => !isDel(c)).length;
    const more = VIEWS.filter((v) => !v[4]);
    page.innerHTML = `
      <div class="ph"><div><h1>Cases</h1><p>${plural(all.length, "request")} · <b>${open} open</b> (incomplete, not yet resolved) · ${na} not deletion requests</p></div>
        <div class="actions"><button class="btn" id="exp">${icon("download")} Export CSV</button></div></div>
      <div class="views" role="tablist">${VIEWS.filter((v) => v[4]).map(([k, label, fn, cls]) => {
        const n = all.filter(fn).length;
        return `<button data-view="${k}" aria-pressed="${ui.view === k}">${label}<span class="n ${cls && n ? cls : ""}">${n}</span></button>`;
      }).join("")}
        <label class="moreviews ${more.some((v) => v[0] === ui.view) ? "on" : ""}"><select id="more" aria-label="More views">
          <option value="">More views</option>${more.map(([k, label, fn]) => `<option value="${k}" ${ui.view === k ? "selected" : ""}>${label} (${all.filter(fn).length})</option>`).join("")}</select></label></div>
      <div class="toolbar" id="toolbar"></div>
      <div class="card" id="gridcard"></div>`;
    page.querySelectorAll("[data-view]").forEach((b) => b.onclick = () => { ui.view = b.dataset.view; ui.kb = 0; ui.sel.clear(); renderCases(); });
    document.getElementById("more").onchange = (e) => { ui.view = e.target.value || "all"; ui.kb = 0; ui.sel.clear(); renderCases(); };
    document.getElementById("exp").onclick = () => exportCsv(rows());
    renderToolbar(); renderGrid(); updateNav();
  }
  function renderToolbar() {
    const tb = document.getElementById("toolbar");
    if (!tb) return;
    tb.innerHTML = ui.sel.size ? `<div class="bulk"><b>${ui.sel.size} selected</b>
          <button class="btn sm" data-bulk="assign">${icon("user")} Assign to ${esc(ops.me || "me")}</button>
          <button class="btn sm" data-bulk="progress">Mark in progress</button>
          <button class="btn sm" data-bulk="export">${icon("download")} Export</button>
          <button class="iconbtn" data-bulk="clear" aria-label="Clear selection" style="color:#fff">${icon("close")}</button></div>`
      : `<label class="filter">${icon("search")}<input id="q" type="search" placeholder="Filter by case, email or record" value="${esc(ui.q)}" autocomplete="off"></label>`;
    tb.innerHTML += `<details class="colmenu"><summary class="btn sm">Columns</summary><div class="menu">
        <label><input type="checkbox" data-col="recur" ${ops.cols.recur ? "checked" : ""}> Recurrence</label>
        <label><input type="checkbox" data-col="assignee" ${ops.cols.assignee ? "checked" : ""}> Assignee</label></div></details>
      <div class="right"><span><kbd>j</kbd> <kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>x</kbd> select</span></div>`;
    const q = document.getElementById("q");
    if (q) q.oninput = debounce(() => { ui.q = q.value; ui.kb = 0; renderGrid(); }, 90);
    tb.querySelectorAll("[data-bulk]").forEach((b) => b.onclick = () => bulk(b.dataset.bulk));
    tb.querySelectorAll("[data-col]").forEach((cb) => cb.onchange = () => { ops.cols[cb.dataset.col] = cb.checked; save(); renderGrid(); });
  }
  function renderGrid() {
    const card = document.getElementById("gridcard");
    if (!card) return;
    const list = rows();
    if (ui.kb >= list.length) ui.kb = Math.max(0, list.length - 1);
    const th = (k, label, cls = "") => `<th class="sortable ${cls}" data-sort="${k}" ${ui.sort[0] === k ? `aria-sort="${ui.sort[1] > 0 ? "ascending" : "descending"}"` : ""}>${label} ${icon("sort")}</th>`;
    const allSel = list.length && list.every((c) => ui.sel.has(c.id));
    const C = ops.cols;
    const prevScroll = (card.querySelector(".gridwrap") || {}).scrollTop || 0;
    card.innerHTML = `<div class="gridwrap"><table class="grid" aria-label="Cases">
        <thead><tr><th class="cb"><input type="checkbox" id="selall" aria-label="Select all" ${allSel ? "checked" : ""}></th>
          ${th("id", "Case")}${th("email", "Requester", "opt")}${th("received", "Received", "opt")}${th("due", "Response due", "opt")}<th class="opt">Workflow claim</th>${th("result", "Audit result")}
          ${th("surv", "Records")}${C.recur ? th("recur", "Recurrence", "opt") : ""}${C.assignee ? th("assignee", "Assignee", "opt") : ""}${th("wf", "Status", "opt")}</tr></thead>
        <tbody>${list.map((c, i) => {
          const m = M(c);
          return `<tr data-id="${esc(c.id)}" class="${ui.open === c.id ? "cur" : ""} ${i === ui.kb && ui.open !== c.id ? "kb" : ""}">
            <td class="cb"><input type="checkbox" data-sel="${esc(c.id)}" aria-label="Select ${esc(c.id)}" ${ui.sel.has(c.id) ? "checked" : ""}></td>
            <td class="id">${esc(c.id)}</td>
            <td class="email id opt" title="${esc(c.email)}">${esc(c.email.toLowerCase())}</td>
            <td class="opt">${fmtD(c.requested_at)}</td>
            <td class="opt">${dueCell(c)}</td>
            <td class="opt claim">${esc(title(c.reported_status))}</td>
            <td>${pill(c)}</td>
            <td><span class="recs">${m.surv.length ? `<span class="n">${m.surv.length}</span>` : '<span class="n zero">0</span>'}${m.survSys.map((s) => chip(s, "alive")).join("")}${m.recurSys.filter((s) => !m.survSys.includes(s)).map((s) => chip(s, "risk")).join("")}${m.goneSys.slice(0, 4).map((s) => chip(s, "ghost")).join("")}</span></td>
            ${C.recur ? `<td class="opt">${m.recur.length ? `<span class="risk">${m.recur.length}</span>` : '<span class="zero">—</span>'}</td>` : ""}
            ${C.assignee ? `<td class="opt">${assigneeCell(c)}</td>` : ""}
            <td class="opt"><span class="wf ${wfOf(c)}">${WF[wfOf(c)]}</span></td></tr>`;
        }).join("")}</tbody></table>
        ${list.length ? "" : `<div class="empty">${icon("search")}<h3>No case matches</h3><p>Try another view or clear the filter.</p></div>`}</div>
      <div class="gridfoot"><span>${plural(list.length, "case")}${ui.view !== "all" || ui.q ? ` of ${cases().length}` : ""}</span>
        <span class="glegend"><span class="schip alive">${icon("record")}</span> data still there <span class="schip risk">${icon("integration_service")}</span> can bring data back <span class="schip ghost">${icon("record")}</span> deleted as required · ${DUE_RULE}</span></div>`;
    card.querySelector(".gridwrap").scrollTop = prevScroll;
    card.querySelectorAll("[data-sort]").forEach((h) => h.onclick = () => { ui.sort = [h.dataset.sort, ui.sort[0] === h.dataset.sort ? -ui.sort[1] : 1]; renderGrid(); });
    card.querySelector("tbody").onclick = (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      const cb = e.target.closest("[data-sel]");
      if (cb) { cb.checked ? ui.sel.add(cb.dataset.sel) : ui.sel.delete(cb.dataset.sel); renderToolbar(); return; }
      if (e.target.closest(".cb")) return;
      go(`#/cases/${ui.ws}/${tr.dataset.id}`);
    };
    document.getElementById("selall").onchange = (e) => { list.forEach((c) => e.target.checked ? ui.sel.add(c.id) : ui.sel.delete(c.id)); renderToolbar(); renderGrid(); };
    scrollWithin(card.querySelector(".gridwrap"), card.querySelector("tr.kb, tr.cur"));
  }
  function moveKb(list) {   // keyboard highlight without re-rendering the grid
    document.querySelectorAll("#gridcard tr.kb").forEach((t) => t.classList.remove("kb"));
    const c = list[ui.kb];
    const tr = c && document.querySelector(`#gridcard tr[data-id="${c.id}"]`);
    if (tr) { tr.classList.add("kb"); scrollWithin(document.querySelector("#gridcard .gridwrap"), tr); }
  }
  function bulk(kind) {
    const sel = cases().filter((c) => ui.sel.has(c.id));
    if (kind === "clear") ui.sel.clear();
    else if (kind === "export") { exportCsv(sel); return; }
    else if (kind === "assign") { if (!ensureMe()) return; sel.forEach((c) => { ops.assign[ck(c)] = ops.me; logAction(c, `Assigned to ${ops.me}`); }); ops.cols.assignee = true; toast(`${plural(sel.length, "case")} assigned to ${esc(ops.me)}`); ui.sel.clear(); }
    else if (kind === "progress") { sel.forEach((c) => { ops.wf[ck(c)] = "progress"; logAction(c, "Status set to In progress"); }); toast(`${plural(sel.length, "case")} marked in progress`); ui.sel.clear(); }
    save(); renderCases();
  }
  function ensureMe() {
    if (ops.me) return true;
    const n = prompt("Your name, used for assignments (kept in this browser only):", "");
    if (!n || !n.trim()) return false;
    ops.me = n.trim().slice(0, 40); save(); return true;
  }
  function exportCsv(list) {
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [["case_id", "requester", "received", "response_due", "workflow_claim", "audit_result", "surviving_records", "recurrence_paths", "assignee", "status"].join(",")]
      .concat(list.map((c) => [c.id, c.email, c.requested_at, isDel(c) ? new Date(M(c).due).toISOString() : "", c.reported_status, result(c)[1], survivors(c).join(" "), recur(c).join(" "), ops.assign[ck(c)] || "", WF[wfOf(c)]].map(q).join(",")));
    download(`ghost-data-cases-${ui.ws}.csv`, lines.join("\n") + "\n", "text/csv");
    toast(`Exported ${plural(list.length, "case")}`);
  }

  // ---------- drawer ----------
  const drawer = document.getElementById("drawer");
  function openDrawer(c, full) {
    ui.open = c.id;
    drawer.className = `drawer open ${full ? "full" : ""}`;
    drawer.setAttribute("aria-hidden", "false");
    document.body.classList.toggle("drawer-open", !full);
    if (full) { page.innerHTML = ""; page.appendChild(drawer); } else if (drawer.parentNode !== document.body) document.body.appendChild(drawer);
    renderDrawer(c, full);
  }
  function closeDrawer() {
    if (drawer.parentNode !== document.body) document.body.appendChild(drawer);
    drawer.className = "drawer"; drawer.setAttribute("aria-hidden", "true"); drawer.innerHTML = "";
    document.body.classList.remove("drawer-open"); ui.open = null; ui.evOpen = null;
  }
  function renderDrawer(c, full) {
    const tabs = [["overview", "Overview"], ["records", "Records", c.resources.length], ["plan", "Remediation", c.steps.length], ["timeline", "Timeline"],
      ["evidence", "Evidence"], ["activity", "Activity", (ops.comments[ck(c)] || []).length || ""]];
    if (!isDel(c)) tabs.splice(1, 4);
    if (!tabs.some(([k]) => k === ui.tab)) ui.tab = "overview";
    drawer.innerHTML = `
      <div class="dh">
        <div class="row1"><h2>${esc(c.id)}</h2>${pill(c)}
          <div class="tools">${full ? `<a class="iconbtn" href="#/cases/${ui.ws}/${esc(c.id)}" title="Back to the queue">${icon("cases")}</a>` : `<a class="iconbtn" href="#/case/${ui.ws}/${esc(c.id)}" title="Open full page">${icon("external")}</a>`}
            <a class="iconbtn" href="#/cases" title="Close (Esc)">${icon("close")}</a></div></div>
        <div class="meta">
          <span class="id">${esc(c.email)}</span>
          <span>Received ${fmtD(c.requested_at)}</span>
          ${isDel(c) ? `<span>Response due ${dueCell(c)}</span>` : ""}
        </div>
        <div class="meta">
          <label>${icon("user")}<input id="d-assign" list="d-people" placeholder="Assign…" value="${esc(ops.assign[ck(c)] || "")}" aria-label="Assignee"></label>
          <datalist id="d-people">${[...new Set(Object.values(ops.assign).concat(ops.me ? [ops.me] : []))].map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
          <label>Status <select id="d-wf">${Object.entries(WF).map(([k, v]) => `<option value="${k}" ${wfOf(c) === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        </div>
        <div class="acts">
          ${c.status === "INCOMPLETE" ? `<button class="btn primary" id="a-task">${icon("ticket")} Create remediation task</button>` : ""}
          <button class="btn" id="a-pack">${icon("download")} Evidence pack</button>
          <button class="btn" id="a-reaudit">${icon("refresh")} Re-audit</button>
        </div>
        <div class="tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" data-tab="${k}" aria-selected="${ui.tab === k}">${l}${n !== undefined && n !== "" ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div>
      </div>
      <div class="db" id="db">${tabBody(c)}</div>`;
    drawer.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { ui.tab = b.dataset.tab; ui.evOpen = null; renderDrawer(c, full); });
    const as = document.getElementById("d-assign");
    as.onchange = () => { const v = as.value.trim().slice(0, 40); if (v) { ops.assign[ck(c)] = v; ops.cols.assignee = true; } else delete ops.assign[ck(c)]; logAction(c, v ? `Assigned to ${v}` : "Unassigned"); save(); refreshBehind(); renderDrawer(c, full); };
    document.getElementById("d-wf").onchange = (e) => { ops.wf[ck(c)] = e.target.value; logAction(c, `Status set to ${WF[e.target.value]}`); save(); refreshBehind(); renderDrawer(c, full); };
    const task = document.getElementById("a-task");
    if (task) task.onclick = () => exportTask(c, null, full);
    document.getElementById("a-pack").onclick = () => {
      const ev = {};
      c.resources.forEach((x) => x.marks.forEach((m) => { if (m.admissible) ev[m.ev] = Object.assign({ id: m.ev }, G.evidence[m.ev] || {}); }));
      download(`${c.id}-evidence-pack.json`, JSON.stringify({ case_id: c.id, request: { email: c.email, requested_at: c.requested_at, audit_at: c.audit_at, text: c.text },
        workflow_claim: c.reported_status, audit_result: c.status, steps: c.steps, records: c.resources.map((x) => ({ id: x.id, system: x.system, category: x.category, required: x.target, state_at_cutoff: x.state, evidence: x.ev, compliant: x.compliant })),
        evidence: Object.values(ev) }, null, 2), "application/json");
      logAction(c, "Evidence pack exported"); toast("Evidence pack exported");
    };
    document.getElementById("a-reaudit").onclick = () => {
      const cmd = `.venv/bin/python code/main.py --cases ${c.id} --investigate`;
      try { navigator.clipboard.writeText(cmd); } catch (e) { /* clipboard unavailable */ }
      toast(`Re-audit runs the pipeline on your machine; command copied: <code>${esc(cmd)}</code>`, 6000);
    };
    wireTab(c, full);
  }
  function exportTask(c, rid, full) {
    const pick = (s) => !rid || s.resource_id === rid;
    download(`${c.id}${rid ? "-" + rid : ""}-remediation-task.json`, JSON.stringify({ case_id: c.id, record: rid || undefined,
      title: rid ? `Remediate ${rid} for ${c.id}` : `Complete deletion for ${c.id}`, source: "Ghost Data audit export",
      findings: c.steps.filter((x) => x.phase === "FINDING" && pick(x)), steps: c.steps.filter((x) => x.phase !== "FINDING" && pick(x)),
      response_due: new Date(M(c).due).toISOString() }, null, 2), "application/json");
    logAction(c, `Remediation task exported${rid ? ` for ${rid}` : ""} (JSON; no ticketing system connected)`);
    toast("Remediation task exported as JSON. No ticketing system is connected in this workspace.");
    if (ui.tab === "activity") renderDrawer(c, full);
  }
  function refreshBehind() { if (currentPage() === "cases") renderGrid(); updateNav(); }

  function tabBody(c) {
    switch (ui.tab) {
      case "records": return recordsTab(c);
      case "plan": return planTab(c);
      case "timeline": return `<div class="card"><div class="card-h">Record state up to the audit cutoff<span class="r">${fmtDT(c.audit_at)}</span></div><div class="card-b">${timeline(c)}</div>
        <div class="legend"><span><i class="l-present"></i>Data present</span><span><i class="l-gone"></i>Gone</span><span><i class="l-obs"></i>Observation</span><span><i class="l-cited"></i>Cited evidence</span><span>Click a dot to open its evidence.</span></div></div>`;
      case "evidence": return evidenceTab(c);
      case "activity": return activityTab(c);
      default: return overviewTab(c);
    }
  }

  // Audit notes in customer language, with the records they mention linked.
  function noteItems(c) {
    const out = [], seen = new Set();
    const rec = (id) => `<button class="link id" data-goto-rec="${esc(id)}">${esc(id)}</button>`;
    const caseLink = (id) => `<a class="link id" href="#/cases/${ui.ws}/${esc(id)}">${esc(id)}</a>`;
    for (const f of c.flags) {
      const p = f.split(":");
      let t = null, k = null, warn = false;
      switch (p[0]) {
        case "workflow_ambiguous": k = "Held back"; warn = true; t = "A deletion-workflow event matches several requests equally, so it was not attributed to this one."; break;
        case "workflow_tie_broken": k = "Attribution"; t = "An account deletion was attributed to this request by its timing."; break;
        case "belongs_to_earlier_request": k = "Earlier request"; t = `${rec(p[1])} was found during this person's earlier request ${caseLink(p[2])} and is reported there.`; break;
        case "gone_before_request": k = "Already deleted"; t = `${rec(p[1])} was deleted before this request was made.`; break;
        case "identity_conflict": k = "Different person"; warn = true; t = `${rec(p[1])} shows another person's details, so it is not counted for this requester.`; break;
        case "earlier_account": case "other_case_account": case "owned_account_not_this_request": k = "Other account"; t = `${rec(p[1])} belongs to another of this person's requests.`; break;
        case "recreated_after_deletion": k = "Recreated"; t = `${rec(p[1])} was recreated after deletion by a sync or restore.`; break;
        case "state_basis": k = "Inferred"; warn = true; t = `${rec(p[1])}: ${p[3] === "restore_not_proven_blocked" ? "no restore block is shown, so restore is treated as possible" : p[3] === "flow_delivering" ? "the flow is seen delivering data, so it counts as active" : "state decided from indirect evidence"}.`; break;
        case "expected_account_missing": k = "Needs review"; warn = true; t = "No account record was found for this person."; break;
        case "expected_retained_missing": k = "Needs review"; warn = true; t = "No retained security record was found for this person."; break;
        case "no_resources_found": k = "Needs review"; warn = true; t = "No record could be tied to this person."; break;
        case "no_state_evidence": k = "No evidence"; warn = true; t = `${rec(p[1])} has no evidence of its state before the cutoff.`; break;
        default: break;
      }
      if (t && !seen.has(t)) { seen.add(t); out.push([k, t, warn]); }
    }
    return out;
  }

  function overviewTab(c) {
    const m = M(c);
    const [cl, label] = result(c);
    const res = (id) => c.resources.find((r) => r.id === id);
    const recRow = (id, kind) => {
      const r = res(id), sys = m.sysOf(id);
      const step = c.steps.find((s) => s.resource_id === id && s.phase === "FINDING");
      return `<li class="recrow"><span class="schip ${kind}">${sysIcon(sys)}</span>
        <span class="rr-main"><span class="id"><b>${esc(id)}</b></span><small>${esc(SYS[sys] || sys)} · ${esc(step ? OPS[step.operation] : (r && r.state) || "")}</small></span>
        ${step && step.evidence_id ? `<button class="evlink" data-ev="${esc(step.evidence_id)}" data-r="${esc(id)}">${icon(evKind(step.evidence_id))}${esc(step.evidence_id)}</button>` : "<span></span>"}
        ${c.status === "INCOMPLETE" ? `<button class="btn sm" data-task="${esc(id)}">${icon("ticket")} Task</button>` : ""}</li>`;
    };
    const notes = noteItems(c);
    const inv = c.investigator, adds = inv ? ((inv.proposal || {}).add || []) : [];
    const accepted = (a) => ((inv.decisions || []).find((x) => x.startsWith(`add ${a.resource_id} `)) || "").endsWith(": accepted");
    const nAcc = adds.filter(accepted).length;
    return `
      <div class="card"><div class="summary">
        <div><div class="k">Workflow claim</div><div class="v">${esc(title(c.reported_status))}</div><div class="s">Reported ${fmtDT(c.reported_at)}</div></div>
        <div><div class="k">Audit result at cutoff</div><div class="v"><span class="pill ${cl}">${label}</span></div><div class="s">Cutoff ${fmtDT(c.audit_at)}</div></div>
      </div>
      ${!isDel(c) ? `<div class="finding">${icon("info")}<div>The request does not ask for deletion, so no deletion audit applies.</div></div>`
        : c.status === "COMPLETE" ? `<div class="finding ok">${icon("remediation")}<div>All ${plural(c.resources.length, "linked record")} are in the state the policy requires at the cutoff.</div></div>`
        : `<ul class="recrows">${m.surv.map((id) => recRow(id, "alive")).join("")}${m.recur.filter((id) => !m.surv.includes(id)).map((id) => recRow(id, "risk")).join("")}</ul>`}
      </div>
      <div class="card"><div class="card-h">${icon("comment")} Original request<span class="r">${fmtDT(c.requested_at)}</span></div><div class="card-b"><p class="reqtext">${esc(c.text)}</p></div></div>
      ${notes.length ? `<div class="card"><div class="card-h">Audit notes</div><ul class="notes-list">${notes.map(([k, t, w]) => `<li><span class="tag ${w ? "warn" : ""}">${esc(k)}</span><span>${t}</span></li>`).join("")}</ul></div>` : ""}
      ${inv ? `<div class="card"><div class="card-h">Automated review${ops.debug ? `<span class="r">${plural(inv.calls, "model call")} · ${plural(inv.tool_calls, "tool call")}</span>` : ""}</div>
        <ul class="notes-list">${adds.length ? `<li><span>${nAcc ? `Found ${plural(nAcc, "additional record")}, verified and added.` : "No additional records found."}${adds.length - nAcc ? ` ${plural(adds.length - nAcc, "candidate link")} did not pass verification.` : ""}</span></li>`
          + adds.map((a, i) => `<li><span class="pill ${accepted(a) ? "green" : "grey"}">${accepted(a) ? "Added" : "Not verified"}</span><span class="id">${esc(a.resource_id)}</span><button class="link" data-proof="${i}">View proof</button></li>`).join("")
          : `<li><span>The wider evidence was searched; no additional records found.</span></li>`}${ops.debug && inv.error ? `<li><span class="muted">Stopped: ${esc(inv.error)}</span></li>` : ""}</ul>
        <div id="proof"></div></div>` : ""}
      ${c.gold ? `<div class="card"><div class="card-h">Public sample check</div><div class="card-b">${exactMatch(c) ? '<span class="pill green">Matches the expected answer</span>' : '<span class="pill amber">Differs from the expected answer</span>'}</div></div>` : ""}`;
  }

  function recordsTab(c) {
    const res = c.resources.slice().sort((a, b) => (b.compliant === false) - (a.compliant === false) || a.system.localeCompare(b.system));
    if (!res.length) return `<div class="card"><div class="empty">${icon("records")}<h3>No linked records</h3><p>No record could be tied to this person from the evidence.</p></div></div>`;
    return `<div class="card"><table class="sub"><thead><tr><th>Record</th><th>Policy</th><th>At cutoff</th><th>Evidence</th><th></th></tr></thead><tbody>
      ${res.map((r) => {
        const kind = r.compliant === false ? (PRESENT.has(r.state) ? "alive" : "") : goneState(r) ? "ghost" : "";
        return `<tr data-rec="${esc(r.id)}"><td><span class="recid"><span class="schip ${kind}" title="${esc(SYS[r.system] || r.system)}">${sysIcon(r.system)}</span><span class="name ${kind === "ghost" ? "muted" : ""}">${esc(r.id)}</span></span></td>
          <td>${esc(TARGET[r.target] || r.target)}</td>
          <td><span class="state ${r.compliant === false ? "bad" : ""}">${esc(title(r.state || "unknown"))}</span></td>
          <td>${r.ev ? `<button class="evlink" data-ev="${esc(r.ev)}" data-r="${esc(r.id)}">${icon(evKind(r.ev))}${esc(r.ev)}</button>` : '<span class="muted">—</span>'}</td>
          <td>${r.compliant === true ? '<span class="pill green">Compliant</span>' : r.compliant === false ? '<span class="pill red">Violation</span>' : '<span class="pill grey">Unverified</span>'}</td></tr>`;
      }).join("")}</tbody></table>
      <div class="legend"><span><span class="schip alive">${icon("record")}</span> data still there</span><span><span class="schip ghost">${icon("record")}</span> deleted as required</span><span>Click a record for its policy and history.</span></div></div>
      <div id="recdetail"></div>`;
  }

  function recordDetail(c, rid) {
    const r = c.resources.find((x) => x.id === rid);
    if (!r) return "";
    const rules = G.rules[r.category] || [];
    return `<div class="card"><div class="card-h">${sysIcon(r.system)} <span class="id">${esc(r.id)}</span><span class="r">${esc(SYS[r.system] || r.system)} · ${esc(r.category.replaceAll("_", " ").toLowerCase())}</span></div>
      <table class="sub"><thead><tr><th>Policy rule</th><th>Action</th><th>Condition</th></tr></thead><tbody>${rules.map((x) => `<tr><td class="id">${esc(x.rule_id)}</td><td>${esc(title(x.required_action))}</td><td>${esc(x.condition)}</td></tr>`).join("")}</tbody></table>
      <table class="sub"><thead><tr><th>Observed</th><th>Evidence</th><th>State</th></tr></thead><tbody>${r.marks.map((m) => `<tr class="${m.admissible ? "" : "late"}">
        <td>${fmtDT(m.t)}</td><td><button class="evlink" data-ev="${esc(m.ev)}" data-r="${esc(r.id)}">${icon(evKind(m.ev))}${esc(m.ev)}</button>${m.ev === r.ev && m.admissible ? ' <span class="tag">cited</span>' : ""}</td>
        <td><span class="state">${m.explicit ? esc(title(m.state)) : "Row missing"}</span>${m.copy && m.copy !== "primary" ? ` <span class="tag">${esc(m.copy)} copy</span>` : ""}${m.admissible ? "" : ' <span class="tag">after cutoff</span>'}</td></tr>`).join("")}</tbody></table></div>`;
  }

  function planTab(c) {
    if (!c.steps.length) return `<div class="card"><div class="empty">${icon("remediation")}<h3>No steps</h3></div></div>`;
    const ph = { FINDING: "Findings", REMEDIATION: "Remediation, in order", VERIFICATION: c.status === "COMPLETE" ? "Verified at the cutoff" : "Checks after remediation" };
    let last = "";
    return `<div class="card"><ol class="plan">${c.steps.map((s) => {
      const head = s.phase !== last ? `<li class="phase-h">${ph[s.phase]}</li>` : "";
      last = s.phase;
      return `${head}<li class="${s.phase}"><span class="no">${s.step_no}</span>
        <span class="what"><b>${esc(OPS[s.operation] || s.operation)}</b><span class="tgt">${sysIcon(s.system_id)}<span class="id">${esc(s.resource_id)}</span></span></span>
        <span>${s.evidence_id ? `<button class="evlink" data-ev="${esc(s.evidence_id)}" data-r="${esc(s.resource_id)}">${icon(evKind(s.evidence_id))}${esc(s.evidence_id)}</button>` : ""}</span></li>`;
    }).join("")}</ol></div>`;
  }

  function evidenceTab(c) {
    const all = [];
    c.resources.forEach((r) => r.marks.forEach((m, i) => all.push({ r, m, i })));
    all.sort((a, b) => (a.m.t < b.m.t ? -1 : 1));
    if (!all.length) return `<div class="card"><div class="empty">${icon("record")}<h3>No evidence</h3></div></div>`;
    const late = all.filter((x) => !x.m.admissible).length;
    return `<div class="card"><div class="card-h">Observations<span class="r">${all.length - late} before the cutoff · ${late} after (not used)</span></div>
      <table class="sub"><thead><tr><th>Observed</th><th>Evidence</th><th>Record</th><th>State</th></tr></thead><tbody>
      ${all.map(({ r, m, i }) => {
        const k = `${r.id}#${i}`, open = ui.evOpen === k;
        return `<tr class="evrow ${m.admissible ? "" : "late"} ${open ? "open" : ""}" data-evk="${esc(k)}"><td>${fmtD(m.t)}</td><td><span class="evname">${icon(evKind(m.ev))}<span class="id">${esc(m.ev)}</span></span>${m.ev === r.ev && m.admissible ? ' <span class="tag">cited</span>' : ""}</td>
          <td class="id">${esc(r.id)}</td><td><span class="state ${m.explicit && PRESENT.has(m.state) && r.target !== "RETAIN" ? "bad" : ""}">${m.explicit ? esc(title(m.state)) : "Row missing"}</span></td></tr>
          ${open ? `<tr class="evdetail"><td colspan="4">${evidenceDetail(r, m)}</td></tr>` : ""}`;
      }).join("")}</tbody></table></div>`;
  }
  function evidenceDetail(r, m) {
    const ev = G.evidence[m.ev] || {}, kind = evKind(m.ev);
    const lines = (G.lines[m.ev] || {})[r.id] || [];
    return `<dl class="kv"><dt>Source</dt><dd>${esc(KIND[kind])}${ev.path ? ` · <span class="id">${esc(ev.path)}</span>` : ""}</dd>
        <dt>Captured</dt><dd>${fmtDT(ev.t)} ${m.admissible ? "" : '<span class="tag warn">after the cutoff, not used</span>'}</dd>
        ${m.copy ? `<dt>Copy</dt><dd>${esc(m.copy)}</dd>` : ""}</dl>
      ${kind === "image" && ev.path ? `<a class="evimg" href="../../dataset/${esc(ev.path)}" target="_blank" rel="noopener"><img src="../../dataset/${esc(ev.path)}" alt="${esc(m.ev)}" loading="lazy"></a>` : ""}
      ${kind === "pdf" && ev.path ? `<p><a class="btn sm" href="../../dataset/${esc(ev.path)}" target="_blank" rel="noopener">${icon("pdf")} Open PDF</a></p>` : ""}
      <pre class="raw">${lines.length ? lines.map(esc).join("\n") : esc(m.x)}</pre>`;
  }

  function activityTab(c) {
    const items = [];
    items.push({ t: c.requested_at, icon: "comment", text: "Deletion request received", sub: c.email });
    items.push({ t: c.reported_at, icon: "activity", text: `Workflow reported ${title(c.reported_status)}` });
    items.push({ t: c.audit_at, icon: "clock", text: `Audit cutoff: ${result(c)[1]}`, sub: "Evidence captured after this time is not used" });
    (ops.log[ck(c)] || []).forEach((l) => items.push({ t: l.t, icon: "user", text: l.text, sub: "Saved in this browser", user: true }));
    (ops.comments[ck(c)] || []).forEach((l) => items.push({ t: l.t, icon: "comment", text: `${l.who || "You"} commented`, comment: l.text, user: true }));
    items.sort((a, b) => (a.t < b.t ? 1 : -1));
    return `<div class="card"><div class="compose"><textarea id="cmt" placeholder="Add a comment (saved in this browser)"></textarea><button class="btn" id="cmt-add">Comment</button></div>
      <ul class="feed">${items.map((x) => `<li class="${x.user ? "user" : ""}"><span class="dot">${icon(x.icon)}</span><div class="body">${esc(x.text)}${x.sub ? `<small>${esc(x.sub)}</small>` : ""}${x.comment ? `<div class="comment">${esc(x.comment)}</div>` : ""}</div><span class="when">${fmtDT(x.t)}</span></li>`).join("")}</ul></div>`;
  }

  function openEvidence(c, rid, i, full) {
    ui.tab = "evidence"; ui.evOpen = `${rid}#${i}`; renderDrawer(c, full);
    scrollWithin(document.getElementById("db"), document.querySelector("tr.evrow.open"), true);
  }
  function wireTab(c, full) {
    const db = document.getElementById("db");
    db.querySelectorAll("[data-rec]").forEach((tr) => tr.onclick = (e) => {
      if (e.target.closest("[data-ev]")) return;
      const box = document.getElementById("recdetail"); box.innerHTML = recordDetail(c, tr.dataset.rec);
      wireEvLinks(c, full); scrollWithin(db, box, true);
    });
    db.querySelectorAll("[data-goto-rec]").forEach((b) => b.onclick = () => {
      const r = c.resources.find((x) => x.id === b.dataset.gotoRec);
      if (!r) { toast(`${esc(b.dataset.gotoRec)} is not linked to this request; it is reported in the request named in the note.`); return; }
      ui.tab = "records"; renderDrawer(c, full);
      const box = document.getElementById("recdetail"); box.innerHTML = recordDetail(c, r.id); wireEvLinks(c, full); scrollWithin(document.getElementById("db"), box, true);
    });
    db.querySelectorAll("[data-task]").forEach((b) => b.onclick = () => exportTask(c, b.dataset.task, full));
    db.querySelectorAll("[data-evk]").forEach((tr) => tr.onclick = () => { ui.evOpen = ui.evOpen === tr.dataset.evk ? null : tr.dataset.evk; const st = db.scrollTop; renderDrawer(c, full); document.getElementById("db").scrollTop = st; });
    db.querySelectorAll("[data-proof]").forEach((b) => b.onclick = () => {
      const a = c.investigator.proposal.add[+b.dataset.proof];
      const line = (c.investigator.decisions || []).find((x) => x.startsWith(`add ${a.resource_id} `)) || "";
      const reason = (line.match(/: rejected \((.*)\)$/) || [])[1];
      document.getElementById("proof").innerHTML = `<div class="card-b" style="border-top:1px solid var(--border)"><b>${esc(a.pattern || "Proof chain")}</b>${reason ? `<div class="muted">Not verified: ${esc(reason)}</div>` : ""}</div>
        <ol class="chain">${(a.chain || []).map((h, j) => `<li><span class="muted">Step ${j + 1} · </span><span class="id">${esc(h.evidence_id)}</span><q>${esc(h.quote)}</q></li>`).join("")}</ol>`;
    });
    const add = document.getElementById("cmt-add");
    if (add) add.onclick = () => {
      const t = document.getElementById("cmt").value.trim();
      if (!t) return;
      (ops.comments[ck(c)] = ops.comments[ck(c)] || []).push({ t: new Date().toISOString(), text: t.slice(0, 2000), who: ops.me || "You" });
      save(); renderDrawer(c, full);
    };
    wireEvLinks(c, full);
    db.querySelectorAll(".tl .obs").forEach((g) => {
      g.onclick = () => openEvidence(c, g.dataset.r, +g.dataset.m, full);
      g.onmouseenter = (e) => showTip(g.getAttribute("aria-label"), e); g.onmousemove = moveTip; g.onmouseleave = hideTip;
    });
  }
  function wireEvLinks(c, full) {
    drawer.querySelectorAll("[data-ev]").forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      const r = c.resources.find((x) => x.id === b.dataset.r);
      const i = r ? r.marks.findIndex((m) => m.ev === b.dataset.ev) : -1;
      if (i < 0) { toast("This evidence is a workflow event; see the record's history."); return; }
      openEvidence(c, r.id, i, full);
    });
  }

  // ---------- timeline (presence vs absence), sized to the drawer ----------
  function timeline(c) {
    const res = c.resources.slice().sort((a, b) => (b.compliant === false) - (a.compliant === false) || a.id.localeCompare(b.id));
    if (!res.length) return '<p class="muted">No linked record.</p>';
    const W = Math.max(460, Math.min(1000, (drawer.clientWidth || 560) - 72));
    const LW = 128, END = 118, TOP = 30, RH = 46, BOT = 34, H = TOP + res.length * RH + BOT;
    const req = +D(c.requested_at), aud = +D(c.audit_at), span = Math.max(aud - req, 5 * DAY);
    const t0 = req - Math.max(0.9 * span, 10 * DAY), xc = W - END;
    const X = (t) => LW + Math.max(0, Math.min(1, (t - t0) / (aud - t0))) * (xc - LW);
    let body = "";
    res.forEach((r, i) => {
      const y = TOP + i * RH + RH / 2;
      const adm = r.marks.filter((m) => m.admissible);
      const pts = adm.filter((m, k) => m.explicit || k === adm.length - 1);
      for (let k = 0; k < pts.length; k++) {
        const a = Math.max(+D(pts[k].t), t0), b = k + 1 < pts.length ? +D(pts[k + 1].t) : aud;
        if (b <= t0) continue;
        const stt = k + 1 < pts.length ? pts[k].state : (r.state || pts[k].state);
        const cls = PRESENT.has(stt) ? (r.target === "RETAIN" ? "kept" : "present") : GONE.has(stt) ? "gone" : "treated";
        body += `<line x1="${X(a)}" x2="${X(b)}" y1="${y}" y2="${y}" class="seg ${cls}"/>`;
      }
      if (!pts.length) body += `<line x1="${LW}" x2="${xc}" y1="${y}" y2="${y}" class="seg unknown"/>`;
      adm.forEach((m) => {
        const j = r.marks.indexOf(m), x = X(+D(m.t));
        body += `<g class="obs ${m.ev === r.ev ? "cited" : ""}" data-r="${esc(r.id)}" data-m="${j}" aria-label="${esc(m.ev)} · ${esc(m.explicit ? title(m.state) : "Row missing")} · ${esc(fmtD(m.t))}">
          <rect x="${x - 8}" y="${y - 12}" width="16" height="24" fill="transparent"/><circle cx="${x}" cy="${y}" r="${m.ev === r.ev ? 4.5 : 3.2}" class="${m.explicit && !GONE.has(m.state) ? "o-full" : "o-empty"}"/></g>`;
      });
      const bad = r.compliant === false;
      body += `<g class="trk ${goneState(r) ? "gone" : ""}"><text class="t-id" x="0" y="${y - 2}">${esc(r.id)}</text><text class="t-sub" x="0" y="${y + 13}">${esc(SYS[r.system] || r.system)}</text></g>
        <g class="end ${bad ? "bad" : ""}"><text x="${xc + 10}" y="${y - 1}" class="e-head">${bad ? (r.target === "BLOCK" ? "Restorable" : r.target === "DISABLE" ? "Still active" : r.target === "REDACT" || r.target === "ANONYMIZE" ? "Identifiable" : "Still present") : r.compliant === true ? esc(title(r.state)) : "Not shown"}</text>
        <text x="${xc + 10}" y="${y + 13}" class="e-sub">${esc(r.ev || "no evidence")}</text></g>`;
    });
    const md = (t) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
    const tick = (t, label, row) => { const x = X(t); return `<line x1="${x}" x2="${x}" y1="${H - BOT}" y2="${H - BOT + 4}" class="tick"/><text x="${x}" y="${H - BOT + 16 + row * 12}" text-anchor="middle" class="t-axis">${label}</text>`; };
    const rep = +D(c.reported_at);
    return `<svg class="tl" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Record state up to the audit cutoff">
      <line x1="${LW}" x2="${xc}" y1="${H - BOT}" y2="${H - BOT}" class="axis"/>
      ${X(req) - LW > 70 ? tick(t0, md(t0), 0) : ""}${tick(req, `Requested ${md(req)}`, 0)}${rep < aud ? tick(rep, `Reported ${md(rep)}`, Math.abs(X(rep) - X(req)) < 110 ? 1 : 0) : ""}
      <line x1="${xc}" x2="${xc}" y1="${TOP - 12}" y2="${H - BOT + 4}" class="cutoff"/><text x="${xc}" y="${TOP - 16}" text-anchor="middle" class="t-cut">Audit cutoff ${md(aud)}</text>
      ${body}</svg>`;
  }

  // ---------- Overview ----------
  function renderOverview() {
    const all = cases(), del = all.filter(isDel);
    const claimed = del.filter((c) => c.reported_status === "COMPLETE");
    const con = all.filter(contradicted), surv = all.filter((c) => survivors(c).length), rec = all.filter((c) => recur(c).length);
    const ver = all.filter((c) => c.status === "COMPLETE");
    const bySys = {};
    all.forEach((c) => c.steps.filter((s) => ["REPORT_REMAINING_RECORD", "REPORT_EXPOSED_PII", "REPORT_ACTIVE_DATA_FLOW", "REPORT_RESTORE_RISK"].includes(s.operation)).forEach((s) => { bySys[s.system_id] = (bySys[s.system_id] || 0) + 1; }));
    const sysRows = Object.entries(bySys).sort((a, b) => b[1] - a[1]);
    const maxS = Math.max(1, ...sysRows.map((x) => x[1]));
    const byMonth = {};
    all.forEach((c) => { const m = c.requested_at.slice(0, 7); byMonth[m] = byMonth[m] || { red: 0, amber: 0, green: 0, grey: 0 }; byMonth[m][result(c)[0]]++; });
    const months = Object.keys(byMonth).sort();
    const maxM = Math.max(1, ...months.map((m) => Object.values(byMonth[m]).reduce((a, b) => a + b, 0)));
    const pct = (a, b) => b ? Math.round((100 * a) / b) : 0;
    const kpi = (view, k, v, s, cls = "") => `<div class="card kpi ${cls}" data-go="${view}" role="button" tabindex="0"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
    const f = (label, n, base, cls = "") => `<div class="step ${cls}"><span>${label}</span><span class="track"><i style="width:${pct(n, base)}%"></i></span><span class="num">${n}</span></div>`;
    const mon = (m) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
    const auds = all.map((c) => c.audit_at).sort();
    page.innerHTML = `<div class="ph"><div><h1>Overview</h1><p>${ui.ws === "eval" ? "Evaluation set" : "Public samples"} · ${plural(all.length, "request")} · audit cutoffs ${fmtD(auds[0])} to ${fmtD(auds[auds.length - 1])}</p></div></div>
      <div class="kpis">
        ${kpi("all", "Deletion requests", del.length, `of ${all.length} requests · ${all.length - del.length} were not deletions`)}
        ${kpi("verified", `${icon("remediation")} Verified complete`, `${pct(ver.length, del.length)}%`, `${ver.length} of ${del.length} deletion requests`)}
        ${kpi("contradicted", `${icon("mismatch")} Contradicted claims`, con.length, `${pct(con.length, claimed.length)}% of ${claimed.length} reported complete`, "red")}
        ${kpi("survives", `${icon("ghost")} Data survives`, surv.length, `cases · ${all.reduce((n, c) => n + survivors(c).length, 0)} records in total`)}
        ${kpi("recur", `${icon("integration_service")} Can recur`, rec.length, `cases · ${all.reduce((n, c) => n + recur(c).length, 0)} flows or backups`)}
      </div>
      <div class="ov">
        <div class="card"><div class="card-h">Workflow claims vs audit<span class="r">deletion requests</span></div><div class="funnel">
          ${f("Deletion requests", del.length, del.length)}${f("Reported complete by the workflow", claimed.length, del.length)}
          ${f("…of which the audit contradicts", con.length, del.length, "red")}${f("Verified complete by the audit", ver.length, del.length)}</div>
          <div class="caption"><b>${pct(con.length, claimed.length)}%</b> of the deletions the workflow called complete still had data or a way to bring it back. Only <b>${pct(ver.length, del.length)}%</b> of deletion requests are verified complete.</div></div>
        <div class="card"><div class="card-h">Open findings by system<span class="r">records and paths</span></div><div class="bars">
          ${sysRows.map(([s, n]) => `<div class="bar"><span>${sysIcon(s)} ${esc(SYS[s] || s)}</span><span class="track"><i class="c-ink" style="width:${(100 * n) / maxS}%"></i></span><span class="num">${n}</span></div>`).join("") || '<span class="muted">None</span>'}</div></div>
        <div class="card" style="grid-column:1/-1"><div class="card-h">Audit result by month received
          <span class="r legend2"><span><i class="c-red"></i>Contradicted</span><span><i class="c-amber"></i>Incomplete</span><span><i class="c-green"></i>Verified</span><span><i class="c-grey"></i>Not a deletion</span></span></div><div class="bars">
          ${months.map((m) => { const b = byMonth[m], tot = b.red + b.amber + b.green + b.grey; return `<div class="bar"><span>${mon(m)}</span><span class="track">${["red", "amber", "green", "grey"].map((k) => b[k] ? `<i class="c-${k}" style="width:${(100 * b[k]) / maxM}%" title="${b[k]}"></i>` : "").join("")}</span><span class="num">${tot}</span></div>`; }).join("")}</div></div>
      </div>`;
    page.querySelectorAll("[data-go]").forEach((k) => { k.onclick = () => { ui.view = k.dataset.go; go("#/cases"); }; k.onkeydown = (e) => { if (e.key === "Enter") k.click(); }; });
  }

  function renderPlaceholder(name, ic, text) {
    page.innerHTML = `<div class="ph"><div><h1>${name}</h1></div></div><div class="card"><div class="empty">${icon(ic)}<h3>Not part of this mockup yet</h3><p>${text}</p></div></div>`;
  }
  function renderSettings() {
    page.innerHTML = `<div class="ph"><div><h1>Settings</h1><p>Stored in this browser only.</p></div></div>
      <div class="card settings">
        <div class="row"><div><b>Response deadline</b><p>${DUE_RULE}.</p></div><span class="muted">1 calendar month</span></div>
        <div class="row"><div><b>Your name</b><p>Used for "Assign to me" and comments.</p></div><input id="s-me" value="${esc(ops.me)}" maxlength="40"></div>
        <div class="row"><div><b>Show developer details</b><p>Model and tool call counts of the automated review.</p></div><label><input type="checkbox" id="s-debug" ${ops.debug ? "checked" : ""}> Show</label></div>
        <div class="row"><div><b>Local data</b><p>Assignments, statuses and comments saved in this browser.</p></div><button class="btn" id="s-clear">Clear local data</button></div>
      </div>`;
    document.getElementById("s-me").onchange = (e) => { ops.me = e.target.value.trim().slice(0, 40); save(); toast("Saved"); };
    document.getElementById("s-debug").onchange = (e) => { ops.debug = e.target.checked; save(); toast("Saved"); };
    document.getElementById("s-clear").onclick = () => { if (confirm("Clear all local assignments, statuses and comments?")) { ops = JSON.parse(JSON.stringify(OPS_DEFAULT)); save(); toast("Local data cleared"); renderSettings(); updateNav(); } };
  }

  // ---------- tooltip ----------
  const tip = document.getElementById("tip");
  function showTip(t, e) { tip.textContent = t; tip.hidden = false; moveTip(e); }
  function moveTip(e) { tip.style.left = `${Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${e.clientY + 16}px`; }
  function hideTip() { tip.hidden = true; }

  // ---------- routing ----------
  function go(h) { if (location.hash === h) route(); else location.hash = h; }
  function currentPage() { const p = ((location.hash || "#/cases").match(/^#\/(\w+)/) || [, "cases"])[1]; return p; }
  function updateNav() {
    const p = currentPage() === "case" ? "cases" : currentPage();
    document.querySelectorAll("#nav a").forEach((a) => { if (a.dataset.page === p) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    const nOpen = cases().filter(isOpen).length;
    const cnt = document.getElementById("nav-open");
    cnt.textContent = `${nOpen} open`; cnt.title = "Open cases: incomplete and not yet resolved";
    document.getElementById("ws").value = ui.ws;
    document.getElementById("side-foot").innerHTML = `${plural(cases().length, "request")} in this workspace<br>Exported <b>${esc(String(G.generated_at).slice(0, 16).replace("T", " "))} UTC</b>`;
  }
  function crumb(parts) { document.getElementById("crumb").innerHTML = parts.map((p, i) => `${i ? '<span class="sep">/</span>' : ""}${p}`).join(""); }
  let lastPage = null;
  function route() {
    hideTip();
    const h = location.hash || "#/cases";
    let m;
    if ((m = h.match(/^#\/cases\/(eval|samples)\/(case_\d+)$/))) {
      const wsChanged = ui.ws !== m[1];
      ui.ws = m[1];
      const c = cases().find((x) => x.id === m[2]);
      if (!c) { closeDrawer(); renderCases(); return; }
      if (ui.open !== c.id) { ui.tab = "overview"; ui.evOpen = null; }
      ui.open = c.id; ui.kb = Math.max(0, rows().findIndex((x) => x.id === c.id));
      crumb(["Cases", `<span class="id">${esc(c.id)}</span>`]);
      openDrawer(c, false);
      if (lastPage !== "cases" || wsChanged || !document.getElementById("gridcard")) renderCases(); else { renderGrid(); updateNav(); }
      lastPage = "cases";
    } else if ((m = h.match(/^#\/case\/(eval|samples)\/(case_\d+)$/))) {
      ui.ws = m[1];
      const c = cases().find((x) => x.id === m[2]);
      if (!c) { go("#/cases"); return; }
      crumb([`<a href="#/cases">Cases</a>`, `<span class="id">${esc(c.id)}</span>`]);
      openDrawer(c, true); updateNav(); lastPage = "case";
    } else {
      closeDrawer();
      const p = (h.match(/^#\/(\w+)/) || [, "cases"])[1];
      const names = { overview: "Overview", records: "Records & systems", remediation: "Remediation", reports: "Reports", settings: "Settings" };
      crumb([names[p] || "Cases"]);
      if (p === "overview") renderOverview();
      else if (p === "records") renderPlaceholder("Records & systems", "records", "A cross-case view of every linked record by system, with surviving records first. The data is already in the export; this page is the next step.");
      else if (p === "remediation") renderPlaceholder("Remediation", "remediation", "A queue of remediation steps across cases, grouped by system, with flows and restores first.");
      else if (p === "reports") renderPlaceholder("Reports", "reports", "Exportable audit reports per case or period. For now, use “Evidence pack” in a case or “Export CSV” on Cases.");
      else if (p === "settings") renderSettings();
      else if (lastPage === "cases" && document.getElementById("gridcard")) renderGrid();
      else renderCases();
      lastPage = ["overview", "records", "remediation", "reports", "settings"].includes(p) ? p : "cases";
      updateNav();
    }
  }
  document.getElementById("ws").onchange = (e) => { ui.ws = e.target.value; ui.sel.clear(); ui.kb = 0; lastPage = null; e.target.blur(); go(currentPage() === "overview" ? "#/overview" : "#/cases"); };
  const gq = document.getElementById("gq");
  gq.oninput = debounce(() => {
    ui.q = gq.value; ui.view = "all"; ui.kb = 0;
    if (currentPage() !== "cases" || ui.open) go("#/cases"); else { const q = document.getElementById("q"); if (q) q.value = ui.q; renderGrid(); }
  }, 90);
  document.addEventListener("keydown", (e) => {
    const t = e.target, typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    if (e.key === "Escape") { if (typing) { t.blur(); return; } if (ui.open) go(currentPage() === "case" ? `#/cases/${ui.ws}/${ui.open}` : "#/cases"); return; }
    if (typing) return;
    if (e.key === "/") { e.preventDefault(); gq.focus(); return; }
    if (currentPage() !== "cases") return;
    const list = rows();
    if (e.key === "j" || e.key === "k") {
      ui.kb = Math.max(0, Math.min(list.length - 1, ui.kb + (e.key === "j" ? 1 : -1)));
      if (ui.open && list[ui.kb]) go(`#/cases/${ui.ws}/${list[ui.kb].id}`); else moveKb(list);
      e.preventDefault();
    } else if (e.key === "Enter" && list[ui.kb]) go(`#/cases/${ui.ws}/${list[ui.kb].id}`);
    else if (e.key === "x" && list[ui.kb]) { const id = list[ui.kb].id; ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id); renderToolbar(); renderGrid(); }
  });
  window.addEventListener("hashchange", route);
  route();
})();
