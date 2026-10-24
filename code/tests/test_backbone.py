import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ghost.llm.classify import keyword_classify  # noqa: E402
from ghost.models import Assessment  # noqa: E402
from ghost.normalize import email_hash, norm_phone  # noqa: E402
from ghost.normalize import parse_ts  # noqa: E402
from ghost.steps import build_steps  # noqa: E402
from ghost.validate import validate_row  # noqa: E402


def test_normalizers():
    assert norm_phone("+1 (202) 555-0103") == "+12025550103"
    assert norm_phone("+48 601 623 422") == "+48601623422"
    assert email_hash(" Novak.Tomasz@icloud.com ") == email_hash("novak.tomasz@icloud.com")


def test_step_order_matches_sample_case_11():
    a = [
        Assessment("account_service", "account_4248", "USER_PROFILE", "ABSENT", "DELETE", "evidence_03", True),
        Assessment("search_service", "search_052", "SEARCH_INDEX_ENTRY", "PRESENT", "DELETE", "evidence_03", False),
        Assessment("analytics_platform", "analytics_2034", "ANALYTICS_PROFILE", "IDENTIFIABLE", "ANONYMIZE", "evidence_03", False),
        Assessment("support_platform", "support_864", "SUPPORT_MESSAGE", "IDENTIFIABLE", "REDACT", "evidence_03", False),
        Assessment("integration_service", "data_flow_9522", "DATA_FLOW", "ACTIVE", "DISABLE", "evidence_03", False),
        Assessment("security_service", "audit_record_9394", "SECURITY_AUDIT_LOG", "PRESENT", "RETAIN", "evidence_03", True),
    ]
    status, steps = build_steps(a)
    gold = json.loads(next(line for line in open(Path(__file__).resolve().parents[2] / "dataset/sample_output.csv")
                           if line.startswith("case_11,")).split(",", 2)[2].strip().strip('"').replace('""', '"'))
    assert status == "INCOMPLETE"
    assert [s.to_dict() for s in steps] == gold


def test_validator_rejects_future_evidence_and_bad_order():
    audit = parse_ts("2026-09-10T00:00:00Z")
    times = {"evidence_1": parse_ts("2026-09-11T00:00:00Z")}
    steps = [{"step_no": 1, "phase": "VERIFICATION", "system_id": "account_service", "resource_id": "account_1",
              "operation": "VERIFY_RECORD_ABSENT", "state": "ABSENT", "evidence_id": "evidence_1"}]
    errs = validate_row("COMPLETE", json.dumps(steps), audit, times)
    assert any("after audit_at" in e for e in errs)


def test_keyword_classifier_negations():
    assert keyword_classify("Please stop the promotional emails. I am not asking for deletion.")[0] is False
    assert keyword_classify("Please remove me from marketing lists only.")[0] is False
    assert keyword_classify("I would like the account associated with this address to be erased.")[0] is True
