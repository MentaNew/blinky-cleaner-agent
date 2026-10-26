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
