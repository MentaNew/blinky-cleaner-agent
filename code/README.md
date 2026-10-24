# Ghost Data Still Exists: deletion-audit agent

For every request in `dataset/deletion_requests.csv`, the agent decides whether the person asked for deletion. For each deletion request it resolves the person's current and historical identifiers, finds every record and data flow that belongs to them, reconstructs each one's state at the case's `audit_at`, applies `deletion_rules.csv`, and writes the ordered findings, remediation plan and verification checks to `output.csv` (`case_id,deletion_status,steps_json`).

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

# Participant-built evaluation cases, usage report, unit tests
.venv/bin/python code/evaluation/custom.py
.venv/bin/python code/evaluation/usage_report.py
.venv/bin/python -m pytest -q code/tests
```

- Model calls happen **only** with `--allow-llm`. Every response is cached in `build/llm_cache/` (temperature 0), so reruns are free and deterministic. Without `--allow-llm`, cached responses are reused and missing ones fall back to deterministic code (keyword classifier; screenshots skipped; no investigator proposal).
- A fresh run from an empty cache makes about 61 calls (~$0.045 with `anthropic/claude-haiku-5.5`); see `evaluation/usage_report.md`.
- Each run also writes `build/diagnostics.jsonl` (per-case assessments and flags), `build/index.sqlite` (the evidence index), `build/investigator_report.jsonl`, and a per-call usage log in `build/usage/`.

## How it works

```
OFFLINE   every evidence file -> parsers (JSON, handover text, 7 log layouts, SQL dumps, PDF text,
          screenshots via vision) -> observation units -> SQLite index (identifier tokens + resource ids)
REQUEST   classify request (LLM + keyword cross-check)
          -> identity (current + historical email/phone/hash, time-bounded, exact match only)
          -> link evidence and workflow activity to the person -> state of each resource at audit_at
          -> category -> deletion rule -> compliant or not -> deterministic steps -> validator
          -> bounded LLM investigator on flagged cases (read-only tools; code accepts or rejects)
```

The model is used for four things: classifying the request text, transcribing the 11 console screenshots, breaking classifier disagreements, and investigating flagged cases. Everything else is deterministic code: identity matching, evidence linking, state at `audit_at`, policy, step order, citations and validation. The model never writes steps or statuses.

Main rules (each one measured on the public samples; details in `evaluation/evaluation_report.md`):

- **Time:** only evidence captured at or before `audit_at` is used, for linking as well as for state and citations.
- **Claims vs evidence:** workflow results (`reported_status`, activity `reported_result`) never prove state; only observations do. Record content beats a catalog link when they name different people.
- **Identity:** exact match after normalization (lowercase email, E.164 phone, sha256 email hash), including historical identifiers from `user_audit_log.csv`. No fuzzy matching, because the data contains near-duplicate decoys.
- **Workflow attribution:** records with no identifier left (anonymized profiles, 404 lookups) are tied to a case through the deletion worker's activity: a time window around `reported_at`, the result matching `reported_status`, elimination across all cases. Ties are left out, never guessed.
- **Replicas:** after the request, any copy (primary or replica) that still holds a record means the record remains. A row missing from a snapshot proves absence only for account profiles, or for a copy that held it before.
- **Policy:** `deletion_rules.csv` per category (delete, redact, anonymize, retain, tombstone keeps only the `user_id`); data flows must be disabled and restores blocked.
- **Steps:** FINDING → REMEDIATION → VERIFICATION; within a phase, the spec's operation order, then `system_id`, then `resource_id`. COMPLETE rows contain only verification steps citing evidence; INCOMPLETE remediation and verification steps carry an empty `evidence_id`.

## Layout

```
code/main.py                 CLI entry point
code/ghost/                  pipeline: ingest/ (parsers), index, identity, linker, workflow, state, policy,
                             steps, validate, pipeline, llm/ (client, openrouter, classify, vision, investigator)
code/evaluation/             main.py (scorer), custom.py + custom_cases/ (custom cases), usage_report.py
code/tests/                  unit tests (no network)
evaluation/                  evaluation_report.md, usage_report.md
```

## Results (public samples)

Status accuracy 1.000; step precision / recall / F1 1.000 / 0.902 / 0.948; operation, state and evidence accuracy on matched steps 1.000; sequence accuracy 0.531; 5/5 custom cases pass; the full run writes 518 valid rows. See `evaluation/evaluation_report.md`.

## Security

The API key is read from the environment or `.env` and is never logged. Request texts and screenshots are treated as data: prompts tell the model to ignore instructions inside them, and every model answer is validated by code before it is used.
