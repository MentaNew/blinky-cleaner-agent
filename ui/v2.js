/* Ghost Data · audit register, v2 mockup. Same data as v1 (ui/data.js); a different point of view:
   presence vs absence, red only for contradicted claims, serif for language and mono only for identifiers.
   All dataset text is untrusted: every string goes through esc() before it reaches the DOM. */
(function () {
  "use strict";
  const G = window.GHOST;
  const app = document.getElementById("app");
  if (!G) { app.innerHTML = '<div class="wrap"><p>No data. Run <code>.venv/bin/python ui/build_data.py</code> first.</p></div>'; return; }

  const st = { set: "eval", filter: "all", q: "", sel: 0 };
  const PRESENT = new Set(["PRESENT", "IDENTIFIABLE", "ACTIVE"]);
  const GONE = new Set(["ABSENT", "DISABLED", "BLOCKED"]);
  const NODE = {
    REPORT_REMAINING_RECORD: "still present", REPORT_EXPOSED_PII: "identifiers exposed",
    REPORT_ACTIVE_DATA_FLOW: "flow still active", REPORT_RESTORE_RISK: "restore possible",
    DISABLE_DATA_FLOW: "disable the flow", BLOCK_RESTORE: "block restore", DELETE_RECORD: "delete",
    REDACT_RECORD: "redact identifiers", ANONYMIZE_RECORD: "anonymize",
    VERIFY_RECORD_ABSENT: "absent", VERIFY_RECORD_PRESENT: "retained", VERIFY_RECORD_REDACTED: "redacted",
    VERIFY_RECORD_ANONYMIZED: "anonymized", VERIFY_DATA_FLOW_DISABLED: "flow disabled", VERIFY_RESTORE_BLOCKED: "restore blocked",
  };
  const TARGET = { DELETE: "must be deleted", REDACT: "must be redacted", ANONYMIZE: "must be anonymized", RETAIN: "must be kept",
    DISABLE: "must be disabled", BLOCK: "restore must be blocked" };
  const SYS = { account_service: "account", search_service: "search index", analytics_platform: "analytics", support_platform: "support",
    export_service: "export", integration_service: "data flow", backup_service: "backup", security_service: "security log",
    identity_service: "tombstone", marketing_platform: "marketing", object_storage: "file storage", legal_service: "legal hold",
    email_delivery_service: "email log", cache_service: "cache" };
  const KIND = { db: "SQL snapshot", log: "log file", record: "record export", pdf: "PDF document", image: "screenshot", activity: "workflow row" };
  const RULE_INFO = {
    "abstained": "A deletion-workflow row fits several cases equally well. Rather than guess which case it belongs to, the audit leaves that record out and keeps the computed status.",
    "timing tie-break": "Several cases could own this account delete; the delete-lag pattern learned from the public samples picked this case.",
    "earlier request": "This person made an earlier request. Evidence captured inside that earlier request's window belongs to it, so the record is reported there, not here.",
    "already gone": "The record was proven absent before this request and never seen again, so it was deleted earlier and is not part of this request.",
    "identity conflict": "The record's own content names a different person. Content beats a catalog or link claim, so it is not attributed to the requester.",
    "other account": "This person has another account handled by another request.",
    "recreated": "A connector or restore job repopulated the record after it was proven deleted, so it is present again.",
    "inferred state": "No explicit restore or sync setting was visible; code decided the state from what the evidence shows, and flagged it.",
    "expectation": "Every public answer has an account and usually a retained security record. When one is missing, the case goes to the investigator. Nothing is invented to fill the gap.",
    "nothing found": "No record could be tied to this person from the evidence.",
    "no evidence": "The record is linked to the person, but no evidence before the cutoff shows its state.",
    "classifier": "The model's reading of the request and the keyword rules disagreed; an explicit keyword match decided and the case was flagged.",
  };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const d = (iso) => new Date(iso);
  const fmt = (iso) => (iso ? String(iso).replace("T", " ").replace(/:\d\d(\.\d+)?(Z|\+00:00)$/, "").slice(0, 16) : "");
  const day = (iso) => (iso ? String(iso).slice(0, 10) : "");
  const md = (iso) => (iso ? String(iso).slice(5, 10) : "");
  const icon = (name) => `<svg class="ic" width="16" height="16" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const evKind = (eid) => (G.evidence[eid] || {}).kind || (String(eid).startsWith("activity_") ? "activity" : "record");
  const cases = () => G[st.set];
  const plural = (n, w, ws) => `${n} ${n === 1 ? w : ws || w + "s"}`;
  const isDeletion = (c) => c.status !== "NOT_APPLICABLE";
  const contradicted = (c) => c.reported_status === "COMPLETE" && c.status === "INCOMPLETE";
  const idsFor = (c, ops) => [...new Set(c.steps.filter((s) => ops.includes(s.operation)).map((s) => s.resource_id))];
  const survivors = (c) => idsFor(c, ["REPORT_REMAINING_RECORD", "REPORT_EXPOSED_PII"]);
  const returnPaths = (c) => idsFor(c, ["REPORT_ACTIVE_DATA_FLOW", "REPORT_RESTORE_RISK"]);
  const gone = (c) => c.status === "COMPLETE" ? idsFor(c, ["VERIFY_RECORD_ABSENT", "VERIFY_DATA_FLOW_DISABLED", "VERIFY_RESTORE_BLOCKED"]) : [];
  const key = (s) => [s.phase, s.system_id, s.resource_id, s.operation, s.state, s.evidence_id].join("|");
  const exactMatch = (c) => c.gold && c.gold.status === c.status && JSON.stringify(c.gold.steps.map(key)) === JSON.stringify(c.steps.map(key));
  const flagged = (c) => c.flags.some((f) => /^(workflow_ambiguous|identity_conflict|no_resources_found|expected_)/.test(f));
  const sortRes = (c) => c.resources.slice().sort((a, b) => (a.system + a.id).localeCompare(b.system + b.id));
  const word = (s) => String(s).replace("_", " ").toLowerCase();

  function ruleItems(c) {
    const out = [], seen = new Set();
    for (const f of c.flags) {
      const p = f.split(":");
      let k = null, t = null;
      switch (p[0]) {
        case "workflow_ambiguous": k = "abstained"; t = `A workflow row fits several cases; left out instead of guessed (<code>${esc(p.slice(1).join(":").split(",").join(", "))}</code>).`; break;
        case "workflow_tie_broken": k = "timing tie-break"; t = "The account delete was assigned to this case by delete-lag timing."; break;
        case "belongs_to_earlier_request": k = "earlier request"; t = `<code>${esc(p[1])}</code> is reported in the earlier request <a href="#/case/${st.set}/${esc(p[2])}">${esc(p[2])}</a>.`; break;
        case "gone_before_request": k = "already gone"; t = `<code>${esc(p[1])}</code> was already deleted before this request.`; break;
        case "identity_conflict": k = "identity conflict"; t = `<code>${esc(p[1])}</code> names someone else, so it is not attributed to the requester.`; break;
        case "earlier_account": case "other_case_account": case "owned_account_not_this_request": k = "other account"; t = `<code>${esc(p[1])}</code> belongs to another of this person's requests.`; break;
        case "recreated_after_deletion": k = "recreated"; t = `<code>${esc(p[1])}</code> was repopulated after deletion by <code>${esc(p[2])}</code>.`; break;
        case "state_basis": k = "inferred state"; t = `<code>${esc(p[1])}</code>: ${p[3] === "restore_not_proven_blocked" ? "no restore block is shown, so restore is treated as possible" : p[3] === "flow_delivering" ? "the flow is seen delivering, so it counts as active" : esc(p.slice(2).join(" "))}.`; break;
        case "expected_account_missing": k = "expectation"; t = "No account was found for this person."; break;
        case "expected_retained_missing": k = "expectation"; t = "No retained security record was found."; break;
        case "no_resources_found": k = "nothing found"; t = "No record could be tied to this person."; break;
        case "no_state_evidence": k = "no evidence"; t = `<code>${esc(p[1])}</code> has no evidence before the cutoff.`; break;
        case "classifier": if (/DISAGREE/.test(f)) { k = "classifier"; t = "The model and the keyword rules disagreed on what was asked."; } break;
        default: break;
      }
      if (k && !seen.has(t)) { seen.add(t); out.push([k, t]); }
    }
    return out;
  }
  function notes(c) {
    const m = { workflow_ambiguous: ["abstained", 1], belongs_to_earlier_request: ["earlier request", 0], gone_before_request: ["already gone", 0],
      identity_conflict: ["conflict", 1], recreated_after_deletion: ["recreated", 0], state_basis: ["inferred", 1],
      expected_account_missing: ["no account found", 1], expected_retained_missing: ["no audit record found", 1], no_resources_found: ["nothing found", 1] };
    const s = new Map();
    c.flags.forEach((f) => { const v = m[f.split(":")[0]]; if (v) s.set(v[0], v[1]); });
    if (c.investigator) s.set("investigated", 0);
    return [...s].map(([k, u]) => `<span class="note ${u ? "u" : ""}">${esc(k)}</span>`).join("");
  }

  // ---------- side panel (same contents as v1, quieter frame) ----------
  const panel = document.getElementById("panel");
  const P = { kind: document.getElementById("panel-kind"), title: document.getElementById("panel-title"),
    nav: document.getElementById("panel-nav"), body: document.getElementById("panel-body") };
  let lastFocus = null;
  function openPanel(kind, title, body, nav) {
    if (!panel.classList.contains("open")) lastFocus = document.activeElement;
    P.kind.innerHTML = kind; P.title.innerHTML = title; P.body.innerHTML = body; P.nav.innerHTML = nav || "";
    panel.classList.add("open"); panel.setAttribute("aria-hidden", "false");
    P.body.scrollTop = 0;
    document.getElementById("panel-close").focus({ preventScroll: true });
  }
  function closePanel() {
    if (!panel.classList.contains("open")) return;
    panel.classList.remove("open"); panel.setAttribute("aria-hidden", "true");
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }
  document.getElementById("panel-close").onclick = closePanel;

  function exhibitPanel(c, rid, idx, isClaim) {
    const r = c.resources.find((x) => x.id === rid);
    if (!r) return;
    const list = isClaim ? r.claims : r.marks;
    const m = list[idx];
    if (!m) return;
    const ev = G.evidence[m.ev] || {};
    const kind = evKind(m.ev);
    const cited = !isClaim && m.ev === r.ev && m.admissible;
    let art = "";
    if (kind === "image" && ev.path) art = `<a class="art" href="../dataset/${esc(ev.path)}" target="_blank" rel="noopener"><img src="../dataset/${esc(ev.path)}" alt="Screenshot ${esc(m.ev)}" loading="lazy"><span>open full size ↗</span></a>`;
    if (kind === "pdf" && ev.path) art = `<a class="doc" href="../dataset/${esc(ev.path)}" target="_blank" rel="noopener">${icon("pdf")} open the PDF ↗</a>`;
    const lines = (G.lines[m.ev] || {})[rid] || [];
    const status = isClaim ? "A workflow claim. It says what a job reported, not what the data looks like."
      : `${m.explicit ? `Shows the record <b>${esc(word(m.state))}</b>` : "The record's row is <b>missing</b> from this snapshot"}${m.copy && m.copy !== "primary" ? ` in the ${esc(m.copy)} copy` : ""}. ${m.admissible ? "Captured before the cutoff, so it counts." : "Captured after the cutoff, so it cannot decide this case."}${cited ? " The verdict cites it." : ""}`;
    const text = isClaim || !lines.length ? `<pre class="raw">${esc(m.x)}</pre>`
      : `<h4>${kind === "image" ? "Transcription" : "Lines in the file"}</h4><pre class="raw">${lines.map(esc).join("\n")}</pre>`;
    const body = `<p class="explain">${status}</p>
      <dl class="meta"><dt>Source</dt><dd>${icon(kind)} ${esc(KIND[kind] || kind)}${ev.path ? `<br><span class="id small">${esc(ev.path)}</span>` : ""}</dd>
        <dt>Captured</dt><dd class="id">${esc(fmt(ev.t)) || "—"}</dd><dt>Observed</dt><dd class="id">${esc(fmt(m.t))}</dd>
        <dt>Record</dt><dd><button class="link id" id="to-rec">${esc(r.id)}</button></dd></dl>
      ${art}${text}`;
    const nav = `<button data-nav-ex="${idx - 1}" ${idx <= 0 ? "disabled" : ""} aria-label="Previous exhibit">←</button><span class="id">${idx + 1}/${list.length}</span><button data-nav-ex="${idx + 1}" ${idx >= list.length - 1 ? "disabled" : ""} aria-label="Next exhibit">→</button>`;
    openPanel(isClaim ? "Workflow claim" : "Exhibit", `<span class="id">${esc(m.ev)}</span>`, body, nav);
    P.nav.querySelectorAll("[data-nav-ex]").forEach((b) => b.onclick = () => exhibitPanel(c, rid, +b.dataset.navEx, isClaim));
    document.getElementById("to-rec").onclick = () => recordPanel(c, rid);
  }

  function recordPanel(c, rid) {
    const r = c.resources.find((x) => x.id === rid);
    if (!r) return;
    const rules = G.rules[r.category] || [];
    const verdict = r.compliant === true ? "As required at the cutoff." : r.compliant === false ? `<b>Not as required:</b> ${esc(word(r.state))} at the cutoff.` : "Its state is not shown before the cutoff.";
    const hist = r.marks.map((m, i) => `<li><button data-ex="${i}" class="hist ${m.admissible ? "" : "late"} ${m.explicit && !GONE.has(m.state) ? "" : "gone"}">
        <span class="id">${esc(day(m.t))}</span>${icon(evKind(m.ev))}<span class="id">${esc(m.ev)}</span>
        <span>${m.explicit ? esc(word(m.state)) : "missing"}${m.ev === r.ev && m.admissible ? " · cited" : ""}</span></button></li>`).join("");
    const body = `<p class="explain">${esc(SYS[r.system] || r.system)}, ${esc(TARGET[r.target] || r.target)}. ${verdict}</p>
      <h4>Policy for ${esc(word(r.category))}</h4>
      <ul class="policy">${rules.map((x) => `<li><span class="id">${esc(x.rule_id)}</span><b>${esc(word(x.required_action))}</b><span>${esc(x.condition)}</span></li>`).join("") || "<li>No rule for this category.</li>"}</ul>
      <h4>History · ${plural(r.marks.length, "observation")}</h4><ul class="histlist">${hist || "<li>No observation.</li>"}</ul>`;
    openPanel("Record", `<span class="id">${esc(r.id)}</span>`, body);
    P.body.querySelectorAll("[data-ex]").forEach((b) => b.onclick = () => exhibitPanel(c, rid, +b.dataset.ex, false));
  }

  function rulePanel(c, k) {
    const items = ruleItems(c).filter(([kk]) => kk === k).map(([, t]) => `<li>${t}</li>`).join("");
    openPanel("Rule", esc(k), `<p class="explain">${esc(RULE_INFO[k] || "")}</p><h4>In this case</h4><ul class="plainlist">${items}</ul>`);
  }

  function proofPanel(c, i) {
    const a = c.investigator.proposal.add[i];
    const line = (c.investigator.decisions || []).find((x) => x.startsWith(`add ${a.resource_id} `)) || "";
    const ok = line.endsWith(": accepted");
    const reason = (line.match(/: rejected \((.*)\)$/) || [])[1] || "";
    const hops = (a.chain || []).map((h, j) => {
      const ev = G.evidence[h.evidence_id] || {};
      return `<li><span class="hop">hop ${j + 1} · <span class="id">${esc(h.evidence_id)}</span>${ev.t ? ` · captured ${esc(day(ev.t))}` : ""}</span><q>${esc(h.quote)}</q></li>`;
    }).join("");
    openPanel("Proof chain", `<span class="id">${esc(a.resource_id)}</span>`, `<p class="explain">${ok ? "Code checked every quote and <b>accepted</b> the link." : `Code <b>rejected</b> the link${reason ? `: ${esc(reason)}` : ""}.`}</p>
      <p class="pattern">${esc(a.pattern || "")}</p><ol class="chain">${hops || "<li>No chain given.</li>"}</ol>
      ${a.reason ? `<details class="notes"><summary>The model's reason</summary>${esc(a.reason)}</details>` : ""}`);
  }

  // ---------- register ----------
  const FILTERS = [
    ["all", "all", () => true],
    ["contradicted", "claim contradicted", contradicted],
    ["survives", "data survives", (c) => survivors(c).length > 0],
    ["returns", "can come back", (c) => returnPaths(c).length > 0],
    ["complete", "complete", (c) => c.status === "COMPLETE"],
    ["na", "not deletions", (c) => c.status === "NOT_APPLICABLE"],
    ["investigated", "investigated", (c) => !!c.investigator],
    ["flagged", "flagged", flagged],
  ];
  const count = (f) => cases().filter(FILTERS.find((x) => x[0] === f)[2]).length;
  function visible() {
    const f = FILTERS.find((x) => x[0] === st.filter)[2];
    const q = st.q.trim().toLowerCase();
    return cases().filter((c) => f(c) && (!q || c.id.includes(q) || c.email.toLowerCase().includes(q)));
  }
  function claimCell(c) {
    if (contradicted(c)) return `<span class="contra"><s>complete</s></span> <span class="found">not complete</span>`;
    if (c.status === "NOT_APPLICABLE") return '<span class="found na">not a deletion request</span>';
    const same = (c.reported_status === "COMPLETE") === (c.status === "COMPLETE");
    return `<span class="said">${esc(word(c.reported_status))}</span> <span class="arrow">→</span> <span class="found ${same && c.status === "COMPLETE" ? "ok" : ""}">${c.status === "COMPLETE" ? (c.reported_status === "COMPLETE" ? "confirmed" : "complete") : "incomplete"}</span>`;
  }
  function survivedCell(c) {
    const s = survivors(c), r = returnPaths(c), g = gone(c);
    const ids = (xs, cls) => xs.slice(0, 3).map((x) => `<span class="id ${cls}">${esc(x)}</span>`).join(" ") + (xs.length > 3 ? ` <span class="more">+${xs.length - 3}</span>` : "");
    const parts = [];
    if (s.length) parts.push(ids(s, "solid"));
    if (r.length) parts.push(`<span class="via">can return via</span> ${ids(r, "solid")}`);
    if (!parts.length && g.length) parts.push(ids(g, "ghost"));
    return parts.join(" ");
  }

  function renderRegister() {
    const all = cases();
    const del = all.filter(isDeletion);
    const said = del.filter((c) => c.reported_status === "COMPLETE").length;
    const fb = (f, text) => `<button class="fl ${st.filter === f ? "on" : ""}" data-f="${f}">${text}</button>`;
    const gold = st.set === "samples" ? all.filter(exactMatch).length : null;
    const rows = visible();
    if (st.sel >= rows.length) st.sel = Math.max(0, rows.length - 1);
    app.innerHTML = `
      <div class="wrap">
        <div class="bar">
          <span class="seg" role="group" aria-label="Dataset">
            <button data-set="eval" aria-pressed="${st.set === "eval"}">Evaluation set</button>
            <button data-set="samples" aria-pressed="${st.set === "samples"}">Public samples</button>
          </span>
          <span class="keys"><kbd>j</kbd> <kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>/</kbd> search</span>
        </div>
        <p class="funnel">${all.length} requests. ${fb("na", `${all.length - del.length} were not deletion requests`)}.
          Of the other ${del.length}, the workflow reported ${said} as complete, and
          ${fb("contradicted", `<b class="contra-n">${count("contradicted")}</b> of those were not`)}.
          Data survives in ${fb("survives", `${count("survives")} cases`)};
          in ${fb("returns", `${count("returns")}`)}, a flow or backup can bring it back.
          ${gold !== null ? `<span class="gold">${gold} of ${all.length} match the expected answer step for step.</span>` : ""}</p>
        <div class="filters" role="group" aria-label="Filter cases">
          <span class="lbl">Show</span>
          ${FILTERS.map(([k, label]) => `<button data-f="${k}" aria-pressed="${st.filter === k}">${label} <span class="n">${count(k)}</span></button>`).join("")}
          <input class="search" id="q" type="search" placeholder="case or email" value="${esc(st.q)}" aria-label="Search case or email">
        </div>
        <table class="reg" aria-label="Cases">
          <thead><tr><th>Case</th><th class="c-who">Requester</th><th>Workflow said → audit found</th><th>What survived</th><th class="c-notes">Notes</th>${st.set === "samples" ? "<th>Expected</th>" : ""}</tr></thead>
          <tbody>${rows.map((c, i) => `
            <tr data-id="${esc(c.id)}" class="${i === st.sel ? "sel" : ""} ${contradicted(c) ? "is-contra" : ""}">
              <td class="id">${esc(c.id)}</td>
              <td class="id c-who" title="${esc(c.email)}">${esc(c.email.toLowerCase())}</td>
              <td class="claim">${claimCell(c)}</td>
              <td class="surv">${survivedCell(c)}</td>
              <td class="c-notes">${notes(c)}</td>
              ${st.set === "samples" ? `<td class="exp">${exactMatch(c) ? "exact" : '<span class="differs">differs</span>'}</td>` : ""}
            </tr>`).join("")}</tbody>
        </table>
        ${rows.length ? "" : '<p class="empty">No case matches.</p>'}
      </div>`;
    app.querySelectorAll("[data-set]").forEach((b) => b.onclick = () => { st.set = b.dataset.set; st.sel = 0; renderRegister(); });
    app.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => {
      st.filter = b.classList.contains("fl") && st.filter === b.dataset.f ? "all" : b.dataset.f; st.sel = 0; renderRegister();
    });
    const q = document.getElementById("q");
    q.oninput = () => { st.q = q.value; st.sel = 0; const pos = q.selectionStart; renderRegister(); const n = document.getElementById("q"); n.focus(); n.setSelectionRange(pos, pos); };
    app.querySelectorAll("tbody tr").forEach((tr) => tr.onclick = () => go(`#/case/${st.set}/${tr.dataset.id}`));
    const selRow = app.querySelector("tr.sel");
    if (selRow && document.activeElement !== q) selRow.scrollIntoView({ block: "nearest" });
  }

  // ---------- timeline: built around what survived ----------
  function timeline(c) {
    const res = sortRes(c).sort((a, b) => (b.compliant === false) - (a.compliant === false));
    if (!res.length) return "";
    const W = Math.max(760, Math.min(1124, (app.clientWidth || 1180) - 56));
    const LW = 190, END = 300, TOP = 18, RH = 54, BOT = 34;
    const H = TOP + res.length * RH + BOT;
    const DAY = 864e5, req = +d(c.requested_at), aud = +d(c.audit_at);
    const span = Math.max(aud - req, 5 * DAY);
    const t0 = req - Math.max(0.9 * span, 10 * DAY), t1 = aud;
    const xc = W - END;
    const X = (t) => LW + Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) * (xc - LW);
    let late = 0;
    let body = "";
    res.forEach((r, i) => {
      const y = TOP + i * RH + RH / 2;
      const bad = r.compliant === false;
      const adm = r.marks.filter((m) => m.admissible);
      late += r.marks.length - adm.length;
      // state segments from each admissible observation to the next; the last one runs to the cutoff with the audited state
      const pts = adm.filter((m) => m.explicit || adm.indexOf(m) === adm.length - 1);
      for (let k = 0; k < pts.length; k++) {
        const a = Math.max(+d(pts[k].t), t0), b = k + 1 < pts.length ? +d(pts[k + 1].t) : aud;
        if (b <= t0) continue;
        const stt = k + 1 < pts.length ? pts[k].state : (r.state || pts[k].state);
        const cls = PRESENT.has(stt) ? (r.target === "RETAIN" ? "seg kept" : "seg present") : GONE.has(stt) ? "seg gone" : "seg treated";
        body += `<line x1="${X(a)}" x2="${X(b)}" y1="${y}" y2="${y}" class="${cls}"/>`;
      }
      if (!pts.length) body += `<line x1="${LW}" x2="${xc}" y1="${y}" y2="${y}" class="seg unknown"/>`;
      adm.forEach((m) => {
        const j = r.marks.indexOf(m);
        const x = X(+d(m.t));
        const cited = m.ev === r.ev;
        body += `<g class="obs ${cited ? "cited" : ""}" data-r="${esc(r.id)}" data-m="${j}" tabindex="0" role="button" aria-label="${esc(m.ev)} ${esc(m.explicit ? m.state : "missing")} ${esc(day(m.t))}">
          <rect x="${x - 8}" y="${y - 12}" width="16" height="24" fill="transparent"/><circle cx="${x}" cy="${y}" r="${cited ? 4.5 : 3}" class="${m.explicit && !GONE.has(m.state) ? "o-full" : "o-empty"}"/></g>`;
      });
      // label column: the record id is solid if data survives, faded if it is gone
      const goneNow = GONE.has(r.state) || r.state === "REDACTED" || r.state === "ANONYMIZED";
      body += `<g class="trk ${bad ? "bad" : goneNow ? "faded" : ""}" data-rec="${esc(r.id)}" role="button" tabindex="0">
        <rect x="0" y="${y - RH / 2 + 2}" width="${LW - 14}" height="${RH - 4}" fill="transparent"/>
        <text class="t-id" x="0" y="${y - 2}">${esc(r.id)}</text><text class="t-sub" x="0" y="${y + 14}">${esc(SYS[r.system] || r.system)}, ${esc((TARGET[r.target] || "").replace(/^must be /, "to be "))}</text></g>`;
      // end label at the cutoff: the finding, large when it is a violation
      const cm = r.marks.find((m) => m.ev === r.ev && m.admissible);
      const evTxt = r.ev ? `${r.ev}${cm ? ` · ${md(cm.t)}` : ""}` : "no evidence";
      const head = bad ? (PRESENT.has(r.state) ? (r.target === "DISABLE" ? "still active" : r.target === "BLOCK" ? "can still be restored" : r.target === "REDACT" || r.target === "ANONYMIZE" ? "still identifiable" : "still present") : word(r.state || "unknown"))
        : r.compliant === true ? word(r.state) : "not shown";
      body += `<g class="end ${bad ? "bad" : ""}" data-rec="${esc(r.id)}" role="button" tabindex="0"><text x="${xc + 16}" y="${y + (bad ? 1 : 0)}" class="e-head">${esc(head)}</text>
        <text x="${xc + 16}" y="${y + 16}" class="e-sub">${esc(evTxt)}</text></g>`;
    });
    const tick = (t, label, row) => { const x = X(t); return `<line x1="${x}" x2="${x}" y1="${H - BOT}" y2="${H - BOT + 5}" class="tick"/><text x="${x}" y="${H - BOT + 17 + row * 12}" text-anchor="middle" class="t-axis">${label}</text>`; };
    const xr = X(req), xp = X(+d(c.reported_at));
    return `<svg class="tl" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="What each record looked like up to the audit cutoff">
      <line x1="${LW}" x2="${xc}" y1="${H - BOT}" y2="${H - BOT}" class="axis"/>
      ${tick(t0, md(new Date(t0).toISOString()), 0)}${tick(req, `requested ${md(c.requested_at)}`, 0)}${+d(c.reported_at) < aud ? tick(+d(c.reported_at), `reported ${md(c.reported_at)}`, Math.abs(xp - xr) < 110 ? 1 : 0) : ""}
      <line x1="${xc}" x2="${xc}" y1="${TOP - 10}" y2="${H - BOT + 5}" class="cutoff"/>
      <text x="${xc}" y="${H - BOT + 17}" text-anchor="middle" class="t-cut">cutoff ${esc(fmt(c.audit_at).slice(5))}</text>
      ${body}</svg>
      <p class="caption">Thick line: the data is there. Faint dotted line: gone. Dots are observations; click one for its evidence.${late ? ` ${plural(late, "later observation")} captured after the cutoff ${late === 1 ? "is" : "are"} left out.` : ""}</p>`;
  }

  // ---------- plan: one chain per record ----------
  function chains(c) {
    if (!isDeletion(c)) return "";
    const groups = new Map();
    c.steps.forEach((s) => { if (!groups.has(s.resource_id)) groups.set(s.resource_id, []); groups.get(s.resource_id).push(s); });
    const isGate = (g) => g.some((s) => ["DISABLE_DATA_FLOW", "BLOCK_RESTORE", "REPORT_ACTIVE_DATA_FLOW", "REPORT_RESTORE_RISK", "VERIFY_DATA_FLOW_DISABLED", "VERIFY_RESTORE_BLOCKED"].includes(s.operation));
    const firstRem = (g) => Math.min(...g.filter((s) => s.phase === "REMEDIATION").map((s) => s.step_no), 1e9);
    const list = [...groups.entries()].sort((a, b) => (isGate(b[1]) - isGate(a[1])) || (firstRem(a[1]) - firstRem(b[1])) || (a[1][0].step_no - b[1][0].step_no));
    const node = (s) => `<span class="node ${s.phase.toLowerCase()}"><span class="no">${s.step_no}</span>${s.phase === "VERIFICATION" ? "check " : ""}${esc(NODE[s.operation] || s.operation)}${s.evidence_id ? ` <button class="evref id" data-ev-r="${esc(s.resource_id)}" data-ev="${esc(s.evidence_id)}">${esc(s.evidence_id)}</button>` : ""}</span>`;
    const row = ([rid, ss]) => `<li class="${isGate(ss) ? "gate" : ""}"><button class="rid id" data-rec="${esc(rid)}">${esc(rid)}</button>
      <span class="flow">${ss.slice().sort((a, b) => a.step_no - b.step_no).map(node).join('<span class="to">→</span>')}</span></li>`;
    const gates = list.filter(([, g]) => isGate(g)), rest = list.filter(([, g]) => !isGate(g));
    if (!list.length) return '<p class="empty">No step.</p>';
    return `${gates.length ? `<h4 class="sub">First, stop the data coming back</h4><ol class="chains">${gates.map(row).join("")}</ol>` : ""}
      ${rest.length ? `${gates.length ? '<h4 class="sub">Then the records</h4>' : ""}<ol class="chains">${rest.map(row).join("")}</ol>` : ""}`;
  }

  function investigatorText(c) {
    const inv = c.investigator;
    const adds = (inv.proposal || {}).add || [];
    const dec = (a) => ((inv.decisions || []).find((x) => x.startsWith(`add ${a.resource_id} `)) || "").endsWith(": accepted");
    const acc = adds.filter(dec).length;
    return `<p>Code flagged this case (${esc(inv.triggers.map((t) => t.replaceAll("_", " ")).join(", "))}). The investigator made ${plural(inv.calls, "model call")} and ${plural(inv.tool_calls, "tool call")}
      ${adds.length ? `and proposed ${plural(adds.length, "link")}; code accepted ${acc} and rejected ${adds.length - acc}.` : "and proposed no link."}
      ${inv.error ? ` It stopped early: <span class="id">${esc(inv.error)}</span>.` : ""}</p>
      ${adds.length ? `<ul class="props">${adds.map((a, i) => `<li><span class="id">${esc(a.resource_id)}</span> <span class="${dec(a) ? "" : "rej"}">${dec(a) ? "accepted" : "rejected"}</span> <button class="link" data-proof="${i}">see the ${plural((a.chain || []).length, "hop")} of proof</button></li>`).join("")}</ul>` : ""}
      ${(inv.proposal || {}).notes ? `<details class="notes"><summary>The model's notes</summary>${esc(inv.proposal.notes)}</details>` : ""}`;
  }

  function renderCase(set, id, story) {
    st.set = set;
    const c = cases().find((x) => x.id === id);
    if (!c) { app.innerHTML = `<div class="wrap"><a class="back" href="#/">← All cases</a><p>No case ${esc(id)}.</p></div>`; return; }
    const surv = survivors(c), ret = returnPaths(c);
    const rules = ruleItems(c);
    const storyBand = story ? (() => {
      const k = story.n, s = G.story[k - 1];
      return `<div class="story"><div class="wrap"><span class="idx">${k} of ${G.story.length}</span>
        <div><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div>
        <nav><a href="#/story/${k - 1}" aria-disabled="${k <= 1}">←</a> <a href="#/story/${k + 1}" aria-disabled="${k >= G.story.length}">→</a></nav></div></div>`;
    })() : "";
    const found = !isDeletion(c) ? "This is not a deletion request, so there is nothing to audit."
      : c.status === "COMPLETE" ? "Everything tied to this person is as the policy requires."
      : surv.length ? `${plural(surv.length, "record")} still ${surv.length === 1 ? "holds" : "hold"} the person's data${ret.length ? `, and ${plural(ret.length, "path")} can bring more back` : ""}.`
      : `The records are gone, but ${plural(ret.length, "path")} can bring the data back.`;
    app.innerHTML = `${storyBand}<div class="wrap">
      <a class="back" href="#/">← All cases</a>
      <header class="case">
        <div class="who"><span class="id">${esc(c.id)}</span> · <span class="id">${esc(c.email)}</span> · requested ${esc(fmt(c.requested_at))}</div>
        <div class="face">
          <blockquote class="quote clamp" id="req">“${esc(c.text)}”</blockquote>
          <div class="verdict">
            <p class="said">The workflow said <span class="${contradicted(c) ? "contra" : ""}">${contradicted(c) ? "<s>complete</s>" : esc(word(c.reported_status))}</span> on ${esc(fmt(c.reported_at).slice(0, 10))}.</p>
            <p class="found">The audit found it <b>${esc(isDeletion(c) ? word(c.status) : "not a deletion")}</b>.</p>
            <p class="why">${found}</p>
          </div>
        </div>
        <button class="link more" id="reqmore">read the whole request</button>
      </header>
      ${isDeletion(c) && c.resources.length ? `<section><h2>What was still there at the cutoff</h2>${timeline(c)}</section>` : ""}
      ${isDeletion(c) ? `<section><h2>${c.status === "COMPLETE" ? "What proves it" : "What has to happen"}</h2>${chains(c)}</section>` : ""}
      ${rules.length ? `<section><h2>Where the audit held back</h2><ul class="rulelist">${rules.map(([k, t]) => `<li><button class="rk ${["abstained", "inferred state", "expectation", "nothing found", "no evidence", "classifier", "timing tie-break"].includes(k) ? "u" : ""}" data-rule="${esc(k)}">${esc(k)}</button> ${t}</li>`).join("")}</ul></section>` : ""}
      ${c.investigator ? `<section><h2>The investigator</h2>${investigatorText(c)}</section>` : ""}
      ${c.gold ? `<section><h2>Against the expected answer</h2><p>${exactMatch(c) ? "Identical, step for step." : `${c.gold.steps.filter((s) => !new Set(c.steps.map(key)).has(key(s))).length} expected steps missing, ${c.steps.filter((s) => !new Set(c.gold.steps.map(key)).has(key(s))).length} extra.`}</p></section>` : ""}
    </div>`;
    const req = document.getElementById("req"), more = document.getElementById("reqmore");
    if (req.scrollHeight <= req.clientHeight + 2) more.remove();
    else more.onclick = () => { req.classList.toggle("clamp"); more.textContent = req.classList.contains("clamp") ? "read the whole request" : "show less"; };
    app.querySelectorAll(".tl .obs").forEach((g) => {
      const open = () => exhibitPanel(c, g.dataset.r, +g.dataset.m, false);
      g.addEventListener("click", open);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
      g.addEventListener("mouseenter", (e) => showTip(g.getAttribute("aria-label"), e));
      g.addEventListener("mousemove", moveTip);
      g.addEventListener("mouseleave", hideTip);
    });
    app.querySelectorAll("[data-rec]").forEach((el) => {
      el.addEventListener("click", () => recordPanel(c, el.dataset.rec));
      if (el.tagName !== "BUTTON") el.addEventListener("keydown", (e) => { if (e.key === "Enter") recordPanel(c, el.dataset.rec); });
    });
    app.querySelectorAll("[data-ev]").forEach((b) => b.onclick = () => {
      const r = c.resources.find((x) => x.id === b.dataset.evR);
      const i = r ? r.marks.findIndex((m) => m.ev === b.dataset.ev) : -1;
      if (i >= 0) exhibitPanel(c, r.id, i, false); else if (r) recordPanel(c, r.id);
    });
    app.querySelectorAll("[data-rule]").forEach((b) => b.onclick = () => rulePanel(c, b.dataset.rule));
    app.querySelectorAll("[data-proof]").forEach((b) => b.onclick = () => proofPanel(c, +b.dataset.proof));
    window.scrollTo(0, 0);
  }

  // ---------- tooltip ----------
  const tip = document.getElementById("tip");
  function showTip(text, e) { tip.textContent = text; tip.hidden = false; moveTip(e); }
  function moveTip(e) { tip.style.left = `${Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${e.clientY + 18}px`; }
  function hideTip() { tip.hidden = true; }

  // ---------- routing & keys ----------
  function go(h) { location.hash = h; }
  function route() {
    closePanel(); hideTip();
    const h = location.hash || "#/";
    const m = h.match(/^#\/case\/(eval|samples)\/(case_\d+)$/);
    const s = h.match(/^#\/story\/(\d+)$/);
    document.querySelectorAll("[data-nav]").forEach((a) => a.removeAttribute("aria-current"));
    if (m) renderCase(m[1], m[2], null);
    else if (s) {
      const k = Math.min(Math.max(1, +s[1]), G.story.length);
      document.querySelector('[data-nav="story"]').setAttribute("aria-current", "page");
      renderCase(G.story[k - 1].set, G.story[k - 1].case, { n: k });
    } else { document.querySelector('[data-nav="register"]').setAttribute("aria-current", "page"); renderRegister(); }
  }
  document.addEventListener("keydown", (e) => {
    const inInput = e.target && e.target.tagName === "INPUT";
    const open = panel.classList.contains("open");
    if (e.key === "Escape" && open) { closePanel(); return; }
    if (open && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const b = P.nav.querySelectorAll("[data-nav-ex]")[e.key === "ArrowLeft" ? 0 : 1];
      if (b && !b.disabled) { b.click(); e.preventDefault(); }
      return;
    }
    if (open) return;
    const onRegister = !location.hash || location.hash === "#/";
    if (onRegister && !inInput) {
      const rows = visible();
      if (e.key === "j" || e.key === "ArrowDown") { st.sel = Math.min(rows.length - 1, st.sel + 1); renderRegister(); e.preventDefault(); }
      else if (e.key === "k" || e.key === "ArrowUp") { st.sel = Math.max(0, st.sel - 1); renderRegister(); e.preventDefault(); }
      else if (e.key === "Enter" && rows[st.sel]) go(`#/case/${st.set}/${rows[st.sel].id}`);
      else if (e.key === "/") { e.preventDefault(); document.getElementById("q").focus(); }
    } else if (!onRegister && e.key === "Escape") go("#/");
    else if (onRegister && inInput && e.key === "Escape") e.target.blur();
  });
  window.addEventListener("hashchange", route);
  document.getElementById("foot").innerHTML = `<span>Read-only. Exported ${esc(fmt(G.generated_at))} UTC from ${G.eval.length} cases, ${G.samples.length} samples and ${Object.keys(G.evidence).length} evidence items.</span>`;
  route();
})();
