"""Contract validator for one output row (AGENTS.md §6.3-6.6)."""
from __future__ import annotations

import json
import re
from datetime import datetime

from .steps import FINDING_ORDER, OP_STATE, REMEDIATION_ORDER, VERIFICATION_ORDER

PHASE_OPS = {"FINDING": FINDING_ORDER, "REMEDIATION": REMEDIATION_ORDER, "VERIFICATION": VERIFICATION_ORDER}
PHASES = ["FINDING", "REMEDIATION", "VERIFICATION"]
KEYS = {"step_no", "phase", "system_id", "resource_id", "operation", "state", "evidence_id"}
ID_RE = re.compile(r"^[a-z][a-z_]*$")          # system ids are snake_case (never a console display name)
RESOURCE_ID_RE = re.compile(r"^[a-z][a-z_]*_\d+$")


def validate_row(status: str, steps_json: str, audit_at: datetime, evidence_times: dict) -> list[str]:
    """evidence_times: id -> datetime for every citable id (file_id, activity_id, audit_id)."""
    errs = []
    if status not in {"COMPLETE", "INCOMPLETE", "NOT_APPLICABLE"}:
        errs.append(f"bad status {status}")
    try:
        steps = json.loads(steps_json)
    except json.JSONDecodeError as e:
        return [f"invalid json: {e}"]
    if not isinstance(steps, list):
        return ["steps_json is not an array"]
    if status == "NOT_APPLICABLE":
        return errs + ([] if steps == [] else ["NOT_APPLICABLE must have []"])
    last_phase, last_key = -1, None
    for i, s in enumerate(steps, 1):
        if set(s) != KEYS:
            errs.append(f"step {i}: keys {sorted(s)}")
            continue
        if s["step_no"] != i:
            errs.append(f"step {i}: step_no {s['step_no']}")
        if s["phase"] not in PHASES or s["operation"] not in PHASE_OPS.get(s["phase"], []):
            errs.append(f"step {i}: op {s['operation']} not allowed in {s['phase']}")
            continue
        if not ID_RE.match(str(s["system_id"])) or not RESOURCE_ID_RE.match(str(s["resource_id"])):
            errs.append(f"step {i}: bad system/resource id {s['system_id']!r} {s['resource_id']!r}")
        if OP_STATE[s["operation"]] != s["state"]:
            errs.append(f"step {i}: state {s['state']} for {s['operation']}")
        p = PHASES.index(s["phase"])
        key = (p, PHASE_OPS[s["phase"]].index(s["operation"]), s["system_id"], s["resource_id"])
        if p < last_phase or (last_key and key < last_key):
            errs.append(f"step {i}: out of order")
        last_phase, last_key = p, key
        ev = s["evidence_id"]
        future = status == "INCOMPLETE" and s["phase"] in {"REMEDIATION", "VERIFICATION"}
        if future and ev != "":
            errs.append(f"step {i}: future step must have empty evidence_id")
        if not future:
            if ev not in evidence_times:
                errs.append(f"step {i}: unknown evidence {ev!r}")
            elif evidence_times[ev] > audit_at:
                errs.append(f"step {i}: evidence {ev} captured after audit_at")
        if status == "COMPLETE" and s["phase"] != "VERIFICATION":
            errs.append(f"step {i}: COMPLETE may only contain verification")
    if status == "INCOMPLETE" and not any(s.get("phase") == "FINDING" for s in steps):
        errs.append("INCOMPLETE without findings")
    return errs
