"""Option B: account ownership may come from evidence of any date; state and citations stay <= audit_at."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ghost.config import DATASET  # noqa: E402
from ghost.index import build_corpus  # noqa: E402
from ghost.normalize import parse_ts  # noqa: E402
from ghost.pipeline import Pipeline, load_requests  # noqa: E402


def test_case_26_account_owned_via_later_snapshot_but_cited_before_audit():
    corpus = build_corpus()
    reqs = load_requests(DATASET / "deletion_requests.csv") + load_requests(DATASET / "sample_deletion_requests.csv")
    pipe = Pipeline(corpus, all_requests=reqs)
    req = next(r for r in reqs if r["case_id"] == "case_26")
    res = pipe.run_case(req)
    steps = [s.to_dict() for s in res.steps]
    acc = [s for s in steps if s["system_id"] == "account_service"]
    assert [s["resource_id"] for s in acc] == ["account_5684"]
    assert acc[0]["evidence_id"] == "evidence_92"           # explicit 404 before audit_at
    audit = parse_ts(req["audit_at"])
    assert all(pipe.ev_times[s["evidence_id"]] <= audit for s in steps if s["evidence_id"])
    assert not res.errors


def test_case_30_retained_audit_record_owned_via_later_bundle_is_future_check():
    corpus = build_corpus()
    reqs = load_requests(DATASET / "deletion_requests.csv") + load_requests(DATASET / "sample_deletion_requests.csv")
    pipe = Pipeline(corpus, all_requests=reqs)
    req = next(r for r in reqs if r["case_id"] == "case_30")
    res = pipe.run_case(req)
    steps = [s.to_dict() for s in res.steps]
    sec = [s for s in steps if s["system_id"] == "security_service"]
    assert res.status == "INCOMPLETE"
    assert sec == [{**sec[0], "resource_id": "audit_record_1707", "operation": "VERIFY_RECORD_PRESENT",
                    "state": "PRESENT", "evidence_id": ""}]
    assert not res.errors
