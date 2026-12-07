# Blinky

**Proves whether a customer's data is really deleted.**

[![Live demo](https://img.shields.io/badge/demo-try%20it%20in%20your%20browser-1e2a44)](https://mentanew.github.io/blinky-cleaner-agent/)
[![Result](https://img.shields.io/badge/HackerRank%20Orchestrate-%23113%20of%204%2C094-3b5bdb)](#results)
![Design](https://img.shields.io/badge/the%20model%20investigates-code%20verifies-11683a)
![Samples](https://img.shields.io/badge/public%20samples-32%2F32%20verdicts-555)

**[▶ Try the live demo](https://mentanew.github.io/blinky-cleaner-agent/)** · [How it works](#how-it-works) · [Results](#results) · [Run it](#run-it) · [The challenge](#the-challenge)

A deletion workflow says **Complete**, yet the person's data survives in a replica, a support ticket, a backup, or a
sync job that keeps copying it back. Blinky audits each deletion request: it finds every copy of the person's data
across databases, logs, PDFs and screenshots, decides whether the deletion is truly complete, and writes the ordered
plan to finish it. **The model investigates; code verifies.**

Built solo for the "Ghost Data Still Exists" challenge of the HackerRank Orchestrate AI agent hackathon
(October 2026): ranked **#113 of 4,094** submitted agents.

## Try it in your browser

<p align="center">
  <a href="https://mentanew.github.io/blinky-cleaner-agent/"><img src="assets/readme/demo-plan.png" alt="The Blinky demo: case_62, which the workflow reported COMPLETE, rebuilt as an INCOMPLETE plan of 14 steps that matches the submitted answer" width="760"></a>
  <br><sub>case_62: the workflow claimed COMPLETE; Blinky's plan, rebuilt in the browser, matches the submitted answer and passes the validator.</sub>
</p>

The [demo page](https://mentanew.github.io/blinky-cleaner-agent/) recreates the case-review app (`ui/app`) on seven
of the 518 cases, with the answers Blinky submitted.

| Part of the demo | What it is |
|---|---|
| The seven cases, verdicts and steps | Blinky's submitted `output.csv` rows |
| SQL rows, log lines, console screenshots | The challenge's own evidence files |
| Request classifier, deletion policy, step builder, output validator | Ported from `code/ghost/`; they run in the browser and rebuild each plan exactly |
| Screenshot reading and the investigator | Shown as recorded, not run live |

## How it works

```mermaid
flowchart LR
  R[Deletion request] --> C{Classify<br/>LLM + keyword<br/>cross-check}
  C -- not a deletion --> NA[NOT_APPLICABLE · no steps]
  C -- deletion --> I[Resolve identity<br/>current and past<br/>emails, phones, hashes]
  E[(Evidence index<br/>SQL dumps · 7 log formats<br/>PDFs · screenshots)] --> L
  I --> L[Link records and data flows<br/>state at the audit cutoff]
  L --> P[Apply deletion policy<br/>delete · redact · anonymise<br/>retain · disable · block]
  P --> S[Build ordered steps<br/>findings → remediation → checks]
  S --> V{Validator}
  V --> O[output.csv]
  L -. flagged hard cases .-> X[Investigator LLM<br/>read-only corpus search]
  X -. proof chain .-> K{Code checks<br/>every hop}
  K -. verified links only .-> L
```

- **The model is used only where judgement is needed:** classifying request texts, transcribing 11 console
  screenshots, and investigating the hard cases. Identity matching, linking, state at the audit cutoff, policy, step
  order, citations and validation are deterministic code. **The model never writes steps or verdicts.**
- **Hard cases go to an investigator.** On the 156 cases code flags, a model with read-only tools greps the whole
  evidence corpus and must return a proof chain: exact quotes, hop by hop, from one of the person's identifiers to the
  record. Code checks every hop (verbatim quote, shared token, evidence captured before the audit) before accepting.
- **Tested and dropped:** an LLM orchestrating the stages as tools gave identical results at about 8 calls per case
  and misreported 2 of 32 verdicts, so the stages run as a fixed pipeline.

<p align="center">
  <img src="assets/readme/demo-evidence.png" alt="The Evidence tab of the demo: the backup console screenshot a step cites, captured before the audit cutoff" width="640">
  <br><sub>Every finding cites evidence captured before the audit cutoff: here, the backup console screenshot behind a restore-risk finding.</sub>
</p>

## Results

On the 32 public sample cases with known answers ([evaluation report](evaluation/evaluation_report.md)):

| Metric | Score |
|---|---|
| Deletion verdicts correct | **32 / 32** |
| Step precision / recall | **1.000 / 0.933** (no wrong or extra step; the misses are checks it abstained from) |
| Whole answer identical, order included | 20 / 32 |
| Participant-built cases (incl. a prompt injection) | 5 / 5 pass |
| Full set | 518 rows, 0 validator errors, about 526 model calls for ~$0.33 |

The rules were developed on these same samples, so the scores are optimistic about unseen cases.

## Run it

Full setup, options and design notes: [code/README.md](code/README.md).

```bash
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python code/main.py --no-llm                 # deterministic run, no model
.venv/bin/python code/main.py --investigate --allow-llm  # full run as submitted (needs OPENROUTER_API_KEY)
.venv/bin/python code/evaluation/main.py --verbose     # score the public samples
```

## The challenge

<details>
<summary>The organisers' brief for "Ghost Data Still Exists" (HackerRank Orchestrate, October 2026)</summary>


## Ghost Data Still Exists

Build an AI agent that audits whether a user's personal data was actually deleted.

A deletion workflow may report **Complete** while data still exists in databases, logs, support attachments, exports, search indexes, archives, or backups. Sync and restore processes may also bring deleted data back.

For each request, the agent must first determine whether deletion was actually requested. It then returns `COMPLETE`, `INCOMPLETE`, or `NOT_APPLICABLE`, reports any remaining data or recreation risk, and produces the ordered remediation and verification steps required to finish an authorized deletion safely.

Read [`problem_statement.md`](./problem_statement.md) for the complete challenge contract.

---

## Quick Start

Clone the repository and move into the project directory:

```bash
git clone https://github.com/interviewstreet/hackerrank-orchestrate-october26.git
cd hackerrank-orchestrate-october26
```

Start your AI coding tool from the **repository root** so it automatically reads [`AGENTS.md`](./AGENTS.md) and logs your session turns to `log.txt` in the root directory.

Build your solution in `code/main.py`, or use another language and document its setup and run command clearly in your README.

Your solution must:

- Read the input files from `dataset/`
- Generate one prediction row for every request in `dataset/deletion_requests.csv`
- Write the final predictions to `output.csv` in the repository root

Run the starter Python entry point with:

```bash
python3 code/main.py
```

The blank template at `dataset/output.csv` is provided as a reference. Your final generated file for submission must be the root-level `output.csv`.


## Dataset

All participant-facing files are in `dataset/`:

| File | Contents |
| --- | --- |
| `deletion_requests.csv` | 518 requests |
| `sample_deletion_requests.csv` | 32 sample requests |
| `sample_output.csv` | Correct sample answers |
| `user_identities.csv` | Current user identities |
| `user_audit_log.csv` | Historical identity changes |
| `system_activity.csv` | Activity across services and data processes |
| `deletion_rules.csv` | Required treatment for each data category |
| `evidence_files.csv` | Manifest of supplied evidence files |
| `output.csv` | Blank output template |

Evidence is stored under `dataset/evidence/` and may include PDFs, images, logs, JSON, plain text, or SQL snapshot exports. SQL captures may contain a primary database, regional replicas, a reporting replica, or a failover replica so replication drift can be investigated directly. The `.sql` files are readable as text and executable with SQLite.

Only `deletion_requests.csv` requires answers. The other files provide evidence and context.

---

## Output

Create `output.csv` with these columns in this exact order:

```text
case_id,deletion_status,steps_json
```

Produce exactly one row per request. `deletion_status` is `COMPLETE`, `INCOMPLETE`, or `NOT_APPLICABLE`. `steps_json` is an ordered JSON array containing findings, remediation actions, and verification checks. Use an empty array (`[]`) for `NOT_APPLICABLE`. Evidence references may be a `file_id`, `activity_id`, or `audit_id`. Determine the resource state at `audit_at` from the available evidence; reported workflow statuses and operation results are claims. Use `dataset/sample_output.csv` as the format reference.

The final file must contain 518 data rows sorted by `case_id` (plus the header row). The grader parses `steps_json` as JSON, so object-key order and whitespace do not matter; array order does. Order findings, remediation, and verification in that phase order. Within a phase, follow the operation order in the problem statement, then sort by `system_id` and `resource_id`.

---

## Evaluation

`output.csv` will be compared with hidden canonical answers. Scoring considers:

- deletion assessment accuracy;
- current and historical identity resolution;
- discovery of remaining data and recreation risks;
- correct policy application and evidence references; and
- completeness and ordering of remediation and verification steps.

Your `code.zip` must include:

```text
code/evaluation/evaluation_report.md
code/evaluation/usage_report.md
```

- `evaluation_report.md` must cover case, row, field, and sequence accuracy, at least three additional evaluation cases created by you, failures found, and improvements made.
- `usage_report.md` must cover the final full-dataset run, including model providers and names, model calls, input and output tokens, total and average tokens per request, and estimated total and per-request cost. Include per-model and overall totals when using multiple models.

**Important:** Place `evaluation_report.md` and `usage_report.md` inside `code/evaluation/` (matching `code/evaluation/main.py` in this starter layout), write your complete evaluation metrics, custom evaluation test cases, and token/cost breakdowns directly inside those Markdown files, and keep prompts in source code or Markdown files. Automated code evaluation ignores raw data files (`.csv`, `.tsv`, `.json`, `.jsonl`, `.sql`, `.log`), so content stored only in those formats will not be visible to the code judge or AI interviewer.

---

## Chat Transcript

This repository includes [`AGENTS.md`](./AGENTS.md), which instructs compatible AI coding tools to append conversation summaries to `log.txt` in the repository root:

| Platform | Path |
| --- | --- |
| macOS / Linux | `<repo root>/log.txt` |
| Windows | `<repo root>\log.txt` |

- Always launch your AI coding agent from the repository root (or explicitly ask it to read `./AGENTS.md` first) so every turn is logged to `log.txt` with the required `User Prompt`, `Agent Response Summary`, `Actions`, and `Context` sections.
- Upload `log.txt` directly as your `chat_transcript` submission on HackerRank.
- Do not include API keys, tokens, credentials, or secrets in prompts, code, configuration, or `log.txt`.

---

## Packaging `code.zip` and Submission

| Item | Description |
| --- | --- |
| `code.zip` | Runnable solution, prompts, configuration, `README.md`, and `evaluation/` reports |
| `output.csv` | One answer row for each of the 518 requests in `dataset/deletion_requests.csv` |
| `chat_transcript` | The root `log.txt` file generated by your coding agent |
| AI interview | Live explanation of your architecture, approach, and evaluation |

You may use any programming language, model, framework, or retrieval approach. Include clear setup and execution instructions in `README.md` inside `code.zip`.

To package `code.zip` from the repository root without bundling the dataset:

**macOS / Linux:**

```bash
zip -r code.zip README.md code -x "*/__pycache__/*" "*/.venv/*" "*/venv/*" "*/node_modules/*" "*/.git/*" "*/.DS_Store"
```

**Windows (PowerShell):**

```powershell
Compress-Archive -Path README.md, code -DestinationPath code.zip -Force
```

When packaging `code.zip`:

- Keep your evaluation reports in `code/evaluation/` so they are bundled automatically with `code` (or add `evaluation` to the archive command above if you placed them in a top-level `evaluation/` directory).
- Do **not** include `dataset/`, virtual environments (`.venv`, `venv`, `node_modules`), or build caches (`__pycache__`). On Windows, keep `.venv` at the repository root (outside `code/`) and remove any `code/__pycache__` folders before running `Compress-Archive`.
- Do **not** include nested archives (`.zip`, `.tar`, `.gz`, `.tgz`, `.7z`, `.rar`) inside `code.zip` — submissions containing nested archive files will be rejected.

Before submitting, confirm that:

- `output.csv` has the exact header `case_id,deletion_status,steps_json` and contains all 518 data rows sorted by `case_id`;
- every `steps_json` value is a valid JSON array with consecutive step numbers starting at `1`;
- findings cite valid evidence IDs, and `COMPLETE` verification steps cite evidence proving the current state;
- proposed remediation and future verification steps use an empty `evidence_id` (`""`);
- `code.zip` includes your runnable code, `README.md`, `code/evaluation/evaluation_report.md`, and `code/evaluation/usage_report.md`;
- `log.txt` follows the `AGENTS.md` turn format and is uploaded to the `chat_transcript` slot; and
- no API keys, credentials, real personal data, or sensitive configuration values are included.

</details>
