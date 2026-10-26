---
name: product-ui
description: Design and build a professional, sellable product UI (a SaaS-style work tool) over a project's real data, as a static HTML/CSS/JS app with no build step. Use when the user wants a UI, dashboard, console, admin, review queue or "real product" front end for one of their projects (monitoring, auditing, validation, triage, AI-assistant results), or asks to redesign one that looks bland, generic, AI-made or "not professional".
---

# Product UI

Build the UI a company would buy and work in all day: a calm, dense app shell around a **work queue**, with a
detail **drawer**, an **overview** for managers, and identity carried by domain details. It always runs on the
project's **real data** and never invents values.

The method and the defaults come from building and iterating a real product UI three times. An editorial "report"
version and a minimal version were both rejected before this one was approved. Read `references/lessons.md` once
to avoid repeating them.

## Workflow

Follow these steps in order. Steps 1 and 3 need the user. If the project has an "I decide, you propose" rule (check
AGENTS.md / CLAUDE.md), give 2–3 options with a recommendation for each decision and wait.

1. **Discover the product.** Read the project's outputs and find:
   - who works in the tool and what their daily loop is (e.g. *what's at risk → mine → is it done → fix → prove*)
   - the main object (the queue row) and its children (records, evidence, steps)
   - the status vocabulary
   - the core story: the one gap the product exposes, such as "claimed done vs actually done"

   Questions to ask are in `references/discovery.md`. Write the answers into a design doc in the project (e.g.
   `docs/UI.md`), with a decision log (Date | Decision | Options | Why | DECIDED BY).
2. **Export the data.** Write an export script that turns the real outputs into one `data.js`
   (`window.APPDATA = {...}`), so the page works from `file://` with no server. No model calls; facts only.
   Pattern: `assets/export_data.example.py`.
3. **Decide with the user** (ask in one round):
   - what to do with operational fields the data lacks (recommend: derive or keep local, never invent; see
     Honesty rules)
   - first scope (recommend: queue + drawer, other pages as honest placeholders)
   - visual base (recommend: Inter + one accent)
   - where the files live (recommend: a new folder next to any older UI)
4. **Build from the template.** Copy `assets/template/` (`index.html`, `app.css`, `app.js`, `data.example.js`), then
   edit the `CONFIG` block at the top of `app.js`:
   - entity names, status mapping, saved views, grid columns, drawer tabs
   - icons: one per domain type, drawn on the 16px grid

   Component specs and tokens are in `references/design-system.md`. Architecture, state, routing and the pitfalls
   are in `references/patterns.md`.
5. **Add the domain's signature.** Pick one or two details that only this product can have:
   - presence vs absence chips
   - a cutoff line on a timeline
   - evidence opened on the exact line
   - claim vs result side by side

   This is where identity comes from: not colour, fonts or decoration.
6. **Verify.** Run all of `references/verification.md`:
   - `node --check`
   - headless Chrome screenshots of every page and drawer tab, read them yourself
   - a scripted interaction test

   Report "tested with X", with the real results.
7. **Record.** Update the design doc:
   - what was built
   - decisions and lessons
   - "how to implement" notes, and what is still to fix

   Commit locally if the user's rules allow it; never push.

## Defaults (change only with a reason)
- **Landing page = the queue,** not a summary. Summary numbers live on Overview, and each number opens a filtered view.
- **Saved views as tabs with counts** above the grid, instead of a KPI row. Counts are always in one unit (rows of
  the queue), so they reconcile with the filters.
- **Status pills:** four semantic colours (red, amber, green, grey), tinted. The accent colour is never a status;
  it is only for primary actions, selection, focus and the current nav item.
- **Mono only for identifiers, emails and timestamps;** a sans (Inter) for everything else.
- **Drawer for triage** (j/k still move between rows), plus "open full page" for deep work. Tabs answer one
  question each: Overview, children (records), plan, timeline, evidence, activity.
- **The source next to any summary:** show the original request or input text in its own card, and let every
  claim link to its evidence.
- **Keyboard:** `/` search, `j`/`k` move, `Enter` open, `x` select, `Esc` close.
- **Labelled counts:** one meaning per number everywhere ("354 open", "518 requests in this workspace").
- **At most 5 main tabs;** the rest under "More views". Hide empty or optional columns behind a Columns menu.
- **Drawer about 560px,** with the grid collapsing to its key columns while it is open.
- **Customer copy, not telemetry:** model and tool call counts only behind a "developer details" setting.
- **Fast typing:** cache derived values per row, debounce the filter, re-render only the grid (see patterns.md).

## Honesty rules (non-negotiable)
- Facts come only from the export. Never hardcode or invent numbers, names or statuses.
- **Derived fields** say how they are computed (tooltip + grid footer) and expose their parameter in Settings.
  Example: due = received + N days, measured at a fixed reference time.
- **User-entered fields** (assignee, workflow status, comments) start empty, live in `localStorage` (wrapped in
  try/catch), and the UI says "saved in this browser".
- **Missing integrations:** export real JSON and say "no ticketing system is connected"; copy the real CLI command
  for a re-run. Never a fake success.
- **Unbuilt pages** show an empty state that says so and points to what works.
- **Example data** in the template is flagged `_example: true`, and the app shows a banner until it is replaced.

## Avoid
- Gradients, glow, glassmorphism, sparkles or "AI ✨" labels, stock photos, illustrations, donuts and gauges.
- Placeholder people (John Doe, Acme) and vanity numbers with no action behind them.
- Showing the same fact three ways on every row (pill + red bar + strikethrough). One encoding per fact.
- Counts in mixed units (records vs cases) without a label.
- Editorial costume (serif + mono + numbered sections + hairlines everywhere) for a tool. It suits a report, not a
  work queue.
- Glyph-only column headers that need decoding; info icons instead of plain labels.
