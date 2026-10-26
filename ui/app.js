/* Ghost Data · audit register (v1.2). Static, read-only view over the exported results (ui/data.js).
   All dataset text is untrusted: every string goes through esc() before it reaches the DOM. */
(function () {
  "use strict";
  const G = window.GHOST;
  const app = document.getElementById("app");
  if (!G) { app.innerHTML = '<div class="wrap"><p class="lede">No data. Run <code>.venv/bin/python ui/build_data.py</code> first.</p></div>'; return; }
  document.body.dataset.skin = new URLSearchParams(location.search).get("skin") || "a";

  const st = { set: "eval", filter: "all", q: "", sel: 0 };
  const VIOLATING = new Set(["PRESENT", "IDENTIFIABLE", "ACTIVE"]);
  const OPS = {
    REPORT_REMAINING_RECORD: "Record still present", REPORT_EXPOSED_PII: "Identifiers still exposed",
    REPORT_ACTIVE_DATA_FLOW: "Data flow still active", REPORT_RESTORE_RISK: "Backup can restore the data",
    DISABLE_DATA_FLOW: "Disable the data flow", BLOCK_RESTORE: "Block restore", DELETE_RECORD: "Delete the record",
    REDACT_RECORD: "Redact identifiers", ANONYMIZE_RECORD: "Anonymize the record",
    VERIFY_RECORD_ABSENT: "Verify absent", VERIFY_RECORD_PRESENT: "Verify retained", VERIFY_RECORD_REDACTED: "Verify redacted",
    VERIFY_RECORD_ANONYMIZED: "Verify anonymized", VERIFY_DATA_FLOW_DISABLED: "Verify flow disabled", VERIFY_RESTORE_BLOCKED: "Verify restore blocked",
  };
  const TARGET = { DELETE: "delete", REDACT: "redact", ANONYMIZE: "anonymize", RETAIN: "retain", DISABLE: "disable", BLOCK: "block restore" };
  const SYS = { account_service: "Account", search_service: "Search index", analytics_platform: "Analytics", support_platform: "Support",
    export_service: "Export", integration_service: "Data flow", backup_service: "Backup", security_service: "Security log",
    identity_service: "Tombstone", marketing_platform: "Marketing", object_storage: "File storage", legal_service: "Legal hold",
    email_delivery_service: "Email log", cache_service: "Cache" };
  const KIND = { db: "SQL snapshot", log: "log file", record: "record export", pdf: "PDF document", image: "screenshot", activity: "workflow row" };
  const INFO = {
    timeline: ["Timeline", "One track per record tied to this person. Each mark is one observation from the evidence. Only evidence captured at or before the audit cutoff can decide the verdict; time after it is hatched and faded. Hollow red marks are ghosts: data still there, or a flow still active. Click a mark to open its exhibit, or a record name for its history."],
    records: ["Records", "For each record: what the deletion policy requires, the state the evidence shows at the cutoff, the evidence that proves it, and whether that complies. Click a row for its full history and policy rule."],
    plan: ["Plan", "Findings say what is wrong at the cutoff and cite the evidence. Remediation is ordered: stop data flows and block restores first, then delete, redact or anonymize. Verification lists the checks that must pass afterwards; in a COMPLETE case they cite the evidence that already proves them. Click a step for its record."],
    rules: ["Rules that fired", "Where the audit refused to guess, ignored late evidence, or attributed evidence to another request. Click a rule for what it means here."],
    investigator: ["Investigator", "Code flagged this case as hard. An LLM with read-only tools searched the whole evidence corpus. Anything it proposes must come with a proof chain (verbatim quotes, hop by hop) that code verifies before it can change the result."],
  };
  const RULE_INFO = {
    "abstained": "A deletion-workflow row fits several cases equally well. Rather than guess which case it belongs to, the audit leaves that record out and keeps the computed status.",
    "timing tie-break": "Several cases could own this account delete; the delete-lag pattern learned from the public samples picked this case.",
    "earlier request": "This person made an earlier request. Evidence captured inside that earlier request's window belongs to it, so the record is reported there, not here.",
    "already gone": "The record was explicitly proven absent before this request and never seen again, so it was deleted earlier and is not part of this request.",
    "identity conflict": "The record's own content names a different person. Content beats a catalog or link claim, so it is not attributed to the requester.",
    "other account": "This person has another account handled by another request.",
    "recreated": "A connector or restore job repopulated the record after it was proven deleted, so it is present again.",
    "inferred state": "No explicit restore or sync setting was visible; the state is decided by code from what the evidence shows, and flagged.",
    "expectation": "Every public answer has an account and usually a retained security record. When one is missing, the case is sent to the investigator. Nothing is invented to fill the gap.",
    "nothing found": "No record could be tied to this person from the evidence.",
    "no evidence": "The record is linked to the person, but no evidence before the cutoff shows its state.",
    "classifier": "The LLM's reading of the request and the keyword rules disagreed; an explicit keyword match decided and the case was flagged.",
  };
  const UNCERTAIN_RULES = new Set(["abstained", "inferred state", "expectation", "nothing found", "no evidence", "classifier", "timing tie-break"]);

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const d = (iso) => (iso ? new Date(iso) : null);
  const fmt = (iso) => (iso ? String(iso).replace("T", " ").replace(/:\d\d(\.\d+)?(Z|\+00:00)$/, "").slice(0, 16) : "");
  const day = (iso) => (iso ? String(iso).slice(0, 10) : "");
  const icon = (name, cls = "") => `<svg class="ic ${cls}" width="16" height="16" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const sysIcon = (s) => icon(SYS[s] ? s : "record");
  const evKind = (eid) => (G.evidence[eid] || {}).kind || (String(eid).startsWith("activity_") ? "activity" : "record");
  const cases = () => G[st.set];
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const isDeletion = (c) => c.status !== "NOT_APPLICABLE";
  const contradicted = (c) => c.reported_status === "COMPLETE" && c.status === "INCOMPLETE";
  const countOps = (c, ops) => c.steps.filter((s) => ops.includes(s.operation)).length;
  const remaining = (c) => countOps(c, ["REPORT_REMAINING_RECORD", "REPORT_EXPOSED_PII"]);
  const risks = (c) => countOps(c, ["REPORT_ACTIVE_DATA_FLOW", "REPORT_RESTORE_RISK"]);
  const key = (s) => [s.phase, s.system_id, s.resource_id, s.operation, s.state, s.evidence_id].join("|");
  const exactMatch = (c) => c.gold && c.gold.status === c.status && JSON.stringify(c.gold.steps.map(key)) === JSON.stringify(c.steps.map(key));
  const flagged = (c) => c.flags.some((f) => /^(workflow_ambiguous|identity_conflict|no_resources_found|expected_)/.test(f));
  const sortRes = (c) => c.resources.slice().sort((a, b) => (a.system + a.id).localeCompare(b.system + b.id));
  const badMark = (r, m) => m.explicit && (r.target === "RETAIN" ? m.state === "ABSENT" : VIOLATING.has(m.state));

  function ruleItems(c) {
    const out = [], seen = new Set();
    for (const f of c.flags) {
      const p = f.split(":");
      let k = null, t = null;
      switch (p[0]) {
        case "workflow_ambiguous": k = "abstained"; t = `Left out instead of guessed: ${esc(p.slice(1).join(":").split(",").join(", "))}.`; break;
        case "workflow_tie_broken": k = "timing tie-break"; t = "Account picked by delete-lag timing."; break;
        case "belongs_to_earlier_request": k = "earlier request"; t = `<code>${esc(p[1])}</code> → reported in <a href="#/case/${st.set}/${esc(p[2])}">${esc(p[2])}</a> (evidence ${esc(p[3])}).`; break;
        case "gone_before_request": k = "already gone"; t = `<code>${esc(p[1])}</code> was deleted before this request.`; break;
        case "identity_conflict": k = "identity conflict"; t = `<code>${esc(p[1])}</code> names someone else${p[3] ? ` (<code>${esc(p[3])}</code>)` : ""}.`; break;
        case "earlier_account": case "other_case_account": case "owned_account_not_this_request": k = "other account"; t = `<code>${esc(p[1])}</code> belongs to another request.`; break;
        case "recreated_after_deletion": k = "recreated"; t = `<code>${esc(p[1])}</code> repopulated by <code>${esc(p[2])}</code>.`; break;
        case "state_basis": k = "inferred state"; t = `<code>${esc(p[1])}</code>: ${p[3] === "restore_not_proven_blocked" ? "restore not proven blocked" : p[3] === "flow_delivering" ? "flow seen delivering" : esc(p.slice(2).join(" "))}.`; break;
        case "expected_account_missing": k = "expectation"; t = "No account found for this person."; break;
        case "expected_retained_missing": k = "expectation"; t = "No retained security record found."; break;
        case "no_resources_found": k = "nothing found"; t = "No record tied to this person."; break;
        case "no_state_evidence": k = "no evidence"; t = `<code>${esc(p[1])}</code>: no evidence before the cutoff.`; break;
        case "classifier": if (/DISAGREE/.test(f)) { k = "classifier"; t = "LLM and keyword rules disagreed."; } break;
        default: break;
      }
      if (k && !seen.has(t)) { seen.add(t); out.push([k, t]); }
    }
    return out;
  }
  const CHIP_KIND = { "abstained": "u", "inferred": "u", "no account": "u", "no audit record": "u", "nothing found": "u",
    "conflict": "x", "earlier request": "x", "already gone": "x", "recreated": "x", "investigated": "i" };
  function chipLabels(c) {
    const m = { workflow_ambiguous: "abstained", belongs_to_earlier_request: "earlier request", gone_before_request: "already gone",
      identity_conflict: "conflict", recreated_after_deletion: "recreated", state_basis: "inferred", expected_account_missing: "no account",
      expected_retained_missing: "no audit record", no_resources_found: "nothing found" };
    const s = new Set(c.flags.map((f) => m[f.split(":")[0]]).filter(Boolean));
    if (c.investigator) s.add("investigated");
    return [...s];
  }

  // ---------- side panel ----------
  const panel = document.getElementById("panel");
  const P = { kind: document.getElementById("panel-kind"), title: document.getElementById("panel-title"),
    nav: document.getElementById("panel-nav"), body: document.getElementById("panel-body") };
  let lastFocus = null;
  function openPanel(kind, title, body, nav) {
    if (!panel.classList.contains("open")) lastFocus = document.activeElement;
    P.kind.innerHTML = kind; P.title.innerHTML = title; P.body.innerHTML = body; P.nav.innerHTML = nav || "";
    panel.classList.add("open"); panel.setAttribute("aria-hidden", "false");
    document.body.classList.add("panel-open");
    P.body.scrollTop = 0;
    document.getElementById("panel-close").focus({ preventScroll: true });
  }
  function closePanel() {
    if (!panel.classList.contains("open")) return;
    panel.classList.remove("open"); panel.setAttribute("aria-hidden", "true"); document.body.classList.remove("panel-open");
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
    const badges = [
      isClaim ? '<span class="badge u">claim, not proof</span>' : m.admissible ? '<span class="badge ok">admissible</span>' : '<span class="badge bad">after the cutoff</span>',
      cited ? '<span class="badge ink">cited by the verdict</span>' : "",
      !isClaim ? `<span class="badge ${badMark(r, m) ? "bad" : ""}">${m.explicit ? esc(m.state) : "missing from snapshot"}</span>` : "",
      m.copy && m.copy !== "primary" && !isClaim ? `<span class="badge">copy · ${esc(m.copy)}</span>` : "",
    ].join("");
    const text = isClaim || !lines.length
      ? `<pre class="raw">${esc(m.x)}</pre>`
      : `<div class="label">${kind === "image" ? "transcription" : "lines in the file"}</div><pre class="raw">${lines.map(esc).join("\n")}</pre>`;
    const body = `<div class="badges">${badges}</div>
      <dl class="meta"><dt>${icon(kind)} source</dt><dd>${esc(KIND[kind] || kind)}${ev.path ? `<br><span class="mono small">${esc(ev.path)}</span>` : ""}</dd>
        <dt>captured</dt><dd class="mono">${esc(fmt(ev.t)) || "—"}</dd><dt>observed</dt><dd class="mono">${esc(fmt(m.t))}</dd>
        <dt>${sysIcon(r.system)} record</dt><dd><button class="linkbtn mono" id="to-rec">${esc(r.id)}</button></dd></dl>
      ${art}${text}`;
    const nav = `<button data-nav-ex="${idx - 1}" ${idx <= 0 ? "disabled" : ""} aria-label="Previous exhibit">←</button><span class="mono">${idx + 1}/${list.length}</span><button data-nav-ex="${idx + 1}" ${idx >= list.length - 1 ? "disabled" : ""} aria-label="Next exhibit">→</button>`;
    openPanel(`${icon(isClaim ? "activity" : "key")} exhibit`, esc(m.ev), body, nav);
    P.nav.querySelectorAll("[data-nav-ex]").forEach((b) => b.onclick = () => exhibitPanel(c, rid, +b.dataset.navEx, isClaim));
    document.getElementById("to-rec").onclick = () => recordPanel(c, rid);
  }

  function recordPanel(c, rid) {
    const r = c.resources.find((x) => x.id === rid);
    if (!r) return;
    const rules = G.rules[r.category] || [];
    const verdict = r.compliant === true ? '<span class="badge ok">✓ as required</span>' : r.compliant === false ? '<span class="badge bad">✗ violation</span>' : '<span class="badge u">○ not shown before the cutoff</span>';
    const hist = r.marks.map((m, i) => `<li><button data-ex="${i}" class="hist ${m.admissible ? "" : "late"}">
        <span class="mono">${esc(day(m.t))}</span>${icon(evKind(m.ev))}<span class="mono">${esc(m.ev)}</span>
        <span class="st ${badMark(r, m) ? "red" : ""}">${m.explicit ? esc(m.state) : "missing"}</span>${m.ev === r.ev && m.admissible ? '<span class="badge ink">cited</span>' : ""}</button></li>`).join("");
    const body = `<div class="badges">${verdict}<span class="badge">must ${esc(TARGET[r.target] || r.target)}</span><span class="badge">at cutoff · ${esc(r.state || "no evidence")}</span></div>
      <div class="label">policy · ${esc(r.category.replaceAll("_", " ").toLowerCase())}</div>
      <ul class="policy">${rules.map((x) => `<li><span class="mono">${esc(x.rule_id)}</span><b>${esc(x.required_action)}</b><span>${esc(x.condition)}</span></li>`).join("") || '<li class="muted">no rule for this category</li>'}</ul>
      <div class="label">history · ${r.marks.length} observations</div><ul class="histlist">${hist || '<li class="muted">no observation</li>'}</ul>`;
    openPanel(`${sysIcon(r.system)} ${esc(SYS[r.system] || r.system)}`, esc(r.id), body);
    P.body.querySelectorAll("[data-ex]").forEach((b) => b.onclick = () => exhibitPanel(c, rid, +b.dataset.ex, false));
  }

  function rulePanel(c, k) {
    const items = ruleItems(c).filter(([kk]) => kk === k).map(([, t]) => `<li>${t}</li>`).join("");
    openPanel(`${icon("info")} rule`, esc(k), `<p class="explain">${esc(RULE_INFO[k] || "")}</p><div class="label">in this case</div><ul class="plainlist">${items}</ul>`);
  }

  function proofPanel(c, i) {
    const a = c.investigator.proposal.add[i];
    const line = (c.investigator.decisions || []).find((x) => x.startsWith(`add ${a.resource_id} `)) || "";
    const ok = line.endsWith(": accepted");
    const reason = (line.match(/: rejected \((.*)\)$/) || [])[1] || "";
    const hops = (a.chain || []).map((h, j) => {
      const ev = G.evidence[h.evidence_id] || {};
      return `<li><span class="hop">${icon(evKind(h.evidence_id))} hop ${j + 1} · ${esc(h.evidence_id)}${ev.t ? ` · captured ${esc(day(ev.t))}` : ""}</span><q>${esc(h.quote)}</q></li>`;
    }).join("");
    openPanel(`${icon("chain")} proof chain`, esc(a.resource_id), `<div class="badges"><span class="badge ${ok ? "ok" : "bad"}">${ok ? "✓ accepted by code" : "✗ rejected by code"}</span></div>
      ${reason ? `<p class="explain">Code: ${esc(reason)}.</p>` : ""}<p class="pattern">${esc(a.pattern || "pattern not named")}</p>
      <ol class="chain">${hops || '<li class="muted">no chain given</li>'}</ol>
      ${a.reason ? `<details class="notes"><summary>the model's reason</summary>${esc(a.reason)}</details>` : ""}`);
  }

  function infoPanel(k) { openPanel(`${icon("info")} how to read`, esc(INFO[k][0]), `<p class="explain">${esc(INFO[k][1])}</p>`); }

  // ---------- register ----------
  const FILTERS = [
    ["all", "All", () => true],
    ["contradicted", "Claim contradicted", contradicted],
    ["left", "Data left", (c) => remaining(c) > 0],
    ["recur", "Can recur", (c) => risks(c) > 0],
    ["complete", "Complete", (c) => c.status === "COMPLETE"],
    ["na", "Not a deletion", (c) => c.status === "NOT_APPLICABLE"],
    ["investigated", "Investigated", (c) => !!c.investigator],
    ["flagged", "Flagged", flagged],
  ];
  function visible() {
    const f = FILTERS.find((x) => x[0] === st.filter)[2];
    const q = st.q.trim().toLowerCase();
    return cases().filter((c) => f(c) && (!q || c.id.includes(q) || c.email.toLowerCase().includes(q)));
  }

  function renderRegister() {
    const all = cases();
    const del = all.filter(isDeletion);
    const fig = (f, n, label, cls, ic) => `<button class="fig ${cls || ""}" data-f="${f}" aria-pressed="${st.filter === f}">${ic ? icon(ic) : ""}<span class="n">${n}</span><span class="l">${label}</span></button>`;
    const gold = st.set === "samples" ? all.filter(exactMatch).length : null;
    const rows = visible();
    if (st.sel >= rows.length) st.sel = Math.max(0, rows.length - 1);
    app.innerHTML = `
      <div class="subbar"><div class="wrap">
        <span class="seg" role="group" aria-label="Dataset">
          <button data-set="eval" aria-pressed="${st.set === "eval"}">Evaluation · ${G.eval.length}</button>
          <button data-set="samples" aria-pressed="${st.set === "samples"}">Public samples · ${G.samples.length}</button>
        </span>
        <span class="keys"><kbd>j</kbd><kbd>k</kbd> move <kbd>Enter</kbd> open <kbd>/</kbd> search</span>
      </div></div>
      <div class="wrap">
        <div class="figs">
          ${fig("contradicted", all.filter(contradicted).length, "COMPLETE claims contradicted", "red", "")}
          ${fig("left", del.reduce((n, c) => n + remaining(c), 0), "records still holding data", "", "ghost")}
          ${fig("recur", del.reduce((n, c) => n + risks(c), 0), "ways the data can come back", "", "integration_service")}
          ${fig("na", all.length - del.length, "not a deletion request", "", "")}
          ${gold !== null ? `<span class="fig static"><span class="n">${gold}<small>/${all.length}</small></span><span class="l">match the expected answer</span></span>` : ""}
        </div>
        <div class="filters" role="group" aria-label="Filter cases">
          ${FILTERS.map(([k, label, fn]) => `<button data-f="${k}" aria-pressed="${st.filter === k}">${label}<span class="n">${all.filter(fn).length}</span></button>`).join("")}
          <input class="search" id="q" type="search" placeholder="case or email" value="${esc(st.q)}" aria-label="Search case or email">
        </div>
        <table class="reg" aria-label="Cases">
          <thead><tr><th style="padding-left:8px">Case</th><th class="c-who">Requester</th><th>Workflow said</th><th>Verdict</th>
            <th title="records still holding data">${icon("ghost", "red")}</th><th title="ways the data can come back">${icon("integration_service")}</th><th class="c-rules">Notes</th>${st.set === "samples" ? "<th>Expected</th>" : ""}<th></th></tr></thead>
          <tbody>${rows.map((c, i) => `
            <tr data-id="${esc(c.id)}" class="${i === st.sel ? "sel" : ""} ${contradicted(c) ? "contra" : ""}">
              <td class="c-id">${esc(c.id)}</td>
              <td class="c-who" title="${esc(c.email)}">${esc(c.email)}</td>
              <td class="claim">${contradicted(c) ? `<s>${esc(c.reported_status)}</s>` : esc(c.reported_status.replace("_", " "))}</td>
              <td><span class="verdict ${c.status === "INCOMPLETE" ? "bad" : c.status === "COMPLETE" ? "good" : "na"}">${esc(c.status.replace("_", " "))}</span></td>
              <td><span class="count ${remaining(c) ? "" : "zero"}">${remaining(c)}</span></td>
              <td><span class="count ${risks(c) ? "" : "zero"}">${risks(c)}</span></td>
              <td class="c-rules"><span class="chips">${chipLabels(c).map((x) => `<span class="ch ${CHIP_KIND[x] || ""}">${esc(x)}</span>`).join("")}</span></td>
              ${st.set === "samples" ? `<td>${exactMatch(c) ? '<span class="match-ok">✓ exact</span>' : '<span class="match-bad">≠ differs</span>'}</td>` : ""}
              <td class="go">${icon("arrow")}</td>
            </tr>`).join("")}</tbody>
        </table>
        ${rows.length ? "" : '<p class="muted">No case matches.</p>'}
      </div>`;
    app.querySelectorAll("[data-set]").forEach((b) => b.onclick = () => { st.set = b.dataset.set; st.sel = 0; renderRegister(); });
    app.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => {
      st.filter = b.classList.contains("fig") && st.filter === b.dataset.f ? "all" : b.dataset.f; st.sel = 0; renderRegister();
    });
    const q = document.getElementById("q");
    q.oninput = () => { st.q = q.value; st.sel = 0; const pos = q.selectionStart; renderRegister(); const n = document.getElementById("q"); n.focus(); n.setSelectionRange(pos, pos); };
    app.querySelectorAll("tbody tr").forEach((tr) => tr.onclick = () => go(`#/case/${st.set}/${tr.dataset.id}`));
    const selRow = app.querySelector("tr.sel");
    if (selRow && document.activeElement !== q) selRow.scrollIntoView({ block: "nearest" });
  }

  // ---------- timeline ----------
  function timeline(c, focus) {
    const res = sortRes(c);
    if (!res.length) return '<p class="muted">No record tied to this person.</p>';
    const W = Math.max(720, Math.min(1124, (app.clientWidth || 1180) - 56));
    const LW = 250, TOP = 40, RH = 40, R = 14, BOT = 26;
    const H = TOP + res.length * RH + BOT;
    const DAY = 864e5, req = +d(c.requested_at), aud = +d(c.audit_at);
    const span0 = Math.max(aud - req, 7 * DAY);
    const t0 = req - Math.max(1.2 * span0, 21 * DAY), t1 = aud + Math.max(0.6 * span0, 14 * DAY);
    res.forEach((r) => {
      const om = r.marks.filter((m) => !m.explicit);
      const before = om.filter((m) => +d(m.t) <= aud).slice(-2), after = om.filter((m) => +d(m.t) > aud).slice(0, 1);
      r._marks = r.marks.filter((m) => m.explicit || before.includes(m) || after.includes(m));
    });
    const raw = (t) => LW + ((t - t0) / (t1 - t0)) * (W - LW - R);
    const X = (iso) => Math.min(W - R - 2, Math.max(LW + 2, raw(+d(iso))));
    const outside = (iso) => +d(iso) < t0 || +d(iso) > t1;
    const xa = X(c.audit_at);
    const ticks = [];
    const s = new Date(t0); s.setUTCDate(1); s.setUTCHours(0, 0, 0, 0); s.setUTCMonth(s.getUTCMonth() + 1);
    const stepM = (t1 - t0) / DAY > 300 ? 2 : 1;
    for (let m = new Date(s); +m < t1; m.setUTCMonth(m.getUTCMonth() + stepM)) ticks.push(new Date(m));
    const mon = (dt) => dt.toLocaleString("en", { month: "short", timeZone: "UTC" }) + (dt.getUTCMonth() === 0 ? ` ${dt.getUTCFullYear()}` : "");
    const vline = (iso, label, cls) => {
      const x = X(iso);
      const anchor = cls === "audit" ? "middle" : cls === "req" ? "end" : "start";
      const tx = cls === "req" ? x - 3 : cls === "rep" ? x + 3 : x;
      return `<line x1="${x}" x2="${x}" y1="${TOP - 6}" y2="${H - BOT}" class="${cls === "audit" ? "cut" : "aux"}"/>
        <text x="${tx}" y="${cls === "audit" ? 14 : 28}" text-anchor="${anchor}" class="${cls === "audit" ? "cut-l" : "aux-l"}">${label}</text>`;
    };
    const fi = focus ? res.findIndex((r) => r.id === focus) : -1;
    let body = "";
    res.forEach((r, i) => {
      const y = TOP + i * RH + RH / 2;
      const ghost = r.compliant === false;
      body += `<line class="rowline" x1="0" x2="${W}" y1="${TOP + (i + 1) * RH}" y2="${TOP + (i + 1) * RH}"/>`;
      body += `<g class="trk ${ghost ? "bad" : ""}" data-rec="${esc(r.id)}" role="button" tabindex="0" aria-label="Record ${esc(r.id)}"><rect x="0" y="${TOP + i * RH + 2}" width="${LW - 12}" height="${RH - 4}" fill="transparent"/>
        <svg x="0" y="${y - 13}" width="16" height="16" class="ic"><use href="#i-${SYS[r.system] ? r.system : "record"}"/></svg>
        <text class="track-label" x="24" y="${y - 1}">${esc(r.id)}</text><text class="track-sub" x="24" y="${y + 12}">${esc(SYS[r.system] || r.system)} · must ${esc(TARGET[r.target] || r.target)}</text></g>`;
      body += `<line x1="${LW}" x2="${W - R}" y1="${y}" y2="${y}" class="trackline"/>`;
      r.claims.forEach((m, j) => {
        if (outside(m.t)) return;
        const x = X(m.t);
        body += `<g class="mark" data-r="${esc(r.id)}" data-c="${j}" data-tip="${esc(m.ev)} · workflow claim, not proof · ${esc(day(m.t))}" opacity="${m.admissible ? 1 : .35}"><rect x="${x - 5}" y="${y + 5}" width="10" height="13" fill="transparent"/><line x1="${x}" x2="${x}" y1="${y + 7}" y2="${y + 15}" class="claimtick"/></g>`;
      });
      r._marks.forEach((m) => {
        const j = r.marks.indexOf(m);
        const x = X(m.t);
        const pinned = outside(m.t);
        const cited = m.admissible && m.ev === r.ev;
        let g;
        if (!m.explicit) g = `<line x1="${x - 4}" x2="${x + 4}" y1="${y}" y2="${y}" class="omit"/>`;
        else if (badMark(r, m)) g = `<circle cx="${x}" cy="${y}" r="5.2" class="ghost"/>`;
        else g = `<circle cx="${x}" cy="${y}" r="3.8" class="dot"/>`;
        if (cited) g += `<circle cx="${x}" cy="${y}" r="9" class="ring"/>`;
        if (pinned) g += `<text x="${x < LW + 10 ? x - 2 : x + 2}" y="${y - 9}" class="pin" text-anchor="${x < LW + 10 ? "start" : "end"}">${x < LW + 10 ? "‹ " + esc(day(m.t)) : esc(day(m.t)) + " ›"}</text>`;
        const tipText = `${m.ev} · ${m.explicit ? m.state : "missing from snapshot"} · ${day(m.t)}${m.admissible ? "" : " · after the cutoff"}${cited ? " · cited" : ""}`;
        body += `<g class="mark" data-r="${esc(r.id)}" data-m="${j}" data-tip="${esc(tipText)}" opacity="${m.admissible ? (pinned ? .55 : 1) : .32}" tabindex="0" role="button" aria-label="${esc(tipText)}"><rect x="${x - 10}" y="${y - 11}" width="20" height="22" fill="transparent"/>${g}</g>`;
      });
    });
    return `<svg class="tl" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Timeline of each record's observations around the audit cutoff">
      <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" class="hatchline"/></pattern></defs>
      ${fi >= 0 ? `<rect class="focus-row" x="0" y="${TOP + fi * RH}" width="${W}" height="${RH}"/>` : ""}
      <rect x="${xa}" y="${TOP - 6}" width="${W - R - xa}" height="${H - BOT - TOP + 6}" fill="url(#hatch)"/>
      <g class="axis">${ticks.map((t) => { const x = raw(+t); return `<line x1="${x}" x2="${x}" y1="${H - BOT}" y2="${H - BOT + 4}"/><text x="${x}" y="${H - 8}" text-anchor="middle">${mon(t)}</text>`; }).join("")}
        <line x1="${LW}" x2="${W - R}" y1="${H - BOT}" y2="${H - BOT}" class="base"/></g>
      ${vline(c.requested_at, "requested", "req")}${vline(c.reported_at, "reported", "rep")}${vline(c.audit_at, "AUDIT CUTOFF", "audit")}
      ${body}</svg>
      <div class="legend" id="legend" hidden>
        <span><svg width="12" height="12"><circle cx="6" cy="6" r="3.6" class="dot"/></svg>as required</span>
        <span><svg width="14" height="14"><circle cx="7" cy="7" r="5" class="ghost"/></svg>ghost: still there / active</span>
        <span><svg width="12" height="12"><line x1="2" x2="10" y1="6" y2="6" class="omit"/></svg>missing from a snapshot</span>
        <span><svg width="12" height="12"><line x1="6" x2="6" y1="2" y2="10" class="claimtick"/></svg>workflow claim (not proof)</span>
        <span><svg width="20" height="20"><circle cx="10" cy="10" r="3.6" class="dot"/><circle cx="10" cy="10" r="8.5" class="ring"/></svg>cited by the verdict</span>
        <span class="muted">hatched / faded: after the cutoff · ‹ › outside the window</span></div>`;
  }

  // ---------- case file ----------
  function recordsTable(c) {
    return `<table class="rec"><thead><tr><th>Record</th><th>Must</th><th>At cutoff</th><th>Evidence</th><th class="v">Verdict</th></tr></thead><tbody>${sortRes(c).map((r) => {
      const v = r.compliant === true ? '<span class="ok-mark">ok</span>' : r.compliant === false ? '<span class="bad-mark">violation</span>' : '<span class="open-mark">unverified</span>';
      const ci = r.ev ? r.marks.findIndex((m) => m.ev === r.ev && m.admissible) : -1;
      return `<tr data-rec="${esc(r.id)}" tabindex="0"><td class="m">${sysIcon(r.system)}${esc(r.id)}</td><td>${esc(TARGET[r.target] || r.target)}</td>
        <td class="m ${r.compliant === false ? "red" : ""}">${esc(r.state || "—")}</td>
        <td>${r.ev ? `<button class="evbtn" data-ex-r="${esc(r.id)}" data-ex-i="${ci}">${icon(evKind(r.ev))}${esc(r.ev)}</button>` : '<span class="muted">—</span>'}</td>
        <td class="v">${v}</td></tr>`;
    }).join("")}</tbody></table>`;
  }

  function plan(c) {
    if (c.status === "NOT_APPLICABLE") return '<p class="muted">Not a deletion request: no step.</p>';
    const col = (phase, title) => {
      const s = c.steps.filter((x) => x.phase === phase);
      return `<div class="col"><div class="label">${title} <span class="muted">${s.length}</span></div>
        ${s.length ? `<ol>${s.map((x) => `<li class="${phase === "FINDING" ? "finding" : ""}"><button class="stepbtn" data-rec="${esc(x.resource_id)}"><span class="n">${x.step_no}</span><span class="box" aria-hidden="true"></span>
          <span><span class="op">${esc(OPS[x.operation] || x.operation)}</span><span class="res">${sysIcon(x.system_id)}${esc(x.resource_id)}</span>
          ${x.evidence_id ? `<span class="ev">${icon(evKind(x.evidence_id))}${esc(x.evidence_id)}</span>` : ""}</span></button></li>`).join("")}</ol>`
          : `<p class="empty">—</p>`}</div>`;
    };
    return `<div class="plan">${col("FINDING", "Findings")}${col("REMEDIATION", "Remediation")}${col("VERIFICATION", "Verification")}</div>`;
  }

  function investigatorBlock(c) {
    const inv = c.investigator;
    const adds = (inv.proposal || {}).add || [];
    const vote = (inv.decisions || []).find((x) => x.startsWith("classification"));
    return `<div class="badges"><span class="badge">${plural(inv.calls, "model call")}</span><span class="badge">${plural(inv.tool_calls, "tool call")}</span>
        ${inv.triggers.map((t) => `<span class="badge u">${esc(t.replaceAll("_", " "))}</span>`).join("")}
        ${vote ? `<span class="badge">${/vote True/.test(vote) ? "reads it as a deletion" : /vote False/.test(vote) ? "reads it as not a deletion" : "vote rejected"}</span>` : ""}
        ${inv.error ? `<span class="badge bad">${esc(inv.error)}</span>` : ""}</div>
      ${adds.length ? `<ul class="props">${adds.map((a, i) => {
        const line = (inv.decisions || []).find((x) => x.startsWith(`add ${a.resource_id} `)) || "";
        const ok = line.endsWith(": accepted");
        return `<li><span class="mono">${esc(a.resource_id)}</span><span class="badge ${ok ? "ok" : "bad"}">${ok ? "accepted" : "rejected"}</span>
          <button class="btn" data-proof="${i}">${icon("chain")} view proof · ${plural((a.chain || []).length, "hop")}</button></li>`;
      }).join("")}</ul>` : '<p class="muted small">No link proposed.</p>'}
      ${(inv.proposal || {}).notes ? `<button class="btn" id="notes">${icon("info")} the model's notes</button>` : ""}`;
  }

  function renderCase(set, id, story) {
    st.set = set;
    const c = cases().find((x) => x.id === id);
    if (!c) { app.innerHTML = `<div class="wrap"><a class="back" href="#/">← Register</a><p class="lede">No case ${esc(id)}.</p></div>`; return; }
    const verdictBad = c.status === "INCOMPLETE";
    const rules = ruleItems(c);
    let n = 0;
    const part = (k, title, html, extra = "") => html ? `<section class="part"><h3><span class="no">${String(++n).padStart(2, "0")}</span>${title}
      <button class="ib" data-info="${k}" aria-label="How to read: ${title}" title="How to read">${icon("info")}</button>${extra}</h3>${html}</section>` : "";
    const storyBand = story ? (() => {
      const k = story.n, s = G.story[k - 1];
      return `<div class="story"><div class="wrap"><div class="idx">${k} / ${G.story.length}</div>
        <div><h4>${esc(s.title)}</h4><p>${esc(s.text)}</p></div>
        <nav><a href="#/story/${k - 1}" aria-disabled="${k <= 1}">←</a><a href="#/story/${k + 1}" aria-disabled="${k >= G.story.length}">→</a></nav></div></div>`;
    })() : "";
    app.innerHTML = `${storyBand}<div class="wrap">
      <a class="back" href="#/">← Register</a>
      <div class="case-head">
        <div>
          <div class="label">${st.set === "eval" ? "evaluation" : "public sample"} · ${esc(c.email)}</div>
          <h2>${esc(c.id)}</h2>
          <blockquote class="req clamp" id="req">${esc(c.text)}</blockquote>
          <button class="more" id="reqmore">read all</button>
        </div>
        <div class="stamps">
          <div class="stamp ${c.reported_status === "COMPLETE" && verdictBad ? "contradicted" : ""}"><div class="label">Workflow said</div><div class="v">${esc(c.reported_status.replace("_", " "))}</div><div class="t">${esc(fmt(c.reported_at))}</div></div>
          <div class="stamp ${verdictBad ? "bad" : ""}"><div class="label">Audit verdict</div><div class="v">${esc(c.status.replace("_", " "))}</div>
            <div class="t">${verdictBad ? `<span title="records still holding data">${icon("ghost", "red")} ${remaining(c)}</span> <span title="ways the data can come back">${icon("integration_service")} ${risks(c)}</span>` : isDeletion(c) ? "all as required" : "not a deletion"}</div></div>
          <div class="dates"><span>requested <b>${esc(fmt(c.requested_at))}</b></span><span>cutoff <b>${esc(fmt(c.audit_at))}</b></span></div>
        </div>
      </div>
      ${isDeletion(c) ? part("timeline", "Timeline", timeline(c, story && G.story[story.n - 1].focus), `<button class="btn key" id="keybtn" aria-pressed="false">${icon("key")} key</button>`) : ""}
      ${isDeletion(c) && c.resources.length ? part("records", "Records", recordsTable(c)) : ""}
      ${part("plan", "Plan", plan(c))}
      ${rules.length ? part("rules", "Rules that fired", `<div class="rulechips">${[...new Set(rules.map(([k]) => k))].map((k) => `<button class="rchip ${UNCERTAIN_RULES.has(k) ? "u" : "x"}" data-rule="${esc(k)}">${esc(k)}<span class="n">${rules.filter(([kk]) => kk === k).length}</span></button>`).join("")}</div>`) : ""}
      ${c.investigator ? part("investigator", "Investigator", investigatorBlock(c)) : ""}
      ${c.gold ? `<section class="part"><h3><span class="no">${String(++n).padStart(2, "0")}</span>Expected answer</h3>${exactMatch(c) ? '<p class="match-ok">✓ identical, step for step</p>' : `<p class="match-bad">≠ ${c.gold.steps.filter((s) => !new Set(c.steps.map(key)).has(key(s))).length} expected steps missing · ${c.steps.filter((s) => !new Set(c.gold.steps.map(key)).has(key(s))).length} extra</p>`}</section>` : ""}
    </div>`;
    // wiring
    const req = document.getElementById("req"), more = document.getElementById("reqmore");
    if (req.scrollHeight <= req.clientHeight + 2) more.remove();
    else more.onclick = () => { req.classList.toggle("clamp"); more.textContent = req.classList.contains("clamp") ? "read all" : "less"; };
    app.querySelectorAll("[data-info]").forEach((b) => b.onclick = () => infoPanel(b.dataset.info));
    const kb = document.getElementById("keybtn");
    if (kb) kb.onclick = () => { const l = document.getElementById("legend"); l.hidden = !l.hidden; kb.setAttribute("aria-pressed", String(!l.hidden)); };
    app.querySelectorAll(".tl .mark").forEach((g) => {
      const open = () => (g.dataset.m !== undefined ? exhibitPanel(c, g.dataset.r, +g.dataset.m, false) : exhibitPanel(c, g.dataset.r, +g.dataset.c, true));
      g.addEventListener("click", open);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
      g.addEventListener("mouseenter", (e) => showTip(g.dataset.tip, e));
      g.addEventListener("mousemove", moveTip);
      g.addEventListener("mouseleave", hideTip);
    });
    app.querySelectorAll("[data-rec]").forEach((el) => {
      el.addEventListener("click", (e) => { if (e.target.closest("[data-ex-r]")) return; recordPanel(c, el.dataset.rec); });
      if (el.tagName !== "BUTTON") el.addEventListener("keydown", (e) => { if (e.key === "Enter") recordPanel(c, el.dataset.rec); });
    });
    app.querySelectorAll("[data-ex-r]").forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      const i = +b.dataset.exI;
      if (i >= 0) exhibitPanel(c, b.dataset.exR, i, false); else recordPanel(c, b.dataset.exR);
    });
    app.querySelectorAll("[data-rule]").forEach((b) => b.onclick = () => rulePanel(c, b.dataset.rule));
    app.querySelectorAll("[data-proof]").forEach((b) => b.onclick = () => proofPanel(c, +b.dataset.proof));
    const nb = document.getElementById("notes");
    if (nb) nb.onclick = () => openPanel(`${icon("info")} investigator`, "the model's notes", `<p class="explain">${esc(c.investigator.proposal.notes)}</p><p class="muted small">Model prose is shown for transparency; it never changes the result by itself.</p>`);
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
  document.getElementById("foot").innerHTML = `<span>read-only · exported ${esc(fmt(G.generated_at))} UTC</span><span>${G.eval.length} cases · ${G.samples.length} samples · ${Object.keys(G.evidence).length} evidence items</span>`;
  route();
})();
