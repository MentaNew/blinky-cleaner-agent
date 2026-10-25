"""Build evaluation/usage_report.md for the final full-dataset run that produced output.csv.

The final run reads most model responses from the disk cache (no new call, no cost at that moment); their token
counts and cost come from the call that originally produced them, matched by the call's unique label
(e.g. "classify batch 3", "vision evidence_23", "investigate case_63 round 2"). Labels are unique per run.

Usage: .venv/bin/python code/evaluation/usage_report.py [final_run_log.jsonl]
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXP = ROOT / "experiments"
FINAL = EXP / "2026-10-25-final-run.jsonl"
N_REQUESTS = 518
PRICE = {"anthropic/claude-haiku-5.5": (0.10, 0.50)}   # USD per million tokens, OpenRouter list (2026-10-24)


def load(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def main(argv: list[str]) -> int:
    final = load(Path(argv[1]) if len(argv) > 1 else FINAL)
    # Original (non-cached) usage for every label seen in any experiment log, latest wins.
    origin = {}
    for f in sorted(EXP.glob("*.jsonl")):
        for r in load(f):
            if not r.get("cache_hit") and r.get("usage"):
                origin[r["notes"].split(" sha256=")[0]] = (r["usage"], f.name)
    rows = []
    for r in final:
        label = r["notes"].split(" sha256=")[0]
        usage, src = (r["usage"], "this run") if not r["cache_hit"] else origin.get(label, (None, "missing"))
        rows.append({"label": label, "stage": label.split()[0], "model": r["model"], "cached": r["cache_hit"],
                     "in": (usage or {}).get("input_tokens") or 0, "out": (usage or {}).get("output_tokens") or 0,
                     "cost": (usage or {}).get("cost_usd"), "source": src})
    missing = [x["label"] for x in rows if x["source"] == "missing"]
    stages = defaultdict(lambda: {"calls": 0, "new": 0, "in": 0, "out": 0, "cost": 0.0})
    models = defaultdict(lambda: {"calls": 0, "in": 0, "out": 0, "cost": 0.0})
    for x in rows:
        for agg in (stages[x["stage"]], models[x["model"]]):
            agg["calls"] += 1
            agg["in"] += x["in"]
            agg["out"] += x["out"]
            agg["cost"] += x["cost"] or 0.0
        stages[x["stage"]]["new"] += 0 if x["cached"] else 1
    tot_in = sum(x["in"] for x in rows)
    tot_out = sum(x["out"] for x in rows)
    tot_cost = sum((x["cost"] or 0.0) for x in rows)
    inv_cases = sorted({x["label"].split()[1] for x in rows if x["stage"] == "investigate"})
    names = {"classify": "Request classification (22 batches × 25 texts, 518 eval + 32 samples)",
             "vision": "Screenshot extraction (11 PNG evidence files)",
             "investigate": f"Bounded investigator ({len(inv_cases)} triggered eval cases, tool rounds + JSON retries)"}
    lines = [
        "# Usage report: final full-dataset run",
        "",
        f"Run that produced `output.csv`: `code/main.py --investigate --allow-llm` (log `experiments/{(Path(argv[1]) if len(argv) > 1 else FINAL).name}`).",
        f"Requests in the evaluation set: {N_REQUESTS}. Provider: **OpenRouter**. Model: **{', '.join(models)}** (single model).",
        "",
        "Most responses in the final run came from the on-disk cache written when the calls were first made",
        "(same prompts, temperature 0). Token counts and cost below are the ones the provider returned for each call",
        "when it was first made, so they are the real cost of producing this output from scratch.",
        "",
        "## Per stage",
        "",
        "| Stage | Model calls | New calls in final run | Input tokens | Output tokens | Total tokens | Cost (USD) |",
        "|---|---|---|---|---|---|---|",
    ]
    for st, a in stages.items():
        lines.append(f"| {names.get(st, st)} | {a['calls']} | {a['new']} | {a['in']:,} | {a['out']:,} | "
                     f"{a['in'] + a['out']:,} | ${a['cost']:.4f} |")
    lines += ["", "## Per model and overall", "",
              "| Provider / model | Calls | Input tokens | Output tokens | Total tokens | Cost (USD) | Avg tokens / request | Avg cost / request |",
              "|---|---|---|---|---|---|---|---|"]
    for m, a in models.items():
        lines.append(f"| OpenRouter / `{m}` | {a['calls']} | {a['in']:,} | {a['out']:,} | {a['in'] + a['out']:,} | "
                     f"${a['cost']:.4f} | {(a['in'] + a['out']) / N_REQUESTS:,.1f} | ${a['cost'] / N_REQUESTS:.6f} |")
    lines.append(f"| **Overall** | **{len(rows)}** | **{tot_in:,}** | **{tot_out:,}** | **{tot_in + tot_out:,}** | "
                 f"**${tot_cost:.4f}** | **{(tot_in + tot_out) / N_REQUESTS:,.1f}** | **${tot_cost / N_REQUESTS:.6f}** |")
    pin, pout = PRICE.get(next(iter(models)), (0, 0))
    lines += [
        "",
        f"- Cost is the amount OpenRouter reported per call (`usage.cost`). Cross-check with list prices "
        f"(${pin:.2f} / ${pout:.2f} per million input / output tokens): ${tot_in * pin / 1e6 + tot_out * pout / 1e6:.4f}.",
        f"- Averages divide by the {N_REQUESTS} evaluation requests (classification batches also carry the 32 public samples).",
        f"- {N_REQUESTS - len(inv_cases)} of {N_REQUESTS} requests needed no investigator call; the deterministic pipeline",
        "  (parsing, identity, linking, state, policy, steps, validation) uses no model.",
        f"- Labels without a recorded original call: {missing or 'none'}.",
        "",
        "## All model calls made during development (every call ever sent, per experiment log)",
        "",
        "The final run above reuses most of these responses from the cache; this table is the actual money spent.",
        "",
        "| Experiment | Calls | Input tokens | Output tokens | Cost (USD) |",
        "|---|---|---|---|---|",
    ]
    grand = {"calls": 0, "in": 0, "out": 0, "cost": 0.0}
    for f in sorted(EXP.glob("*.jsonl")):
        recs = [r for r in load(f) if not r.get("cache_hit") and r.get("usage")]
        if not recs:
            continue
        i = sum(r["usage"]["input_tokens"] for r in recs)
        o = sum(r["usage"]["output_tokens"] for r in recs)
        c = sum(r["usage"].get("cost_usd") or 0 for r in recs)
        lines.append(f"| `{f.name}` | {len(recs)} | {i:,} | {o:,} | ${c:.4f} |")
        for k, v in (("calls", len(recs)), ("in", i), ("out", o), ("cost", c)):
            grand[k] += v
    lines.append(f"| **Total spent** | **{grand['calls']}** | **{grand['in']:,}** | **{grand['out']:,}** | **${grand['cost']:.4f}** |")
    lines += ["", f"Difference from the final-run table ({grand['calls'] - len(rows)} calls, "
              f"${grand['cost'] - tot_cost:.4f}): investigator runs on the public samples, and earlier investigator",
              "runs whose inputs later changed (cases were re-investigated when new rules changed what the investigator",
              "sees), so their responses are no longer used by the final output.", ""]
    out = ROOT / "evaluation" / "usage_report.md"
    out.parent.mkdir(exist_ok=True)
    out.write_text("\n".join(lines))
    print(f"wrote {out}; overall {len(rows)} calls, {tot_in + tot_out:,} tokens, ${tot_cost:.4f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
