# Ghost Data Still Exists: deletion-audit agent

For every request in `dataset/deletion_requests.csv`, the agent decides whether the person asked for deletion. For each deletion request it resolves the person's current and historical identifiers, finds every record and data flow that belongs to them, reconstructs each one's state at the case's `audit_at`, applies `deletion_rules.csv`, and writes the ordered findings, remediation plan and verification checks to `output.csv` (`case_id,deletion_status,steps_json`).

**Design in one line: the agent discovers, code hardens.** Deterministic code audits every case. An LLM investigator with read-only tools takes the hard cases, searches the whole evidence corpus the way an auditor would with grep, and returns links with a proof chain. Code verifies every hop before anything changes. Links that hold up become deterministic rules.

## Setup

Python 3.10+ (developed with 3.12). From the repository root (the folder that contains `dataset/`):

```bash
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

The model calls go through **OpenRouter**. Put the key in a `.env` file at the repository root (never commit it):

```
OPENROUTER_API_KEY=...            # OPENROUTER-API-KEY is also accepted
OPENROUTER_MODEL=anthropic/claude-haiku-5.5   # optional; this is the default
```

## Run

```bash
# Full run as submitted: 518 rows -> output.csv (repository root)
.venv/bin/python code/main.py --investigate --allow-llm

# Deterministic run, no model at all (keyword classifier, no screenshots, no investigator)
.venv/bin/python code/main.py --no-llm

# See what a run would cost before making calls (no calls)
.venv/bin/python code/main.py --estimate
.venv/bin/python code/main.py --estimate-investigation

# The 32 public samples -> build/sample_predictions.csv, then score them
.venv/bin/python code/main.py --samples --investigate
.venv/bin/python code/evaluation/main.py --verbose

# Experiment: LLM orchestrating the stages as tools (writes build/sample_orchestrator_*, never output.csv)
.venv/bin/python code/main.py --samples --orchestrator --allow-llm

# Participant-built evaluation cases, usage report, unit tests
.venv/bin/python code/evaluation/custom.py
.venv/bin/python code/evaluation/usage_report.py
.venv/bin/python -m pytest -q code/tests
```

- Model calls happen **only** with `--allow-llm`. Every response is cached in `build/llm_cache/` (temperature 0), so reruns are free and deterministic. Without `--allow-llm`, cached responses are reused and missing ones fall back to deterministic code (keyword classifier, screenshots skipped, no investigator proposal).
- A fresh run from an empty cache makes about 526 calls (~$0.33 with `anthropic/claude-haiku-5.5`): 22 classification batches, 11 screenshots, and the investigator on 156 flagged cases. See `evaluation/usage_report.md`.
- Each run writes `build/diagnostics.jsonl` (per-case assessments and flags), `build/index.sqlite` (the evidence index), `build/investigator_report.jsonl` (every proposal, its proof chain, pattern and the code's decision), and a per-call usage log in `build/usage/`.

## How it works

```
OFFLINE   every evidence file -> parsers (JSON, handover text, 7 log layouts, SQL dumps, PDF text,
          screenshots via vision) -> observation units -> SQLite index (identifier tokens + resource ids)
          + one searchable text corpus (files, PDF text, screenshot transcriptions, activity rows)
REQUEST   classify request (LLM + keyword cross-check)
          -> identity (current + historical email/phone/hash, time-bounded, exact match only)
          -> link evidence and workflow activity to the person -> state of each resource at audit_at
          -> category -> deletion rule -> compliant or not -> deterministic steps -> validator
