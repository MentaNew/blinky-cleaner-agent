# Design system

These are the tokens and component specs used by `assets/template/app.css`. Change the accent and fonts per project;
keep the structure.

## Tokens
| Token | Value | Use |
|---|---|---|
| `--bg` | `#f6f7f9` | app background, drawer body |
| `--surface` | `#ffffff` | sidebar, top bar, cards, grid |
| `--sunken` | `#f9fafb` | table headers, inputs, hovered rows |
| `--border` / `--border-2` | `#e4e7ec` / `#d0d5dd` | all borders; `-2` for buttons and inputs |
| `--text` / `-2` / `-3` | `#101828` / `#475467` / `#8a94a6` | primary, secondary, muted |
| `--accent` / `-2` / `-3` | `#4f46e5` / `#eef2ff` / `#c7d2fe` | primary action, selection, focus, current nav |
| red | `#b42318` on `#fef3f2`, border `#fecdca` | bad / needs action |
| amber | `#b54708` on `#fffaeb`, border `#fedf89` | warning / in progress |
| green | `#067647` on `#ecfdf3`, border `#abefc6` | good / verified |
| grey | `#475467` on `#f2f4f7`, border `#e4e7ec` | out of scope |
| `--sans` | Inter 400/500/600/700 | all UI text, 14px base |
| `--mono` | JetBrains Mono 400/500 | ids, emails, timestamps only, 12.5px |
| radius | 8px cards, 6px controls, 999px pills | |
| shadow | `0 1px 2px rgba(16,24,40,.05)` on cards and buttons; a large shadow only on the drawer | |
| spacing | 8px grid: page 24, card padding 12–14, gaps 8–16 | |

**Charts:** red `#d92d20`, amber `#f79009`, green `#17b26a`, grey `#98a2b3`, ink = `--text`. Use plain div bars, no
library.

## Shell
- **Sidebar** (232px, white, right border):
  - brand (a small logo glyph tied to the domain + name)
  - workspace switcher (a select)
  - nav items with 16px icons; the current item uses `--accent-2` background + accent text; an open-count badge on
    the queue item
  - footer: data freshness ("Exported … UTC") and totals
- **Top bar** (56px, sticky): breadcrumb (`Cases / case_33`), and a global search with a `/` kbd hint on the right.
- **Page:** 24px padding. Page header: h1 22px/600 + a one-line purpose, actions on the right (at most one primary).

## Queue page
- **Views (tabs with counts):** a bottom border, the active tab in accent with a 2px underline. The count badge is
  grey; the red badge is only for the "bad" view.
- **Toolbar:**
  - a filter input with an icon
  - on the right, keyboard hints (`j k move · Enter open · x select`)
  - when rows are selected, the filter is replaced by a dark bulk bar ("n selected · Assign to me · Mark in
    progress · Export · ×")
- **Grid:**
  - in a card, scroll inside `.gridwrap` (max-height ≈ viewport − 230px), with a sticky header
  - 13px text, 8×12 cell padding
  - sortable headers with a small sort icon and `aria-sort`
  - checkbox first column; rows not wrapped
  - hover = `--sunken`; open row = `--accent-2` + 2px accent inset on the first cell; keyboard row = grey inset
- **Columns, in order:** id (mono) · who (mono, lower-cased, ellipsis) · received · due · claim (mismatch icon if
  contradicted) · result pill · children count + type icons · risk (amber icon + count) · assignee (avatar + name
  or muted "Unassigned") · workflow status (ring dot).
- **Grid footer:** row count ("n of N"), plus how derived columns are computed.

## Pills, tags, buttons
- **Pill:** 12px/500, 1px border, tinted background, 6px dot before the label. One per row for the main status.
- **Tag:** 12px, grey background, 4px radius, for notes ("cited", "after cutoff"); amber `.warn` for "needs review".
- **Buttons:** default white with `--border-2` and a small shadow; `.primary` accent; `.ghost` no border;
  `.sm` compact; `.iconbtn` 6px padding, no border.

## Drawer
- `position: fixed; right: 0; width: min(780px, 64vw)`, sliding with `transform: translateX(103%)` → none
  (.2s cubic-bezier(.2,.7,.2,1)).
- **Header:**
  - row 1: id (mono 18px/600) + pill + tools on the right (open full page, close)
  - row 2: meta (email, received, due, assignee input with a datalist, status select)
  - row 3: actions (one primary)
  - tabs with count badges
- **Body:** `--bg` background, cards stacked with 12px gaps; card header 13px/600 with muted right-aligned meta.
- **Overview tab:** a summary card (two columns: claim | result, then a full-width one-line finding with an icon),
  the original-input card, a notes card (tag + sentence), an AI/investigator card (proposals with Accepted/Rejected
  pills and "View proof").
- **Children tab:** a table with an icon chip per row. Signature example: solid dark chip = data still there,
  dashed chip + muted id = gone.
- **Evidence tab:** a row expands in place to a key-value list, the real image, and the source lines in a mono
  `pre` block.
- **Activity tab:** a comment box at the top, then a feed (24px icon dot, text + small muted line, time on the right).
  System events and user events use different dot colours.

## Overview
- **KPI cards** (5 across): label with an icon, a 26px value, a muted sub-line that states the base ("64% of 254
  reported complete"). Every card is clickable and opens a filtered queue view.
- **Funnel card:** horizontal bars from the total to the story's key subset (the red bar for the bad subset).
- **"By category" card:** bars with icons, sorted descending.
- **"By month" card:** stacked bars in the four status colours, with a legend.

## Icons
- One sprite in `index.html`: `<symbol id="i-name" viewBox="0 0 16 16">`, paths only.
- CSS: `svg.ic { fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round }`.
- Draw one icon per domain type (each system, each evidence kind) plus UI icons (search, download, refresh, ticket,
  external, close, user, clock, comment, sort, mismatch).
