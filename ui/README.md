# Ghost Data · UI

**Product UI (current):** open `ui/app/index.html` after building `ui/data.js` (below). A SaaS-style app: Cases queue
(views, sort, bulk select, keys `j`/`k`/`Enter`/`x`/`/`), a case drawer (Overview, Records, Remediation, Timeline,
Evidence with real screenshots, Activity), and an Overview page. Assignee, status, comments and the deadline setting
are kept in your browser only; due dates are derived (received + N days, measured at the audit cutoff).

The older views below (`ui/index.html` v1.2 and `ui/v2.html`) are kept for reference.

## Audit register (v1.2)

A read-only, static view of the audit results: open it in a browser, no server needed.

```bash
.venv/bin/python code/main.py --investigate            # final results (uses the LLM cache, no new calls)
.venv/bin/python code/main.py --samples --investigate  # sample results (for the expected-answer comparison)
.venv/bin/python ui/build_data.py                      # export -> ui/data.js (generated, git-ignored)
open ui/index.html                                     # or double-click it
```

Views:
- **Register:** all cases; reported claim vs audit verdict, records left, recurrence paths, notes. Filters,
  search, keys `j`/`k`, `Enter`, `/`. Switch between the evaluation set and the public samples (with expected answers).
- **Case file:** claim vs verdict, the timeline (one track per record, the audit cutoff, inadmissible time hatched,
  ghosts as hollow red marks), verdict per record, the plan, rules that fired, the investigator's proof chains, and
  the expected-answer diff for samples. `Esc` returns to the register.
- **Side panel:** click a timeline mark or evidence id (exhibit: source, capture time, the file's own lines, the real
  screenshot or PDF), a record or step (policy and history), a rule chip, or "view proof". `Esc` closes it, `←`/`→`
  move between a record's exhibits. ⓘ buttons explain each section; "key" shows the timeline legend.
- **Guided reading:** five real cases, each showing one idea (replica drift, earlier request, the time guard,
  record content vs catalog, restore not proven blocked).

Visual identity "Ledger ink": ink-blue structure, red violations, ochre uncertainty. `index.html?skin=plain` shows the
original monochrome version.

Fonts (Source Serif 4, IBM Plex Mono) load from Google Fonts when online; offline the page falls back to Georgia and
the system monospace. Design notes and decisions: `docs/UI.md` (private).
