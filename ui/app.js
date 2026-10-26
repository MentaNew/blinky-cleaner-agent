/* Ghost Data · audit register. Static, read-only view over the exported results (ui/data.js).
   All dataset text is untrusted: every string goes through esc() before it reaches the DOM. */
(function () {
  "use strict";
  const G = window.GHOST;
  const app = document.getElementById("app");
  if (!G) { app.innerHTML = '<div class="wrap"><p class="lede">No data. Run <code>.venv/bin/python ui/build_data.py</code> first.</p></div>'; return; }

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

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const d = (iso) => (iso ? new Date(iso) : null);
  const fmt = (iso) => (iso ? String(iso).replace("T", " ").replace(/:\d\d(\.\d+)?(Z|\+00:00)$/, "").slice(0, 16) : "");
  const day = (iso) => (iso ? String(iso).slice(0, 10) : "");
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

  // Flags -> plain language (rules that fired)
  function ruleLines(c) {
    const out = [];
    const seen = new Set();
    for (const f of c.flags) {
      const p = f.split(":");
      let k = null, t = null;
      switch (p[0]) {
        case "workflow_ambiguous": k = "abstained"; t = `A deletion-workflow row fits several cases equally (${esc(p.slice(1).join(":").split(",").join(", "))}); left out instead of guessed.`; break;
        case "workflow_tie_broken": k = "timing tie-break"; t = "The account was attributed by the delete-lag timing learned from the samples."; break;
        case "belongs_to_earlier_request": k = "earlier request"; t = `<code>${esc(p[1])}</code>: its evidence (<code>${esc(p[3])}</code>) falls inside this person's earlier request <a href="#/case/${st.set}/${esc(p[2])}">${esc(p[2])}</a>, so it is reported there.`; break;
        case "gone_before_request": k = "already gone"; t = `<code>${esc(p[1])}</code> was proven absent before this request and never seen again: not part of it.`; break;
        case "identity_conflict": k = "identity conflict"; t = `<code>${esc(p[1])}</code>: the record itself names someone else${p[3] ? ` (<code>${esc(p[3])}</code>)` : ""}; not attributed to this person.`; break;
        case "earlier_account": case "other_case_account": case "owned_account_not_this_request": k = "other account"; t = `<code>${esc(p[1])}</code> belongs to another request of this person.`; break;
        case "recreated_after_deletion": k = "recreated"; t = `<code>${esc(p[1])}</code> was repopulated by <code>${esc(p[2])}</code> after its deletion.`; break;
        case "state_basis": k = "inferred state"; t = `<code>${esc(p[1])}</code>: ${p[2] === "inferred" && p[3] === "restore_not_proven_blocked" ? "the backup holds the person's data and no restore block is shown, so restore is treated as possible." : p[3] === "flow_delivering" ? "the connector is shown delivering events, so the flow is active." : esc(p.slice(2).join(" "))}`; break;
        case "expected_account_missing": k = "expectation"; t = "No account could be tied to this person (every public answer has one). Sent to the investigator; nothing invented."; break;
        case "expected_retained_missing": k = "expectation"; t = "No retained security audit record found. Sent to the investigator; nothing invented."; break;
        case "no_resources_found": k = "nothing found"; t = "No record could be tied to this person."; break;
        case "no_state_evidence": k = "no evidence"; t = `<code>${esc(p[1])}</code> is linked but no evidence before the cutoff shows its state.`; break;
        case "classifier": if (/DISAGREE/.test(f)) { k = "classifier"; t = `The LLM label and the keyword rules disagreed (${esc(p.slice(1).join(":"))}).`; } break;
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

  // ---------- register ----------
  const FILTERS = [
    ["all", "All", () => true],
    ["contradicted", "Claim contradicted", contradicted],
    ["incomplete", "Incomplete", (c) => c.status === "INCOMPLETE"],
    ["complete", "Complete", (c) => c.status === "COMPLETE"],
    ["na", "Not a deletion", (c) => c.status === "NOT_APPLICABLE"],
    ["investigated", "Investigated", (c) => !!c.investigator],
    ["flagged", "Abstained or flagged", flagged],
  ];
  function visible() {
    const f = FILTERS.find((x) => x[0] === st.filter)[2];
    const q = st.q.trim().toLowerCase();
    return cases().filter((c) => f(c) && (!q || c.id.includes(q) || c.email.toLowerCase().includes(q)));
  }

  function renderRegister() {
    const all = cases();
    const del = all.filter(isDeletion);
    const contra = all.filter(contradicted);
    const left = del.reduce((n, c) => n + remaining(c), 0);
    const rsk = del.reduce((n, c) => n + risks(c), 0);
    const na = all.length - del.length;
    const gold = st.set === "samples" ? all.filter(exactMatch).length : null;
    const rows = visible();
    if (st.sel >= rows.length) st.sel = Math.max(0, rows.length - 1);
    app.innerHTML = `
      <div class="subbar"><div class="wrap">
        <span class="label">Dataset</span>
        <span class="seg" role="group" aria-label="Dataset">
          <button data-set="eval" aria-pressed="${st.set === "eval"}">Evaluation · ${G.eval.length}</button>
          <button data-set="samples" aria-pressed="${st.set === "samples"}">Public samples · ${G.samples.length}</button>
        </span>
        <span class="keys" style="margin-left:auto"><kbd>j</kbd>/<kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>/</kbd> search</span>
      </div></div>
      <div class="wrap">
        <p class="lede"><b class="hl">${del.length}</b> deletion requests audited at their cutoff.
          For <span class="red hl-red">${contra.length}</span> of them the workflow reported <span class="mono">COMPLETE</span>, yet the evidence says otherwise.
          Across all requests, <b>${left}</b> records still hold personal data and <b>${rsk}</b> flows or backups can bring it back.
          ${na ? `${plural(na, "request")} did not authorize deletion.` : ""}
          ${gold !== null ? `<br><span class="muted">Against the expected answers: ${gold} of ${all.length} cases match step for step.</span>` : ""}</p>
        <div class="filters" role="group" aria-label="Filter cases">
          ${FILTERS.map(([k, label, fn]) => `<button data-f="${k}" aria-pressed="${st.filter === k}">${label}<span class="n">${all.filter(fn).length}</span></button>`).join("")}
          <input class="search" id="q" type="search" placeholder="case or email" value="${esc(st.q)}" aria-label="Search case or email">
        </div>
        <table class="reg" aria-label="Cases">
          <thead><tr><th style="padding-left:8px">Case</th><th class="c-who">Requester</th><th>Workflow said</th><th>Audit verdict</th>
            <th>Remaining</th><th>Can recur</th><th class="c-rules">Notes</th>${st.set === "samples" ? "<th>Expected</th>" : ""}</tr></thead>
          <tbody>${rows.map((c, i) => `
            <tr data-id="${esc(c.id)}" class="${i === st.sel ? "sel" : ""} ${contradicted(c) ? "contra" : ""}" tabindex="-1">
              <td class="c-id">${esc(c.id)}</td>
              <td class="c-who" title="${esc(c.email)}">${esc(c.email)}</td>
              <td class="claim">${contradicted(c) ? `<s>${esc(c.reported_status)}</s>` : esc(c.reported_status)}</td>
              <td><span class="verdict ${c.status === "INCOMPLETE" ? "bad" : c.status === "COMPLETE" ? "good" : "na"}">${esc(c.status.replace("_", " "))}</span></td>
              <td><span class="count ${remaining(c) ? "" : "zero"}">${remaining(c)}</span></td>
              <td><span class="count ${risks(c) ? "" : "zero"}">${risks(c)}</span></td>
              <td class="c-rules"><span class="chips">${chipLabels(c).map((x) => `<span class="ch ${CHIP_KIND[x] || ""}">${esc(x)}</span>`).join("")}</span></td>
              ${st.set === "samples" ? `<td>${exactMatch(c) ? '<span class="match-ok">exact</span>' : c.gold && c.gold.status === c.status ? '<span class="match-bad">steps differ</span>' : '<span class="match-bad">status differs</span>'}</td>` : ""}
            </tr>`).join("")}</tbody>
        </table>
        ${rows.length ? "" : '<p class="muted">No case matches.</p>'}
      </div>`;
    app.querySelectorAll("[data-set]").forEach((b) => b.onclick = () => { st.set = b.dataset.set; st.sel = 0; renderRegister(); });
    app.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { st.filter = b.dataset.f; st.sel = 0; renderRegister(); });
    const q = document.getElementById("q");
    q.oninput = () => { st.q = q.value; st.sel = 0; const pos = q.selectionStart; renderRegister(); const n = document.getElementById("q"); n.focus(); n.setSelectionRange(pos, pos); };
    app.querySelectorAll("tbody tr").forEach((tr) => tr.onclick = () => go(`#/case/${st.set}/${tr.dataset.id}`));
    const selRow = app.querySelector("tr.sel");
    if (selRow && document.activeElement !== q) selRow.scrollIntoView({ block: "nearest" });
  }

  // ---------- timeline ----------
  function timeline(c, focus) {
    const res = c.resources.slice().sort((a, b) => (a.system + a.id).localeCompare(b.system + b.id));
    if (!res.length) return '<p class="muted">No record was tied to this person, so there is nothing to place on the timeline.</p>';
    const W = Math.max(720, Math.min(1124, (app.clientWidth || 1180) - 56));
    const LW = 262, TOP = 40, RH = 38, R = 14, BOT = 26;
    const H = TOP + res.length * RH + BOT;
    // Window centred on the request -> cutoff period; observations outside are pinned to the edge (faded, arrow).
    const DAY = 864e5, req = +d(c.requested_at), aud = +d(c.audit_at);
    const span0 = Math.max(aud - req, 7 * DAY);
    let t0 = req - Math.max(1.2 * span0, 21 * DAY), t1 = aud + Math.max(0.6 * span0, 14 * DAY);
    // Only the snapshot omissions nearest the cutoff are informative; keep 2 before and 1 after.
    res.forEach((r) => {
      const om = r.marks.filter((m) => !m.explicit);
      const before = om.filter((m) => +d(m.t) <= aud).slice(-2), after = om.filter((m) => +d(m.t) > aud).slice(0, 1);
      r._marks = r.marks.filter((m) => m.explicit || before.includes(m) || after.includes(m));
    });
    const raw = (iso) => LW + ((+d(iso) - t0) / (t1 - t0)) * (W - LW - R);
    const X = (iso) => Math.min(W - R - 2, Math.max(LW + 2, raw(iso)));
    const outside = (iso) => +d(iso) < t0 || +d(iso) > t1;
    const xa = X(c.audit_at);
    // month ticks
    const ticks = [];
    const s = new Date(t0); s.setUTCDate(1); s.setUTCHours(0, 0, 0, 0); s.setUTCMonth(s.getUTCMonth() + 1);
    const span = (t1 - t0) / 864e5;
    const step = span > 300 ? 2 : 1;
    for (let m = new Date(s); +m < t1; m.setUTCMonth(m.getUTCMonth() + step)) ticks.push(new Date(m));
    const mon = (dt) => dt.toLocaleString("en", { month: "short", timeZone: "UTC" }) + (dt.getUTCMonth() === 0 ? ` ${dt.getUTCFullYear()}` : "");
    const vline = (iso, label, cls) => {
      const x = X(iso);
      const anchor = cls === "audit" ? "middle" : cls === "req" ? "end" : "start";
      const tx = cls === "req" ? x - 3 : cls === "rep" ? x + 3 : x;
      return `<line x1="${x}" x2="${x}" y1="${TOP - 6}" y2="${H - BOT}" stroke="${cls === "audit" ? "#18181a" : "#8a8a8f"}" stroke-width="${cls === "audit" ? 1.5 : 1}" ${cls === "audit" ? "" : 'stroke-dasharray="3 3"'}/>
        <text x="${tx}" y="${cls === "audit" ? 14 : 28}" text-anchor="${anchor}" font-size="10" fill="${cls === "audit" ? "#18181a" : "#8a8a8f"}" font-weight="${cls === "audit" ? 600 : 400}">${label}</text>`;
    };
    let body = "";
    res.forEach((r, i) => {
      const y = TOP + i * RH + RH / 2;
      body += `<line class="rowline" x1="0" x2="${W}" y1="${TOP + (i + 1) * RH}" y2="${TOP + (i + 1) * RH}"/>`;
      body += `<text class="track-label" x="0" y="${y - 2}">${esc(r.id)}</text><text class="track-sub" x="0" y="${y + 11}">${esc(r.system)} · must ${esc(TARGET[r.target] || r.target)}</text>`;
      body += `<line x1="${LW}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#dcdbd5"/>`;
      r.claims.forEach((m, j) => {
        if (outside(m.t)) return;
        const x = X(m.t);
        body += `<g class="mark" data-r="${i}" data-c="${j}" opacity="${m.admissible ? 1 : .35}"><rect class="hit" x="${x - 5}" y="${y + 6}" width="10" height="12" fill="transparent"/><line x1="${x}" x2="${x}" y1="${y + 7}" y2="${y + 15}" stroke="#8a8a8f"/><title>${esc(m.ev)} · workflow claim · ${esc(fmt(m.t))}</title></g>`;
      });
      r._marks.forEach((m) => {
        const j = r.marks.indexOf(m);
        const x = X(m.t);
        const pinned = outside(m.t);
        const bad = m.explicit && (r.target === "RETAIN" ? m.state === "ABSENT" : VIOLATING.has(m.state));
        const cited = m.admissible && m.ev === r.ev;
        let g;
        if (!m.explicit) g = `<line x1="${x - 4}" x2="${x + 4}" y1="${y}" y2="${y}" stroke="#8a8a8f" stroke-width="2"/>`;
        else if (bad) g = `<circle cx="${x}" cy="${y}" r="5" fill="#fafaf8" stroke="#a4241b" stroke-width="1.6"/>`;
        else g = `<circle cx="${x}" cy="${y}" r="3.6" fill="#18181a"/>`;
        if (cited) g += `<circle cx="${x}" cy="${y}" r="8.5" fill="none" stroke="#18181a" stroke-width="1"/>`;
        if (pinned) g += `<text x="${x < LW + 10 ? x - 2 : x + 2}" y="${y - 8}" font-size="9" fill="#8a8a8f" text-anchor="${x < LW + 10 ? "start" : "end"}">${x < LW + 10 ? "‹ " + esc(day(m.t)) : esc(day(m.t)) + " ›"}</text>`;
        body += `<g class="mark" data-r="${i}" data-m="${j}" opacity="${m.admissible ? (pinned ? .55 : 1) : .32}" tabindex="0" role="button" aria-label="${esc(m.ev)} ${esc(m.state)}"><rect class="hit" x="${x - 9}" y="${y - 10}" width="18" height="20" fill="transparent"/>${g}<title>${esc(m.ev)} · ${esc(m.state)} · ${esc(fmt(m.t))}${pinned ? " (outside the window)" : ""}</title></g>`;
      });
    });
    // Focus band first, so the cutoff / request lines and marks are drawn over it.
    const fi = focus ? res.findIndex((r) => r.id === focus) : -1;
    const focusBand = fi >= 0 ? `<rect class="focus-row" x="0" y="${TOP + fi * RH}" width="${W}" height="${RH}"/>` : "";
    const svg = `<svg class="tl" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Timeline of each record's observations around the audit cutoff">
      <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#dcdbd5" stroke-width="1.2"/></pattern></defs>
      ${focusBand}<rect x="${xa}" y="${TOP - 6}" width="${W - R - xa}" height="${H - BOT - TOP + 6}" fill="url(#hatch)"/>
      <g class="axis">${ticks.map((t) => { const x = LW + ((+t - t0) / (t1 - t0)) * (W - LW - R); return `<line x1="${x}" x2="${x}" y1="${H - BOT}" y2="${H - BOT + 4}" stroke="#8a8a8f"/><text x="${x}" y="${H - 8}" text-anchor="middle">${mon(t)}</text>`; }).join("")}
        <line x1="${LW}" x2="${W - R}" y1="${H - BOT}" y2="${H - BOT}" stroke="#18181a"/></g>
      ${vline(c.requested_at, "requested", "req")}${vline(c.reported_at, "reported", "rep")}${vline(c.audit_at, "AUDIT CUTOFF", "audit")}
      <text x="${W - R - 4}" y="${H - BOT - 5}" text-anchor="end" font-size="9.5" fill="#8a8a8f">after the cutoff: not admissible</text>
      ${body}</svg>`;
    const legend = `<div class="legend">
      <span><svg width="12" height="12"><circle cx="6" cy="6" r="3.6" fill="#18181a"/></svg>observed, as required</span>
      <span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="#fafaf8" stroke="#a4241b" stroke-width="1.6"/></svg>ghost: still there / still active</span>
      <span><svg width="12" height="12"><line x1="2" x2="10" y1="6" y2="6" stroke="#8a8a8f" stroke-width="2"/></svg>missing from a snapshot</span>
      <span><svg width="12" height="12"><line x1="6" x2="6" y1="2" y2="10" stroke="#8a8a8f"/></svg>workflow claim (not proof)</span>
      <span><svg width="20" height="20"><circle cx="10" cy="10" r="3.6" fill="#18181a"/><circle cx="10" cy="10" r="8.5" fill="none" stroke="#18181a"/></svg>the evidence the verdict cites</span>
      <span class="muted">faded: captured after the cutoff · click a mark to read the exhibit</span></div>`;
    return svg + legend + '<div class="exhibit empty" id="exhibit">Select a mark on the timeline to read its exhibit: the evidence item, when it was captured, and what it shows.</div>';
  }

  function showExhibit(c, r, m, isClaim) {
    const ev = G.evidence[m.ev] || {};
    const el = document.getElementById("exhibit");
    el.classList.remove("empty");
    const src = ev.kind === "activity" ? `system_activity.csv · ${esc(ev.type)} · reported ${esc(ev.result)}` : `${esc(ev.path || "")}${ev.origin ? ` · ${esc(ev.origin)}` : ""}`;
    const admissible = m.admissible ? "admissible: captured at or before the cutoff" : '<span class="red">not admissible: captured after the cutoff</span>';
    el.innerHTML = `<div class="head"><b>${esc(m.ev)}</b><span>${src}</span><span>captured ${esc(fmt(ev.t))}</span><span>observed ${esc(fmt(m.t))}</span></div>
      <pre>${isClaim ? esc(m.x) : `${esc(r.id)} → ${esc(m.state)}${m.copy && m.copy !== "primary" ? ` (copy: ${esc(m.copy)})` : ""}\n${esc(m.x)}`}</pre>
      <div class="verdict-line">${isClaim ? "a workflow result is a claim; it never proves state" : admissible}${!isClaim && m.ev === r.ev && m.admissible ? " · cited by the verdict" : ""}</div>`;
  }

  // ---------- case file ----------
  function recordsTable(c) {
    if (!c.resources.length) return "";
    const rows = c.resources.slice().sort((a, b) => (a.system + a.id).localeCompare(b.system + b.id)).map((r) => {
      const rule = G.rules[r.category];
      const ev = r.ev ? G.evidence[r.ev] : null;
      const v = r.compliant === true ? '<span class="ok-mark">as required</span>' : r.compliant === false ? '<span class="bad-mark">violation</span>' : '<span class="open-mark">not shown before the cutoff</span>';
      return `<tr><td class="m">${esc(r.id)}<span class="why">${esc(r.system)}</span></td>
        <td class="cat">${esc(r.category.replaceAll("_", " ").toLowerCase())}<span class="why">${rule ? `${esc(rule.rule_id)} · ${esc(rule.required_action)} · ${esc(rule.condition)}` : esc(r.target)}</span></td>
        <td class="m">${esc(r.state || "—")}</td>
        <td class="m">${r.ev ? `${esc(r.ev)}<span class="why">captured ${esc(day(ev && ev.t))}</span>` : '<span class="muted">—</span>'}</td>
        <td class="v">${v}</td></tr>`;
    }).join("");
    return `<table class="rec"><thead><tr><th>Record</th><th>Category · rule</th><th>State at cutoff</th><th>Evidence</th><th>Verdict</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function plan(c) {
    if (c.status === "NOT_APPLICABLE") return '<p class="muted">The request does not authorize deletion, so no step applies.</p>';
    const col = (phase, title, note) => {
      const s = c.steps.filter((x) => x.phase === phase);
      return `<div class="col"><div class="label">${title}</div>${note ? `<div class="muted" style="font-size:13px">${note}</div>` : ""}
        ${s.length ? `<ol>${s.map((x) => `<li class="${phase === "FINDING" ? "finding" : ""}"><span class="n">${x.step_no}</span><span class="box" aria-hidden="true"></span>
          <span><span class="op">${esc(OPS[x.operation] || x.operation)}</span><span class="res">${esc(x.system_id)} / ${esc(x.resource_id)}</span>
          <span class="ev">${x.evidence_id ? `evidence ${esc(x.evidence_id)}` : "future check"}</span></span></li>`).join("")}</ol>`
          : `<p class="empty">${phase === "FINDING" ? "No violation at the cutoff." : phase === "REMEDIATION" ? "Nothing to remediate." : "—"}</p>`}</div>`;
    };
    return `<div class="plan">${col("FINDING", "Findings", "what is wrong at the cutoff")}${col("REMEDIATION", "Remediation", "flows and restores first, then records")}${col("VERIFICATION", "Verification", c.status === "COMPLETE" ? "proven by the cited evidence" : "checks to pass after remediation")}</div>`;
  }

  function investigator(c) {
    const inv = c.investigator;
    if (!inv) return "";
    const p = inv.proposal || {};
    const adds = p.add || [];
    const dec = inv.decisions || [];
    const props = adds.map((a) => {
      const line = dec.find((x) => x.startsWith(`add ${a.resource_id} `)) || "";
      const ok = line.endsWith(": accepted");
      const reason = (line.match(/: rejected \((.*)\)$/) || [])[1] || "";
      return `<div class="proposal"><div class="ph"><span class="rid">${esc(a.resource_id)}</span><span class="pat">${esc(a.pattern || "pattern not named")}</span></div>
        <div class="code-verdict ${ok ? "acc" : "rej"}">code: ${ok ? "accepted, every hop verified" : `rejected · ${esc(reason)}`}</div>
        ${(a.chain || []).length ? `<ol class="chain">${a.chain.map((h, i) => `<li><span class="hop">hop ${i + 1} · ${esc(h.evidence_id)}${G.evidence[h.evidence_id] ? ` · captured ${esc(day(G.evidence[h.evidence_id].t))}` : ""}</span><q>${esc(h.quote)}</q></li>`).join("")}</ol>` : ""}
        ${a.reason ? `<details class="notes"><summary>the model's reason</summary>${esc(a.reason)}</details>` : ""}</div>`;
    }).join("");
    const vote = dec.find((x) => x.startsWith("classification"));
    return `<div class="inv-meta">flagged by code: ${inv.triggers.map(esc).join(", ")} · ${plural(inv.calls, "model call")}, ${plural(inv.tool_calls, "tool call")}${inv.error ? ` · <span class="red">${esc(inv.error)}</span>` : ""}${vote ? ` · ${/vote True/.test(vote) ? "its own reading: a deletion request (quote verified)" : /vote False/.test(vote) ? "its own reading: not a deletion request (quote verified)" : esc(vote)}` : ""}</div>
      ${props || '<p class="muted" style="margin:0 0 8px">No link proposed: nothing provable was found beyond what the pipeline already has.</p>'}
      ${p.notes ? `<details class="notes"><summary>the model's notes</summary>${esc(p.notes)}</details>` : ""}`;
  }

  function expectedDiff(c) {
    if (!c.gold) return "";
    const ours = new Set(c.steps.map(key)), exp = new Set(c.gold.steps.map(key));
    const miss = c.gold.steps.filter((s) => !ours.has(key(s)));
    const extra = c.steps.filter((s) => !exp.has(key(s)));
    if (c.gold.status === c.status && !miss.length && !extra.length) return '<p>Identical to the expected answer, step for step.</p>';
    return `<p class="muted" style="margin-top:0">Expected status ${esc(c.gold.status)}, ours ${esc(c.status)}.</p><div class="diff">
      ${miss.map((s) => `<div class="miss">missing · ${esc(s.phase)} ${esc(OPS[s.operation] || s.operation)} · ${esc(s.system_id)}/${esc(s.resource_id)} ${esc(s.evidence_id)}</div>`).join("")}
      ${extra.map((s) => `<div>extra · ${esc(s.phase)} ${esc(OPS[s.operation] || s.operation)} · ${esc(s.system_id)}/${esc(s.resource_id)} ${esc(s.evidence_id)}</div>`).join("")}</div>`;
  }

  function renderCase(set, id, story) {
    st.set = set;
    const c = cases().find((x) => x.id === id);
    if (!c) { app.innerHTML = `<div class="wrap"><a class="back" href="#/">← Register</a><p class="lede">No case ${esc(id)} in this dataset.</p></div>`; return; }
    const verdictBad = c.status === "INCOMPLETE";
    const rules = ruleLines(c);
    let n = 0;
    const part = (title, sub, html) => html ? `<section class="part"><h3><span class="no">${String(++n).padStart(2, "0")}</span>${title}</h3>${sub ? `<p class="sub">${sub}</p>` : ""}${html}</section>` : "";
    const storyBand = story ? (() => {
      const k = story.n, s = G.story[k - 1];
      return `<div class="story"><div class="wrap"><div class="idx">Guided reading<br>${k} of ${G.story.length}</div>
        <div><h4>${esc(s.title)}</h4><p>${esc(s.text)}</p></div>
        <nav><a href="#/story/${k - 1}" aria-disabled="${k <= 1}">← previous</a><a href="#/story/${k + 1}" aria-disabled="${k >= G.story.length}">next →</a></nav></div></div>`;
    })() : "";
    app.innerHTML = `${storyBand}<div class="wrap">
      <a class="back" href="#/">← Register</a>
      <div class="case-head">
        <div>
          <div class="label">Case file · ${st.set === "eval" ? "evaluation set" : "public sample"}</div>
          <h2>${esc(c.id)}</h2>
          <div class="who">${esc(c.email)}</div>
          <blockquote class="req">${esc(c.text)}</blockquote>
          <div class="req-note">${isDeletion(c) ? "read as a deletion request" : "read as a non-deletion request: nothing to audit"}</div>
        </div>
        <div class="stamps">
          <div class="stamp ${c.reported_status === "COMPLETE" && verdictBad ? "contradicted" : ""}"><div class="label">Workflow claim</div><div class="v">${esc(c.reported_status.replace("_", " "))}</div><div class="t">reported ${esc(fmt(c.reported_at))}</div></div>
          <div class="stamp ${verdictBad ? "bad" : ""}"><div class="label">Audit verdict</div><div class="v">${esc(c.status.replace("_", " "))}</div><div class="t">${verdictBad ? `${plural(remaining(c), "record")} left · ${plural(risks(c), "recurrence path")}` : isDeletion(c) ? "every record as required" : "no deletion authorized"}</div></div>
          <div class="dates"><span>requested <b>${esc(fmt(c.requested_at))}</b></span><span>cutoff <b>${esc(fmt(c.audit_at))}</b></span></div>
        </div>
      </div>
      ${isDeletion(c) ? part("Timeline", "Every record tied to this person, with each observation in the evidence. Only what was captured before the audit cutoff can decide the verdict.", timeline(c, story && G.story[story.n - 1].focus)) : ""}
      ${isDeletion(c) ? part("Verdict per record", "What the policy requires, what the evidence shows at the cutoff, and which evidence proves it.", recordsTable(c)) : ""}
      ${part("Plan", "", plan(c))}
      ${rules.length ? part("Rules that fired", "Where the audit refused to guess, ignored late evidence, or moved evidence to another request.", `<ul class="rules">${rules.map(([k, t]) => `<li><span class="k">${esc(k)}</span><span>${t}</span></li>`).join("")}</ul>`) : ""}
      ${c.investigator ? part("Investigator", "Code flagged this case. The LLM searched the whole evidence corpus; anything it proposes needs a proof chain that code checks hop by hop.", investigator(c)) : ""}
      ${c.gold ? part("Against the expected answer", "", expectedDiff(c)) : ""}
    </div>`;
    app.querySelectorAll(".tl .mark").forEach((g) => {
      const open = () => { const r = c.resources.slice().sort((a, b) => (a.system + a.id).localeCompare(b.system + b.id))[+g.dataset.r];
        if (g.dataset.m !== undefined) showExhibit(c, r, r.marks[+g.dataset.m], false); else showExhibit(c, r, r.claims[+g.dataset.c], true); };
      g.addEventListener("click", open);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
    window.scrollTo(0, 0);
  }

  // ---------- routing & keys ----------
  function go(h) { location.hash = h; }
  function route() {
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
  // Visual identity: "Ledger ink" (skin a). ?skin=plain shows the original monochrome version.
  document.body.dataset.skin = new URLSearchParams(location.search).get("skin") || "a";
  window.addEventListener("hashchange", route);
  document.getElementById("foot").innerHTML = `<span>read-only view of the audit results · exported ${esc(fmt(G.generated_at))} UTC</span><span>${G.eval.length} evaluation cases · ${G.samples.length} public samples · ${Object.keys(G.evidence).length} evidence items</span>`;
  route();
})();
