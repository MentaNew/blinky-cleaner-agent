"""Score predictions against expected answers (default: the 32 public samples).

Metrics:
- status accuracy: deletion_status exact match per case.
- step precision / recall / F1: a step matches when (phase, system_id, resource_id, operation, state, evidence_id)
  all match (multiset match, step_no ignored).
- field accuracy: steps aligned on (phase, system_id, resource_id); share of aligned pairs with equal
  operation / state / evidence_id; plus share of expected (system_id, resource_id) pairs that were found.
- sequence accuracy: the whole steps array equals the expected one (order included).

Usage:
    .venv/bin/python code/evaluation/main.py [--pred build/sample_predictions.csv] [--gold dataset/sample_output.csv]
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIELDS = ("phase", "system_id", "resource_id", "operation", "state", "evidence_id")


def load(path: Path) -> dict:
    with path.open(newline="") as fh:
        return {r["case_id"]: (r["deletion_status"], json.loads(r["steps_json"])) for r in csv.DictReader(fh)}


def score(pred: dict, gold: dict) -> dict:
    n = len(gold)
    status_ok = seq_ok = 0
    tp = fp = fn = 0
    aligned = Counter()
    aligned_total = 0
    res_found = res_total = 0
    per_case = {}
    for cid, (gstatus, gsteps) in gold.items():
        pstatus, psteps = pred.get(cid, ("MISSING", []))
        status_ok += pstatus == gstatus
        g = Counter(tuple(s[k] for k in FIELDS) for s in gsteps)
        p = Counter(tuple(s[k] for k in FIELDS) for s in psteps)
        m = sum((g & p).values())
        tp += m
        fp += sum(p.values()) - m
        fn += sum(g.values()) - m
        gseq = [tuple(s[k] for k in FIELDS) for s in gsteps]
        pseq = [tuple(s[k] for k in FIELDS) for s in psteps]
        seq_ok += gseq == pseq and pstatus == gstatus
        pidx = {(s["phase"], s["system_id"], s["resource_id"]): s for s in psteps}
        for s in gsteps:
            key = (s["phase"], s["system_id"], s["resource_id"])
            if key in pidx:
                aligned_total += 1
                for k in ("operation", "state", "evidence_id"):
                    aligned[k] += pidx[key][k] == s[k]
        gres = {(s["system_id"], s["resource_id"]) for s in gsteps}
        pres = {(s["system_id"], s["resource_id"]) for s in psteps}
        res_found += len(gres & pres)
        res_total += len(gres)
        per_case[cid] = {"status": (pstatus, gstatus), "missing": sorted(set(gseq) - set(pseq)),
                         "extra": sorted(set(pseq) - set(gseq)), "seq_ok": gseq == pseq}
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    return {
        "cases": n,
        "status_accuracy": status_ok / n,
        "step_precision": prec, "step_recall": rec,
        "step_f1": 2 * prec * rec / (prec + rec) if prec + rec else 0.0,
        "field_accuracy": {k: aligned[k] / aligned_total if aligned_total else 0.0
                           for k in ("operation", "state", "evidence_id")},
        "resource_recall": res_found / res_total if res_total else 0.0,
        "sequence_accuracy": seq_ok / n,
        "per_case": per_case,
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--pred", default=str(ROOT / "build" / "sample_predictions.csv"))
    ap.add_argument("--gold", default=str(ROOT / "dataset" / "sample_output.csv"))
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args(argv)
    s = score(load(Path(args.pred)), load(Path(args.gold)))
    print(f"cases: {s['cases']}")
    print(f"status accuracy:   {s['status_accuracy']:.3f}")
    print(f"step P/R/F1:       {s['step_precision']:.3f} / {s['step_recall']:.3f} / {s['step_f1']:.3f}")
    print("field accuracy:    " + ", ".join(f"{k}={v:.3f}" for k, v in s["field_accuracy"].items()))
    print(f"resource recall:   {s['resource_recall']:.3f}")
    print(f"sequence accuracy: {s['sequence_accuracy']:.3f}")
    if args.verbose:
        for cid, d in s["per_case"].items():
            if d["seq_ok"] and d["status"][0] == d["status"][1]:
                continue
            print(f"\n{cid}: pred={d['status'][0]} gold={d['status'][1]}")
            for x in d["missing"]:
                print("   - missing", x)
            for x in d["extra"]:
                print("   + extra  ", x)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