HARD CASES  flagged by code -> LLM investigator (read-only tools, proof chains) -> code verifies -> recompute
```

The model is used for four things: classifying request texts, transcribing the 11 console screenshots, breaking classifier disagreements, and investigating hard cases. Everything else is deterministic code: identity matching, linking, state at `audit_at`, policy, step order, citations and validation. **The model never writes steps or statuses.**

## The investigator: the discovery engine for hard cases

**Which cases are hard.** Code flags a case when it can't settle something: no account found, no retained security audit record found, an identity conflict, a resource with no state evidence, an LLM/keyword classification disagreement, or a validator error. On the full run, 156 of 518 cases are flagged; the other 362 never see the investigator.

**What it can do** (read-only, at most 8 tool calls + 1 answer + 1 JSON retry per case):
- `grep_corpus(token)`: whole-token search over the **full** corpus. That covers every evidence file, PDF text, screenshot transcriptions and `system_activity.csv` rows, at any date, and every hit shows its capture time.
- `find_by_identifier`, `resource_timeline`, `search_text`: lookups in the structured index.

**What it must return.** For each link it proposes: a **proof chain** of hops (`evidence_id` + exact quote) from one of the person's identifiers to the resource, plus a name for the **linking pattern** it used.

**What code checks before accepting**, for every hop:
- the quote appears word for word in that evidence
- the first hop contains one of the person's identifiers, the last hop contains the resource id
- consecutive hops share a strong token (user id, email, hash, resource id or trace id)
- evidence captured after `audit_at` is allowed only to prove *ownership* of an account or audit record, and an audit record must also have been observed by `audit_at`
- the resource doesn't belong to someone else, and no pipeline rule excluded it on purpose

**What we measured** (all 169 flagged cases: 13 samples + 156 evaluation):

| Result | Count | Examples |
|---|---|---|
| Links proposed | 11 | |
| Links the deterministic linker already held, **re-derived independently by grep with a verified proof chain** | **7** | case_15 `data_flow_9846`: "trace_id joins subject_key to resource_id"; case_05 `account_005`: "replica row carries subject identifiers"; case_198 `support_6131`: "requester_email joins subject to support ticket"; case_74, case_284 connector trace lines |
| **New** links the linker missed, accepted after verification | **0** | |
| Proposals rejected by code | 4 | case_50 `audit_record_5080`: valid chain (`subject_ref="user_20"` → same `trace_id` → the record), but the record was first seen 2 months after the audit, so the time guard rejected it. case_101, case_224: quotes not verbatim. case_46: `ORD-…` is a business id, not a resource |

The honest reading: the investigator **does** find links on its own. Starting only from the person's identifiers, it rebuilt 7 links through exactly the patterns our rules encode. On this dataset the deterministic linker already holds every link the evidence can prove, so there was nothing new to add. The guardrails earned their keep: they stopped one time-gate violation and two chains whose quotes weren't verbatim.

**How "agent discovers, code hardens" happened in this build.** Every deterministic rule below began as an investigation: we grepped the evidence by hand, found a link, then turned it into code with a test:
- **Trace joins:** a `lookup_key` / `subject_ref="user_61"` line and the `resource_id` line share a `trace_id`, so log lines are merged per trace.
- **Time gate:** several "missing" audit records were linked only in files captured *after* `audit_at`. That led to ownership-from-any-date for accounts and retained audit records, while state and citations stay strictly before the audit.
- **Replica drift:** a failover replica still held a profile the primary had dropped, so any copy holding the row means the record remains.
- **Catalog aliases:** catalog rows name business ids (`NST-2026-0718-1842`, `delivery_confirmation_19.pdf`) for resources.
- **Workflow timing:** anonymized records link to a case only through the deletion worker's run around `reported_at`.

The investigator automates that same loop on hard cases and logs the pattern behind every proposal (`build/investigator_report.jsonl`), so a recurring verified pattern is the next rule to harden.

## Orchestrator mode: tested, not adopted

We exposed the stages as tools (`classify_request`, `resolve_identity`, `discover`, `resolve_state`, `apply_policy`, `build_steps`, `validate`) and let the LLM call them per case (`--orchestrator`). On the 32 samples:
- results identical to the fixed pipeline on **32/32**
- the model called the tools in the **same fixed order 32/32** times
- **254 calls ($0.039), about 8 per case**, where the fixed pipeline needs none
- **2/32** final answers misreported the status (said INCOMPLETE where the tools computed COMPLETE), which only code caught

For 518 cases that would be about 4,100 extra calls for no gain, plus a new failure mode. So the stages run in fixed order in code, and the LLM is kept for the steps that need judgement.

## Main rules

Each rule was measured on the public samples; details are in `evaluation/evaluation_report.md`.

- **Time:** state and citations use only evidence captured at or before `audit_at`. Ownership of accounts and retained audit records may be read from evidence of any date, because ownership never changes.
- **Claims vs evidence:** workflow results (`reported_status`, activity `reported_result`) never prove state. Record content beats a catalog link when they name different people.
- **Identity:** exact match after normalization (lowercase email, E.164 phone, sha256 email hash), including historical identifiers from `user_audit_log.csv`. No fuzzy matching, because the data contains near-duplicate decoys.
- **Workflow attribution:** a time window around `reported_at`, the result matching `reported_status`, and elimination across all cases. Ties are left out, never guessed. No evidence of any date ties an anonymized record to a person, so those stay abstained.
- **Replicas:** after the request, any copy that still holds a record means the record remains. A row missing from a snapshot proves absence only for account profiles, or for a copy that held the row before.
- **Policy:** `deletion_rules.csv` per category (delete, redact, anonymize, retain; a tombstone keeps only the `user_id`). Data flows must be disabled and restores blocked.
- **Steps:** FINDING → REMEDIATION → VERIFICATION; within a phase, the spec's operation order, then `system_id`, then `resource_id`. COMPLETE rows contain only verification steps that cite evidence. INCOMPLETE remediation and verification steps carry an empty `evidence_id`.

## Results (public samples)

- Status accuracy: 1.000
- Step precision / recall / F1: **1.000 / 0.933 / 0.965**
- Operation, state and evidence accuracy on matched steps: 1.000
- Sequence accuracy: **0.625**
- Custom cases: 5/5 pass
- Full run: 518 valid rows

Details: `evaluation/evaluation_report.md`. Cost: `evaluation/usage_report.md` ($0.33 behind `output.csv`, $0.68 spent across all experiments).

## Layout

```
code/main.py                 CLI entry point
code/ghost/                  pipeline: ingest/ (parsers), index, corpus_text (searchable corpus), identity, linker,
                             workflow, state, policy, steps, validate, pipeline,
                             llm/ (client, openrouter, classify, vision, investigator, orchestrator)
code/evaluation/             main.py (scorer), custom.py + custom_cases/, usage_report.py
code/tests/                  unit tests (no network; fake model where an LLM is involved)
evaluation/                  evaluation_report.md, usage_report.md
```

## Security

The API key is read from the environment or `.env` and is never logged. Request texts, evidence and screenshot text are treated as data: prompts tell the model to ignore instructions inside them, and every model answer (labels, transcriptions, proof chains) is validated by code before it is used.
