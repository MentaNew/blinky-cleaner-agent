# Lessons from the first build (Ghost Data, deletion-audit tool, Oct 2026)

Four iterations, all on the same real data. Each was rejected for a clear reason, so the reasons are the lessons.

| Version | What it was | Verdict | Lesson |
|---|---|---|---|
| v1 "paper & ink" | serif + mono, hairlines, a ledger table, a cutoff-line timeline, story mode | "too sober", then "too much text, not enough interactivity" | Explanations belong one click away (panel, drawer), not on the page |
| v1.1 "Ledger ink" | navy structure, red stamps, ochre for uncertainty | more identity, still a costume | Add colour by giving it a meaning, not by tinting surfaces |
| v2 "presence vs absence" | funnel sentence on the landing page, red only on contradicted claims, solid vs ghost records | "bland, not professional; a summary is the wrong landing page" | A strong idea in the wrong genre still fails |
| Product UI | SaaS shell, queue landing, drawer, overview, derived and local ops fields | approved: "looks like a real product I could present" | The audience decides the genre |

## Rules that came out of it
1. **Ask "who works in it every day?" before any visual choice.** A tool you work in wants a queue, density,
   keyboard and actions. A report you read wants voice and narrative. Don't mix them.
2. **The familiar SaaS shell is not the enemy** when the product is a SaaS tool. Generic-looking means "no author":
   fix that with domain details (status vocabulary, icons per system, presence vs absence, exact-line evidence),
   not with an unusual layout.
3. **"Editorial ledger" is its own template:** mono everywhere, serif display, navy + brick red on cream, numbered
   sections, hairlines. It reads as taste, but as a costume.
4. **Alarm colour on most rows is wallpaper.** If 68% of rows are "incomplete", that is the quiet default; red marks
   the exception that matters (claims that were wrong).
5. **One encoding per fact.** A red pill, a red bar and a strikethrough on the same row is noise.
6. **Counts must reconcile.** "582 records" next to a "318" filter (cases) looked like a bug. Use one unit, or label it.
7. **Glyphs are not labels.** ⊙ and ⚯ as column headers forced decoding; info icons beside every title were filler.
8. **Missing data is a design decision, not a gap to fill.** Derive it (with the formula shown), let the user enter
   it (local), or say it is not connected. Never invent an assignee or a ticket.
9. **Show the source next to every summary,** e.g. the original request in its own card; AI output as a proposal
   with proof and the verdict, never as "AI insights".
10. **Verify visually yourself.** Most bugs were visible only in screenshots: overlapping labels, wrapped meta rows,
    the page scrolling under a sticky header.

## Round 2 lessons (trust and speed)
11. **Every number has one meaning and a label.** "354" in the sidebar, "518" on a tab and "550" in a footer looked
    like bugs. Write "354 open", "518 requests in this workspace", "508 of 518 requests".
12. **The deadline maths is the first thing a compliance buyer checks.** Use the legal rule (e.g. GDPR: one calendar
    month), say it in the column tooltip and footer, and pick the reference time on purpose (today vs the data's
    snapshot time). The same "27d left" on every row exposed a bad reference.
13. **Developer telemetry is not product copy.** "4 model calls · 10 tool calls" belongs behind a debug toggle;
    customers read "Automated review: no additional records found".
14. **Leftovers from older designs leak** (an uppercase strikethrough from the editorial version). Re-read the copy and
    styles after a redesign.
15. **Empty columns make the product look unused.** Hide them by default (a Columns menu) and show them when they get data.
16. **5 tabs at most,** in priority order; everything else goes under "More views".
17. **A drawer must not hide what you compare.** Make it narrower and collapse the grid to the key columns while it is open.
18. **The accent colour never encodes data;** volume bars are neutral, red only for the bad subset, and charts reuse
    the pill hues.
19. **Typing lag kills the "real product" feeling.** Cache per-row derived values, split the page into a shell and a
    grid, debounce the filter, and never rebuild the input you are typing in.
