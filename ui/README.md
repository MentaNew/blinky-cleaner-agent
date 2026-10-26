# Ghost Data · audit register (UI v1)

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
  ghosts as hollow red marks; click a mark for its exhibit), verdict per record, the plan, rules that fired, the
  investigator's proof chains, and the expected-answer diff for samples. `Esc` returns to the register.
- **Guided reading:** five real cases, each showing one idea (replica drift, earlier request, the time guard,
  record content vs catalog, restore not proven blocked).

Visual identity "Ledger ink": ink-blue structure, red violations, ochre uncertainty. `index.html?skin=plain` shows the
original monochrome version.

Fonts (Source Serif 4, IBM Plex Mono) load from Google Fonts when online; offline the page falls back to Georgia and
the system monospace. Design notes and decisions: `docs/UI.md` (private).
