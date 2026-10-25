"""Investigator v2: proof chains are verified hop by hop in code (no model needed for these tests)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ghost.config import DATASET  # noqa: E402
from ghost.corpus_text import build_text_corpus, grep  # noqa: E402
from ghost.index import build_corpus  # noqa: E402
from ghost.llm.investigator import verify_chain  # noqa: E402
from ghost.normalize import parse_ts  # noqa: E402
from ghost.pipeline import Pipeline, load_requests  # noqa: E402

_corpus = build_corpus()
_reqs = load_requests(DATASET / "deletion_requests.csv") + load_requests(DATASET / "sample_deletion_requests.csv")
_pipe = Pipeline(_corpus, all_requests=_reqs)
_texts = build_text_corpus(_corpus)


def _case(cid):
    req = next(r for r in _reqs if r["case_id"] == cid)
    return req, _pipe.store.resolve_request(req["email"], parse_ts(req["requested_at"]))


def test_grep_is_whole_token():
    hits = grep(_texts, "audit_record_1707")
    assert hits and all("audit_record_17070" not in h["line"] for h in hits)
    assert not grep(_texts, "audit_record_170")          # prefix of a token is not a match


def test_valid_chain_accepted_for_ownership_hop_after_audit():
    req, ident = _case("case_30")
    chain = [{"evidence_id": "evidence_02",
              "quote": '"resource_id": "audit_record_1707", "subject_reference": "user_30"'}]
    ok, why = verify_chain(chain, "audit_record_1707", req, ident, _texts)
    assert ok, why


def test_chain_rejected_when_quote_not_in_file():
    req, ident = _case("case_30")
    chain = [{"evidence_id": "evidence_02", "quote": '"resource_id": "audit_record_1707", "subject_reference": "user_31"'}]
    ok, why = verify_chain(chain, "audit_record_1707", req, ident, _texts)
    assert not ok and "not found" in why


def test_chain_rejected_when_hops_do_not_share_a_token():
    req, ident = _case("case_30")
    chain = [{"evidence_id": "evidence_02", "quote": '"subject_reference": "user_30"'},
             {"evidence_id": "evidence_02", "quote": '"resource_id": "audit_record_4128"'}]
    ok, why = verify_chain(chain, "audit_record_4128", req, ident, _texts)
    assert not ok and "share" in why


def test_late_evidence_rejected_for_non_ownership_resource():
    req, ident = _case("case_30")
    chain = [{"evidence_id": "evidence_02", "quote": '"resource_id": "analytics_6077"'}]
    ok, why = verify_chain(chain, "analytics_6077", req, ident, _texts)
    assert not ok


def test_audit_record_first_seen_after_audit_is_rejected_even_with_valid_chain():
    """case_50 (audit 2026-07-14): audit_record_5080 is only seen in a 2026-09-15 log. The chain is valid, but the
    retained-record guard (observed by audit_at) applies to investigator additions too."""
    from ghost.llm.investigator import accept
    req, ident = _case("case_50")
    res = _pipe.run_case(req)
    proposal = {"classification": None, "remove": [], "notes": "", "add": [{
        "resource_id": "audit_record_5080", "pattern": "trace_id joins subject_ref to audit record",
        "chain": [{"evidence_id": "evidence_01", "quote": 'trace_id=tr-3789306 event=audit_record_query_started subject_ref="user_20"'},
                  {"evidence_id": "evidence_01", "quote": "trace_id=tr-3789306 resource_id=audit_record_5080"}]}]}
    corr, decisions = accept(proposal, req, res, _pipe, ident)
    assert corr["add"] == set()
    assert any("not observed by audit_at" in d for d in decisions)
