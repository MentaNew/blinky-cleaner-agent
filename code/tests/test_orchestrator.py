"""Orchestrator experiment with a fake model (no network): in-order calls reproduce the pipeline exactly;
out-of-order calls are refused and counted."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ghost.config import DATASET  # noqa: E402
from ghost.index import build_corpus  # noqa: E402
from ghost.llm.client import LLMClient  # noqa: E402
from ghost.llm.orchestrator import ORDER, orchestrate  # noqa: E402
from ghost.pipeline import Pipeline, load_requests  # noqa: E402


def _calls(names):
    return {"text": "", "usage": {}, "tool_calls": [{"id": f"t{i}", "function": {"name": n, "arguments": "{}"}}
                                                    for i, n in enumerate(names)]}


def _fake(script):
    it = iter(script)
    return lambda model, system, messages, params: next(it)


def test_in_order_matches_pipeline_and_out_of_order_is_refused(tmp_path):
    corpus = build_corpus()
    reqs = load_requests(DATASET / "deletion_requests.csv") + load_requests(DATASET / "sample_deletion_requests.csv")
    pipe = Pipeline(corpus, all_requests=reqs)
    req = next(r for r in reqs if r["case_id"] == "case_11")
    expected = pipe.run_case(req)
    script = [_calls(ORDER), {"text": json.dumps({"status": expected.status, "done": True}), "usage": {}}]
    c = LLMClient(allow_calls=True, provider_call=_fake(script), cache_dir=tmp_path / "c", usage_dir=tmp_path / "u")
    out = orchestrate(req, pipe, c, "fake")
    assert out["error"] is None and out["out_of_order"] == 0
    assert out["session"].steps == [s.to_dict() for s in expected.steps]
    script2 = [_calls(["build_steps"]), {"text": json.dumps({"status": "COMPLETE", "done": True}), "usage": {}}]
    c2 = LLMClient(allow_calls=True, provider_call=_fake(script2), cache_dir=tmp_path / "c2", usage_dir=tmp_path / "u2")
    out2 = orchestrate(req, pipe, c2, "fake")
    assert out2["out_of_order"] == 1 and out2["error"] is not None
