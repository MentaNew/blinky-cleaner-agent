"""Custom evaluation cases (participant-built): variants of public samples whose correct answer follows from the
sample's known answer. Each variant REPLACES its base case in the request set, so workflow attribution is solved
exactly as for the base case.

Usage: .venv/bin/python code/evaluation/custom.py
Classification uses the cached LLM labels when present, otherwise the keyword rules (custom texts are never sent
to a model by this script).
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))

from ghost.config import DATASET  # noqa: E402
from ghost.index import build_corpus  # noqa: E402
from ghost.llm.client import LLMClient  # noqa: E402
from ghost.llm.openrouter import configured_model  # noqa: E402
from ghost.normalize import parse_ts  # noqa: E402
from ghost.pipeline import Pipeline, load_requests  # noqa: E402
from main import score  # noqa: E402  (evaluation/main.py)

CASES = HERE / "custom_cases"


def main() -> int:
    corpus = build_corpus(client=LLMClient(allow_calls=False), model=configured_model())
    dataset_reqs = load_requests(DATASET / "deletion_requests.csv")
    samples = load_requests(DATASET / "sample_deletion_requests.csv")
    customs = load_requests(CASES / "custom_requests.csv")
    expected = {r["case_id"]: r for r in csv.DictReader(open(CASES / "custom_expected.csv", newline=""))}
    rows, results = [], []
    for c in customs:
        req = {k: c[k] for k in ("case_id", "email", "requested_at", "reported_status", "reported_at", "audit_at",
                                 "request_text")}
        reqs = dataset_reqs + [s for s in samples if s["case_id"] != c["base_case"]] + [req]
        pipe = Pipeline(corpus, all_requests=reqs)
        res = pipe.run_case(req)
        steps = [s.to_dict() for s in res.steps]
        audit = parse_ts(req["audit_at"])
        late = [s["evidence_id"] for s in steps if s["evidence_id"] and pipe.ev_times[s["evidence_id"]] > audit]
        if c["check"] == "no_late_citation":
            passed = not late and not res.errors
            detail = f"status {res.status}; cited evidence {sorted({s['evidence_id'] for s in steps if s['evidence_id']})}; late citations {late}"
            exact = None
        else:
            exp = expected[c["case_id"]]
            sc = score({c["case_id"]: (res.status, steps)},
                       {c["case_id"]: (exp["deletion_status"], json.loads(exp["steps_json"]))})
            exact = sc["sequence_accuracy"] == 1.0
            passed = exact and not res.errors
            detail = (f"status {res.status} (expected {exp['deletion_status']}); step F1 {sc['step_f1']:.3f}; "
                      f"exact sequence {exact}")
        results.append(passed)
        rows.append((c["case_id"], c["base_case"], c["purpose"], "PASS" if passed else "FAIL", detail,
                     [f for f in res.flags if f.split(":")[0] in {"classifier", "identity_conflict",
                                                                   "no_resources_found"}][:3]))
    for r in rows:
        print(" | ".join(str(x) for x in r))
    print(f"custom cases passed: {sum(results)}/{len(results)}")
    (HERE.parent.parent / "build").mkdir(exist_ok=True)
    (HERE.parent.parent / "build" / "custom_results.json").write_text(json.dumps(rows, indent=1, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
