"""Export the audit results into ui/data.js for the static UI (no model calls, no fabricated values).

Reads: dataset/*.csv, output.csv, build/sample_predictions.csv, build/(sample_)diagnostics.jsonl,
build/(sample_)investigator_report.jsonl, and the evidence index (screenshot transcriptions from the LLM cache only).
Writes: ui/data.js  ->  window.GHOST = {...}   (a .js file so the page also works from file:// without a server)

Usage (from the repository root): .venv/bin/python ui/build_data.py
"""
from __future__ import annotations

import csv
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "code"))

from ghost.config import BUILD, DATASET  # noqa: E402
from ghost.index import build_corpus  # noqa: E402
from ghost.llm.client import LLMClient  # noqa: E402
from ghost.llm.openrouter import configured_model  # noqa: E402
from ghost.normalize import parse_ts  # noqa: E402
from ghost.state import observations  # noqa: E402

FAR = datetime(9999, 1, 1, tzinfo=timezone.utc)
MAX_OBS = 28
SKIP_FIELDS = {"document_text", "details", "level", "instance", "pod", "region", "node", "events", "attempt",
               "duration_ms", "latency_ms", "took_ms", "shard", "integrity_seal", "metrics", "recent_activity"}

# Guided path: real cases, each showing one idea. Text states only facts checked during the build.
STORY = [
    {"case": "case_05", "set": "samples", "focus": "account_005", "title": "Replica drift",
     "text": "The workflow reported COMPLETE. The primary inventory captured on 09-05 no longer has the profile, "
             "but the failover replica dumped on 09-02 still holds account_005 with the person's email. Any copy "
             "still holding the row after the request means the record remains, so the audit says INCOMPLETE."},
    {"case": "case_33", "set": "eval", "focus": "export_1842", "title": "Old evidence belongs to the earlier request",
     "text": "Ingrid made two requests. The export seen on 06-18 falls inside her first request (case_52), so it "
             "is reported there. This case reports export_1842: the account statement NST-2026-0718-1842 in a PDF "
             "captured on 07-18, tied to the resource by a data-catalog alias."},
    {"case": "case_50", "set": "eval", "focus": None, "title": "The investigator is stopped by the time guard",
     "text": "Code flagged this case: no retained audit record found. The investigator followed trace tr-3789306 "
             "from subject_ref=\"user_20\" to audit_record_5080 and returned a valid proof chain, but the record is "
             "first seen two months after the audit. Code rejected it: a record that may not have existed yet "
             "cannot join this request."},
    {"case": "case_63", "set": "eval", "focus": None, "title": "Record content beats a catalog claim",
     "text": "A catalog row links marketing_001 to the requester, but the marketing profile itself (a screenshot) "
             "shows another person's name, email and phone. The record's content wins: it is not attributed to "
             "the requester, and the case is flagged for review."},
    {"case": "case_55", "set": "eval", "focus": "backup_9287", "title": "Restore not proven blocked",
     "text": "The backup console shows backup_9287 holding the person's data with no restore block. Policy keeps "
             "backups only if restore access can be blocked, and nothing shows it was, so this is a restore risk "
             "with a BLOCK_RESTORE remediation."},
]


def jl(path: Path) -> list[dict]:
    return [json.loads(l) for l in path.read_text().splitlines() if l.strip()] if path.exists() else []


def excerpt(u) -> str:
    if u.evidence_id.startswith("activity_"):
        f = u.fields
        return f"{f.get('event_type', '')} · {f.get('reported_result', '')} · {f.get('details', '')}"[:240]
    parts = []
    for k, v in u.fields.items():
        if k in SKIP_FIELDS or v in (None, "", "null") or isinstance(v, (dict, list)):
            continue
        parts.append(f"{k}={v}")
    return " ".join(parts)[:240]


def rules_by_category() -> dict:
    out: dict = {}
    for r in csv.DictReader(open(DATASET / "deletion_rules.csv", newline="")):
        out.setdefault(r["data_category"], []).append(r)
    return out


