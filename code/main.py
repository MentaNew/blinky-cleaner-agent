"""Ghost Data Still Exists - deletion-audit agent.

Usage (from the repository root):
    .venv/bin/python code/main.py                 # all 518 cases -> output.csv (no LLM calls)
    .venv/bin/python code/main.py --samples       # the 32 sample cases -> build/sample_predictions.csv
    .venv/bin/python code/main.py --cases case_33,case_34
LLM calls are disabled unless --allow-llm is given (and the user has authorized the run).
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from ghost.config import BUILD, DATASET, OUTPUT_CSV  # noqa: E402
from ghost.index import build_corpus, write_sqlite  # noqa: E402
from ghost.pipeline import Pipeline, load_requests  # noqa: E402
from ghost.llm.client import LLMClient  # noqa: E402
from ghost.llm import openrouter  # noqa: E402
from ghost.llm.classify import estimate_classify_tokens, keyword_classify, llm_classify_all  # noqa: E402
from ghost.llm.vision import estimate_vision_tokens  # noqa: E402
from ghost.llm import investigator  # noqa: E402
from ghost.normalize import parse_ts  # noqa: E402


def case_key(cid: str):
    return int(cid.split("_")[1]) if cid.split("_")[-1].isdigit() else cid


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", action="store_true", help="run the 32 public sample cases")
    ap.add_argument("--cases", default="", help="comma-separated case ids to run")
    ap.add_argument("--out", default="", help="output path")
    ap.add_argument("--allow-llm", action="store_true", help="permit model calls (needs user authorization)")
    ap.add_argument("--no-llm", action="store_true", help="do not even read the LLM cache (pure deterministic run)")
    ap.add_argument("--model", default=None, help="default: OPENROUTER_MODEL from .env, else anthropic/claude-haiku-5.5")
    ap.add_argument("--estimate", action="store_true", help="print planned LLM calls, tokens and cost; no calls")
    ap.add_argument("--investigate", action="store_true", help="run the bounded investigator on triggered cases")
    ap.add_argument("--estimate-investigation", action="store_true", help="list triggered cases and the worst-case call count; no calls")
    ap.add_argument("--orchestrator", action="store_true",
                    help="experiment: an LLM drives the deterministic stages as tools; compared with the pipeline "
                         "(writes build/orchestrator_*; never output.csv)")
    args = ap.parse_args(argv)

    args.model = args.model or openrouter.configured_model()
    all_reqs = load_requests(DATASET / "deletion_requests.csv") + load_requests(DATASET / "sample_deletion_requests.csv")
    if args.estimate:
        pin, pout = openrouter.PRICES.get(args.model, (0, 0))
        n_png = sum(1 for p in (DATASET / "evidence" / "images").glob("*.png"))
        for name, (calls, i, o) in (("classification", estimate_classify_tokens(all_reqs)),
                                    ("vision", estimate_vision_tokens(n_png))):
            print(f"{name:15s} calls={calls:3d} input~{i:,} output~{o:,} cost~${i * pin + o * pout:.4f} ({args.model})")
        return 0

    client = None if args.no_llm else LLMClient(allow_calls=args.allow_llm, provider_call=openrouter.provider_call)
    corpus = build_corpus(client=client, model=args.model)
    write_sqlite(corpus)
    classifier = keyword_classify
    if client is not None:
        labels = llm_classify_all(all_reqs, client, args.model)

        def classifier(text, _labels=labels, _by_text={r["request_text"]: r["case_id"] for r in all_reqs}):
            lab = _labels.get(_by_text.get(text, ""))
            kw, why = keyword_classify(text)
            if not lab:
                return kw, f"keyword:{why}"
            tag = f"{lab['source']}:{lab['intent']}:injection={lab['injection']}"
            if lab["keyword_agrees"]:
                return lab["authorizes_deletion"], tag
            # Disagreement guardrail: an explicit keyword match (negation or deletion verb) decides; the LLM decides
            # only when no keyword pattern matched. Always flagged for review.
            if why != "no deletion intent found":
                return kw, f"{tag}:DISAGREE->keyword({why})"
            return lab["authorizes_deletion"], f"{tag}:DISAGREE->llm"
    pipe = Pipeline(corpus, classifier=classifier, all_requests=all_reqs)
    if client is not None:
        print(f"LLM: {client.call_count} new calls this run (cache used for the rest); vision: {corpus.vision_report or 'n/a'}")

    src = DATASET / ("sample_deletion_requests.csv" if args.samples else "deletion_requests.csv")
    reqs = load_requests(src)
    if args.cases:
        wanted = set(args.cases.split(","))
        reqs = [r for r in reqs if r["case_id"] in wanted]
    out = Path(args.out) if args.out else (BUILD / "sample_predictions.csv" if args.samples else OUTPUT_CSV)
    out.parent.mkdir(parents=True, exist_ok=True)

    results = [pipe.run_case(r) for r in reqs]
    if args.orchestrator:
        return run_orchestrator(pipe, reqs, results, client, args)
    if args.investigate or args.estimate_investigation:
        results = run_investigator(pipe, reqs, results, client, args)
        if results is None:
            return 0
    results.sort(key=lambda r: case_key(r.case_id))
    with out.open("w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["case_id", "deletion_status", "steps_json"])
        for r in results:
            w.writerow([r.case_id, r.status, r.steps_json()])

    diag = BUILD / ("sample_diagnostics.jsonl" if args.samples else "diagnostics.jsonl")
    with diag.open("w") as fh:
        for r in results:
            fh.write(json.dumps({"case_id": r.case_id, "status": r.status, "flags": r.flags, "errors": r.errors,
                                 "assessments": [a.__dict__ for a in r.assessments]}, default=str) + "\n")
    n_err = sum(1 for r in results if r.errors)
    statuses = {s: sum(1 for r in results if r.status == s) for s in ("COMPLETE", "INCOMPLETE", "NOT_APPLICABLE")}
    print(f"wrote {len(results)} rows -> {out}")
    print(f"statuses: {statuses}; rows with validator errors: {n_err}; diagnostics -> {diag}")
    return 0


def run_orchestrator(pipe, reqs, results, client, args) -> int:
    """Experiment only: same deterministic stages, called by an LLM as tools; compared with the pipeline."""
    from ghost.llm.orchestrator import orchestrate
    if client is None:
        print("orchestrator: needs the LLM client (not --no-llm)")
        return 1
    by_case = {r.case_id: r for r in results}
    rows, report = [], []
    for req in reqs:
        o = orchestrate(req, pipe, client, args.model)
        s = o.pop("session")
        steps = s.steps if o["error"] is None else []
        status = s.status if o["error"] is None else "FAILED"
        ref = by_case[req["case_id"]]
        same = status == ref.status and steps == [x.to_dict() for x in ref.steps]
        rows.append([req["case_id"], status, json.dumps(steps, separators=(",", ":"), sort_keys=True)])
        report.append({**o, "orchestrator_status": status, "pipeline_status": ref.status, "identical_to_pipeline": same})
    tag = "sample_" if args.samples else ""
    with (BUILD / f"{tag}orchestrator_predictions.csv").open("w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["case_id", "deletion_status", "steps_json"])
        w.writerows(sorted(rows, key=lambda r: case_key(r[0])))
    (BUILD / f"{tag}orchestrator_report.jsonl").write_text("\n".join(json.dumps(x, default=str) for x in report) + "\n")
    n = len(report)
    print(f"orchestrator: {n} cases | identical to pipeline: {sum(x['identical_to_pipeline'] for x in report)} | "
          f"failed to finish: {sum(1 for x in report if x['error'])} | out-of-order tool calls: "
          f"{sum(x['out_of_order'] for x in report)} | model status disagrees with code: "
          f"{sum(1 for x in report if x.get('model_status') and x['model_status'] != x['orchestrator_status'])} | "
          f"LLM calls: {sum(x['calls'] for x in report)} (new this run: {client.call_count})")
    return 0


def run_investigator(pipe, reqs, results, client, args):
    """Triggered cases only. Proposals are accepted or rejected by code, then the case is recomputed."""
    by_id = {r["case_id"]: r for r in reqs}
    triggered = [(res, investigator.triggers(res, pipe)) for res in results]
    triggered = [(res, t) for res, t in triggered if t]
    pin, pout = openrouter.PRICES.get(args.model, (0, 0))
    calls, i, o = investigator.estimate(len(triggered))
    print(f"investigator: {len(triggered)} triggered cases; worst case {calls} calls, ~{i:,} in / ~{o:,} out tokens, "
          f"~${i * pin + o * pout:.4f}")
    for res, t in triggered:
        print(f"   {res.case_id}: {', '.join(t)}")
    if args.estimate_investigation:
        return None
    if client is None:
        print("investigator: skipped (--no-llm)")
        return results
    report = []
    out = {r.case_id: r for r in results}
    for res, t in triggered:
        req = by_id[res.case_id]
        ident = pipe.store.resolve_request(req["email"], parse_ts(req["requested_at"]))
        if ident is None:
            continue
        run = investigator.investigate(req, res, pipe, ident, client, args.model)
        corr, decisions = investigator.accept(run["proposal"], req, res, pipe, ident)
        if corr["add"]:
            pipe.extra_resources.setdefault(res.case_id, set()).update(corr["add"])
        if corr["remove"]:
            pipe.removed_resources.setdefault(res.case_id, set()).update(corr["remove"])
        if corr["classification"] is not None and "classifier_disagreement" in t:
            # keyword rules and LLM label disagree: the investigator's verified vote breaks the tie
            pipe.class_override[res.case_id] = corr["classification"]
        new = pipe.run_case(req)
        new.flags = new.flags + [f"investigated:{','.join(t)}"] + [f"investigator:{d}" for d in decisions]
        out[res.case_id] = new
        report.append({"case_id": res.case_id, "triggers": t, "calls": run["calls"], "tool_calls": run["tool_calls"],
                       "error": run["error"], "proposal": run["proposal"], "decisions": decisions,
                       "status_before": res.status, "status_after": new.status})
    report_path = BUILD / ("sample_investigator_report.jsonl" if args.samples else "investigator_report.jsonl")
    report_path.write_text("\n".join(json.dumps(x, default=str) for x in report) + "\n")
    print(f"investigator: {sum(x['calls'] for x in report)} calls used; report -> {report_path}")
    adds = [d for x in report for d in x["decisions"] if d.startswith("add ")]
    accepted = [d for d in adds if d.endswith(": accepted")]
    rediscovered = [d for d in adds if "independent chain verified" in d]
    print(f"investigator: {len(report)} cases, {len(adds)} proposed links, {len(accepted)} new links verified and "
          f"accepted, {len(rediscovered)} links the code already had independently re-derived with a verified chain")
    patterns = {}
    for d in adds:
        pat = d.split("pattern: ", 1)[1].split(")", 1)[0] if "pattern: " in d else "unnamed"
        key = (pat, "accepted" if d.endswith(": accepted") else "rejected")
        patterns[key] = patterns.get(key, 0) + 1
    for (pat, outcome), n in sorted(patterns.items(), key=lambda kv: -kv[1]):
        print(f"   pattern {outcome:8s} x{n}: {pat}")
    return [out[r.case_id] for r in results]



if __name__ == "__main__":
    raise SystemExit(main())
