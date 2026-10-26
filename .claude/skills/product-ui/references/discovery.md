# Discovery: questions before building

Ask these in one or two rounds (multiple choice with a recommended option first). Write the answers into the
project's design doc.

## The product
1. **Who works in it every day,** and who reads it once a month? Examples: an analyst working a queue, a manager
   who wants rates and trends, a reviewer or auditor who needs proof.
2. **What is their loop?** Write it as 4–6 verbs, e.g. *see risk → pick mine → check one → fix → prove → close*.
   The pages follow this loop.
3. **What is one row of the queue?** (case, ticket, request, run, alert). What are its children? (records, evidence,
   steps, messages, files)
4. **What is the status vocabulary?** Map every raw status to one of four meanings:
   - bad / needs action (red)
   - warning / in progress (amber)
   - good / verified (green)
   - out of scope (grey)
5. **What is the core story?** The one gap the product exposes, e.g. "the workflow claimed complete; the evidence
   says no". It becomes a status (e.g. *Contradicted*), not decoration.
6. **Is there AI output?** Then show it as a proposal with its proof (quotes, sources) and the code's or the human's
   verdict, never as "AI insights" prose.

## The fields the data does not have
For each field a real product would show (assignee, due date/SLA, comments, ticket links, re-run), decide:
- **derive** it from real data (and say how),
- **keep it local** (user-entered, saved in the browser),
- **show it as not connected**, or
- **leave it out**.

Recommend: derive or keep local. Never invent.

## Scope and look
- **First scope:** the queue + drawer (recommended), or the full app.
- **Visual base:**
  - Inter + indigo (Linear/Vanta-like, recommended)
  - IBM Plex Sans + teal (technical)
  - Geist + near-black (minimal)
- **Location:** a new folder next to any older UI (recommended), or replace it.
- **Light / dark:** start light; dark is a later token swap.

## Signature (pick 1–2 with the user)
Details only this domain can have. Examples:
- presence vs absence (solid vs ghosted chip for data that should be gone)
- a cutoff line on a per-record timeline (only evidence before it counts)
- claim vs result side by side, with a mismatch icon
- evidence opened on the exact line of the source file, with the real screenshot
- a gated remediation plan (stop flows → fix records → verify)
