"""Investigator plumbing with a fake model: no network, throwaway cache."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ghost.config import DATASET  # noqa: E402
from ghost.index import build_corpus  # noqa: E402
from ghost.llm import investigator  # noqa: E402
from ghost.llm.client import LLMClient  # noqa: E402
from ghost.normalize import parse_ts  # noqa: E402
from ghost.pipeline import Pipeline, load_requests  # noqa: E402


def _fake_provider(script):
    calls = iter(script)

    def call(model, system, messages, params):
        return next(calls)
    return call


def test_tool_loop_and_code_acceptance(tmp_path):
    corpus = build_corpus()
    reqs = load_requests(DATASET / "sample_deletion_requests.csv")
    pipe = Pipeline(corpus, all_requests=reqs + load_requests(DATASET / "deletion_requests.csv"))
    req = next(r for r in reqs if r["case_id"] == "case_11")
    res = pipe.run_case(req)
    ident = pipe.store.resolve_request(req["email"], parse_ts(req["requested_at"]))
    final = {"classification": None,
             "add": [{"resource_id": "search_052", "evidence_id": "evidence_03", "reason": "already there"},
                     {"resource_id": "search_8814", "evidence_id": "evidence_57", "reason": "decoy"},
                     {"resource_id": "account_77777", "evidence_id": "evidence_99", "reason": "bad evidence"}],
             "remove": [{"resource_id": "search_052", "reason": "try"}], "notes": "test"}
    script = [
        {"text": "", "tool_calls": [{"id": "t1", "function": {"name": "find_by_identifier",
                                                              "arguments": json.dumps({"value": req["email"]})}}],
         "usage": {}},
        {"text": json.dumps(final), "tool_calls": [], "usage": {}},
    ]
    client = LLMClient(allow_calls=True, provider_call=_fake_provider(script), cache_dir=tmp_path / "c",
                       usage_dir=tmp_path / "u")
    run = investigator.investigate(req, res, pipe, ident, client, "fake-model")
    assert run["calls"] == 2 and run["tool_calls"] == 1 and run["proposal"]["notes"] == "test"
    corr, decisions = investigator.accept(run["proposal"], req, res, pipe, ident)
    assert corr["add"] == set()                       # already present / other person / unknown evidence
    assert corr["remove"] == set()                    # evidence-linked resources cannot be removed
    assert any("already in the case" in d for d in decisions)
    assert any("proof chain" in d for d in decisions)             # no chain -> rejected


def test_invalid_json_gets_exactly_one_retry(tmp_path):
    corpus = build_corpus()
    reqs = load_requests(DATASET / "sample_deletion_requests.csv")
    pipe = Pipeline(corpus, all_requests=reqs + load_requests(DATASET / "deletion_requests.csv"))
    req = next(r for r in reqs if r["case_id"] == "case_11")
    res = pipe.run_case(req)
    ident = pipe.store.resolve_request(req["email"], parse_ts(req["requested_at"]))
    good = {"classification": None, "add": [], "remove": [], "notes": "ok after retry"}
    script = [{"text": "", "tool_calls": [], "usage": {}}, {"text": json.dumps(good), "tool_calls": [], "usage": {}}]
    client = LLMClient(allow_calls=True, provider_call=_fake_provider(script), cache_dir=tmp_path / "c",
                       usage_dir=tmp_path / "u")
    run = investigator.investigate(req, res, pipe, ident, client, "fake-model")
    assert run["calls"] == 2 and run["proposal"]["notes"] == "ok after retry" and run["error"] is None
    script2 = [{"text": "nope", "tool_calls": [], "usage": {}}, {"text": "still nope", "tool_calls": [], "usage": {}}]
    client2 = LLMClient(allow_calls=True, provider_call=_fake_provider(script2), cache_dir=tmp_path / "c2",
                        usage_dir=tmp_path / "u2")
    run2 = investigator.investigate(req, res, pipe, ident, client2, "fake-model")
    assert run2["calls"] == 2 and run2["proposal"] is None and "escalated" in run2["error"]


def test_add_rejected_when_a_pipeline_rule_excluded_the_resource():
    corpus = build_corpus()
    reqs = load_requests(DATASET / "deletion_requests.csv") + load_requests(DATASET / "sample_deletion_requests.csv")
    pipe = Pipeline(corpus, all_requests=reqs)
    req = next(r for r in reqs if r["case_id"] == "case_33")
    res = pipe.run_case(req)
    # The flag normally comes from the screenshot cache (git-ignored); set it directly to test acceptance only.
    res.flags.append("belongs_to_earlier_request:export_1260:case_52:evidence_23")
    ident = pipe.store.resolve_request(req["email"], parse_ts(req["requested_at"]))
    proposal = {"classification": None, "add": [{"resource_id": "export_1260", "evidence_id": "evidence_23",
                                                  "reason": "names the person"}], "remove": [], "notes": ""}
    corr, decisions = investigator.accept(proposal, req, res, pipe, ident)
    assert corr["add"] == set()
    assert any("excluded by pipeline rule" in d for d in decisions)
