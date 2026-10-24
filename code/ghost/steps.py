"""Deterministic step generation from the assessment table.

Order: FINDING -> REMEDIATION -> VERIFICATION. Within a phase: the operation order of the spec table,
then system_id, then resource_id (ascending).
"""
from __future__ import annotations

from .models import Assessment, Step

FINDING_ORDER = ["REPORT_REMAINING_RECORD", "REPORT_EXPOSED_PII", "REPORT_ACTIVE_DATA_FLOW", "REPORT_RESTORE_RISK"]
REMEDIATION_ORDER = ["DISABLE_DATA_FLOW", "BLOCK_RESTORE", "DELETE_RECORD", "REDACT_RECORD", "ANONYMIZE_RECORD"]
VERIFICATION_ORDER = ["VERIFY_RECORD_ABSENT", "VERIFY_RECORD_PRESENT", "VERIFY_RECORD_REDACTED",
                      "VERIFY_RECORD_ANONYMIZED", "VERIFY_DATA_FLOW_DISABLED", "VERIFY_RESTORE_BLOCKED"]

OP_STATE = {
    "REPORT_REMAINING_RECORD": "PRESENT", "REPORT_EXPOSED_PII": "PRESENT",
    "REPORT_ACTIVE_DATA_FLOW": "ACTIVE", "REPORT_RESTORE_RISK": "ACTIVE",
    "DISABLE_DATA_FLOW": "DISABLED", "BLOCK_RESTORE": "BLOCKED", "DELETE_RECORD": "ABSENT",
    "REDACT_RECORD": "REDACTED", "ANONYMIZE_RECORD": "ANONYMIZED",
    "VERIFY_RECORD_ABSENT": "ABSENT", "VERIFY_RECORD_PRESENT": "PRESENT", "VERIFY_RECORD_REDACTED": "REDACTED",
    "VERIFY_RECORD_ANONYMIZED": "ANONYMIZED", "VERIFY_DATA_FLOW_DISABLED": "DISABLED",
    "VERIFY_RESTORE_BLOCKED": "BLOCKED",
}

# target -> (finding, remediation, verification) for a non-compliant resource
VIOLATION_OPS = {
    "DELETE": ("REPORT_REMAINING_RECORD", "DELETE_RECORD", "VERIFY_RECORD_ABSENT"),
    "REDACT": ("REPORT_EXPOSED_PII", "REDACT_RECORD", "VERIFY_RECORD_REDACTED"),
    "ANONYMIZE": ("REPORT_EXPOSED_PII", "ANONYMIZE_RECORD", "VERIFY_RECORD_ANONYMIZED"),
    "DISABLE": ("REPORT_ACTIVE_DATA_FLOW", "DISABLE_DATA_FLOW", "VERIFY_DATA_FLOW_DISABLED"),
    "BLOCK": ("REPORT_RESTORE_RISK", "BLOCK_RESTORE", "VERIFY_RESTORE_BLOCKED"),
}
# current state of a compliant resource -> verification operation
COMPLIANT_VERIFY = {
    "ABSENT": "VERIFY_RECORD_ABSENT", "PRESENT": "VERIFY_RECORD_PRESENT", "REDACTED": "VERIFY_RECORD_REDACTED",
    "ANONYMIZED": "VERIFY_RECORD_ANONYMIZED", "DISABLED": "VERIFY_DATA_FLOW_DISABLED",
    "BLOCKED": "VERIFY_RESTORE_BLOCKED",
}


def build_steps(assessments: list[Assessment]) -> tuple[str, list[Step]]:
    findings, remediations, verifications = [], [], []
    unverified = []   # resources known only from the workflow: no state evidence either way
    for a in assessments:
        if a.compliant is None:
            if a.target in VIOLATION_OPS:
                unverified.append((VIOLATION_OPS[a.target][2], a.system_id, a.resource_id, None))
            elif a.target == "RETAIN":
                unverified.append(("VERIFY_RECORD_PRESENT", a.system_id, a.resource_id, None))
            continue
        if a.compliant:
            op = COMPLIANT_VERIFY.get(a.current_state)
            if op:
                verifications.append((op, a.system_id, a.resource_id, a.evidence_id))
        elif a.target in VIOLATION_OPS:
            f, r, v = VIOLATION_OPS[a.target]
            findings.append((f, a.system_id, a.resource_id, a.evidence_id))
            remediations.append((r, a.system_id, a.resource_id, ""))
            verifications.append((v, a.system_id, a.resource_id, None))
    status = "INCOMPLETE" if findings else "COMPLETE"
    if status == "INCOMPLETE":   # verification describes future checks: no evidence yet
        verifications = [(op, s, r, "") for op, s, r, _ in verifications + unverified]
    # In a COMPLETE case every verification needs evidence, so unverified resources cannot be listed
    # (the pipeline flags them for the investigator).

    def ordered(items, order):
        return sorted(set(items), key=lambda x: (order.index(x[0]), x[1], x[2]))

    steps: list[Step] = []
    for phase, items, order in (("FINDING", findings, FINDING_ORDER),
                                ("REMEDIATION", remediations, REMEDIATION_ORDER),
                                ("VERIFICATION", verifications, VERIFICATION_ORDER)):
        for op, system, resource, ev in ordered(items, order):
            steps.append(Step(len(steps) + 1, phase, system, resource, op, OP_STATE[op], ev or ""))
    return status, steps