def main() -> int:
    corpus = build_corpus(client=LLMClient(allow_calls=False), model=configured_model())
    manifest = corpus.manifest
    activity = {r["activity_id"]: r for r in csv.DictReader(open(DATASET / "system_activity.csv", newline=""))}
    evidence = {}

    raw_cache: dict = {}
    lines_for: dict = {}          # evidence_id -> resource_id -> raw lines that mention the resource

    def raw_lines(eid: str, rid: str) -> list[str]:
        """The actual lines of the evidence file that mention the resource (text files and PDF text only)."""
        if eid not in manifest:
            return []
        path = DATASET / manifest[eid]["file_path"]
        if eid not in raw_cache:
            if path.suffix.lower() in (".json", ".log", ".txt", ".sql"):
                raw_cache[eid] = path.read_text().splitlines()
            elif path.suffix.lower() == ".pdf":
                from ghost.ingest.documents import pdf_text
                raw_cache[eid] = pdf_text(path).splitlines()
            elif eid in corpus.vision_text:
                raw_cache[eid] = corpus.vision_text[eid].splitlines()
            else:
                raw_cache[eid] = []
        pat = re.compile(r"(?<![\w])" + re.escape(rid) + r"(?![\w])")
        hits = [ln.strip()[:320] for ln in raw_cache[eid] if pat.search(ln)]
        return hits[:5]

    def kind_of(path: str) -> str:
        p = path.lower()
        if p.endswith(".sql"): return "db"
        if p.endswith(".log"): return "log"
        if p.endswith(".pdf"): return "pdf"
        if p.endswith(".png"): return "image"
        return "record"

    def note_evidence(eid: str):
        if not eid or eid in evidence:
            return
        if eid in manifest:
            m = manifest[eid]
            evidence[eid] = {"t": m["captured_at"], "path": m["file_path"], "origin": m["origin"], "kind": kind_of(m["file_path"])}
        elif eid in activity:
            a = activity[eid]
            evidence[eid] = {"t": a["event_time"], "kind": "activity", "type": a["event_type"],
                             "result": a["reported_result"], "details": a["details"]}

    def case_set(req_file: str, pred_file: Path, diag_file: Path, inv_file: Path, gold_file: Path | None):
        reqs = {r["case_id"]: r for r in csv.DictReader(open(DATASET / req_file, newline=""))}
        preds = {r["case_id"]: r for r in csv.DictReader(open(pred_file, newline=""))}
        diags = {d["case_id"]: d for d in jl(diag_file)}
        invs = {d["case_id"]: d for d in jl(inv_file)}
        gold = {r["case_id"]: r for r in csv.DictReader(open(gold_file, newline=""))} if gold_file else {}
        out = []
        for cid, req in reqs.items():
            audit = parse_ts(req["audit_at"])
            pred = preds.get(cid, {})
            d = diags.get(cid, {"assessments": [], "flags": []})
            steps = json.loads(pred.get("steps_json") or "[]")
            for s in steps:
                note_evidence(s["evidence_id"])
            resources = []
            for a in d["assessments"]:
                obs = observations(a["resource_id"], a["system_id"], corpus, FAR)
                obs = sorted(obs, key=lambda o: (not o.explicit, abs((o.observed_at - audit).total_seconds())))[:MAX_OBS]
                marks = []
                for o in sorted(obs, key=lambda o: o.observed_at):
                    note_evidence(o.evidence_id)
                    unit = next((u for u in corpus.by_resource.get(a["resource_id"], [])
                                 if u.evidence_id == o.evidence_id and u.observed_at == o.observed_at), None)
                    if o.explicit and o.evidence_id in manifest:
                        lines_for.setdefault(o.evidence_id, {}).setdefault(a["resource_id"], raw_lines(o.evidence_id, a["resource_id"]))
                    marks.append({"t": o.observed_at.isoformat(), "ev": o.evidence_id, "state": o.state,
                                  "explicit": o.explicit, "copy": o.copy,
                                  "admissible": evidence.get(o.evidence_id, {}).get("t", "") <= req["audit_at"]
                                  and o.observed_at <= audit,
                                  "x": excerpt(unit) if unit else "absent from this snapshot (row not present)"})
                claims = []
                for u in corpus.by_resource.get(a["resource_id"], []):
                    if u.evidence_id.startswith("activity_") and u.kind != "state":
                        note_evidence(u.evidence_id)
                        claims.append({"t": u.observed_at.isoformat(), "ev": u.evidence_id, "x": excerpt(u),
                                       "admissible": u.observed_at <= audit})
                resources.append({"system": a["system_id"], "id": a["resource_id"], "category": a["category"],
                                  "state": a["current_state"], "target": a["target"], "ev": a["evidence_id"],
                                  "compliant": a["compliant"], "flags": a["flags"], "marks": marks,
                                  "claims": sorted(claims, key=lambda c: c["t"])[-12:]})
            inv = invs.get(cid)
            if inv:
                for item in (inv.get("proposal") or {}).get("add") or []:
                    for h in item.get("chain") or []:
                        note_evidence(h.get("evidence_id", ""))
            g = gold.get(cid)
            out.append({"id": cid, "email": req["email"], "requested_at": req["requested_at"],
                        "reported_status": req["reported_status"], "reported_at": req["reported_at"],
                        "audit_at": req["audit_at"], "text": req["request_text"],
                        "status": pred.get("deletion_status", ""), "steps": steps, "flags": d["flags"],
                        "resources": resources,
                        "investigator": None if not inv else {
                            "triggers": inv["triggers"], "calls": inv["calls"], "tool_calls": inv["tool_calls"],
                            "error": inv["error"], "decisions": inv["decisions"], "proposal": inv["proposal"]},
                        "gold": None if not g else {"status": g["deletion_status"],
                                                    "steps": json.loads(g["steps_json"])}})
        return sorted(out, key=lambda c: int(c["id"].split("_")[1]))

    data = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "eval": case_set("deletion_requests.csv", ROOT / "output.csv", BUILD / "diagnostics.jsonl",
                         BUILD / "investigator_report.jsonl", None),
        "samples": case_set("sample_deletion_requests.csv", BUILD / "sample_predictions.csv",
                            BUILD / "sample_diagnostics.jsonl", BUILD / "sample_investigator_report.jsonl",
                            DATASET / "sample_output.csv"),
        "rules": rules_by_category(),
        "evidence": evidence,
        "lines": lines_for,
        "story": STORY,
    }
    out = ROOT / "ui" / "data.js"
    out.write_text("window.GHOST = " + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")
    print(f"wrote {out} ({out.stat().st_size / 1e6:.2f} MB): {len(data['eval'])} eval cases, "
          f"{len(data['samples'])} samples, {len(evidence)} evidence items")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
