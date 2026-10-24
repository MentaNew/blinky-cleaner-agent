"""Single entry point for every model call.

- Refuses to call a provider unless the run was started with --allow-llm (the user must authorize calls).
- Caches responses on disk by request hash, so reruns cost nothing and stay deterministic.
- Writes one JSONL record per call (docs/EXPERIMENTS.md fields) to build/usage/<run_id>.jsonl.
API keys are read from the environment (optionally loaded from .env at runtime); they are never logged.
"""
from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from ..config import BUILD

CACHE_DIR = BUILD / "llm_cache"
USAGE_DIR = BUILD / "usage"


class LLMNotAuthorized(RuntimeError):
    pass


@dataclass
class LLMClient:
    allow_calls: bool = False
    run_id: str = field(default_factory=lambda: datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"))
    experiment: str = "pipeline"
    call_count: int = 0
    provider_call: object = None      # set in Milestone 5: fn(model, system, messages, params) -> dict
    cache_dir: Path = CACHE_DIR
    usage_dir: Path = USAGE_DIR

    def _key(self, payload: dict) -> str:
        return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()

    def call(self, *, model: str, system: str, messages: list, params: dict | None = None, notes: str = "") -> dict:
        params = {"temperature": 0, **(params or {})}
        payload = {"model": model, "system": system, "messages": messages, "params": params}
        key = self._key(payload)
        cache_file = Path(self.cache_dir) / f"{key}.json"
        if cache_file.exists():
            out = json.loads(cache_file.read_text())
            self._log(payload, out, cached=True, latency_ms=0, notes=notes)
            return out
        if not self.allow_calls or self.provider_call is None:
            raise LLMNotAuthorized("LLM calls are disabled (run with --allow-llm after the user authorizes).")
        t0 = time.time()
        out = self.provider_call(model, system, messages, params)
        latency = int((time.time() - t0) * 1000)
        self.call_count += 1
        Path(self.cache_dir).mkdir(parents=True, exist_ok=True)
        cache_file.write_text(json.dumps(out, sort_keys=True))
        self._log(payload, out, cached=False, latency_ms=latency, notes=notes)
        return out

    @staticmethod
    def _redact_images(messages: list) -> list:
        """Log images as a hash, not as base64 (docs/EXPERIMENTS.md: file path and hash for images)."""
        out = []
        for m in messages:
            content = m.get("content")
            if isinstance(content, list):
                parts = []
                for c in content:
                    if c.get("type") == "image_url":
                        url = c["image_url"]["url"]
                        parts.append({"type": "image", "sha256": hashlib.sha256(url.encode()).hexdigest()[:16],
                                      "bytes_b64": len(url)})
                    else:
                        parts.append(c)
                out.append({**m, "content": parts})
            else:
                out.append(m)
        return out

    def _log(self, payload: dict, out: dict, *, cached: bool, latency_ms: int, notes: str):
        Path(self.usage_dir).mkdir(parents=True, exist_ok=True)
        rec = {
            "ts": datetime.now(timezone.utc).isoformat(), "experiment": self.experiment, "run_id": self.run_id,
            "call": self.call_count, "model": payload["model"], "params": payload["params"],
            "system": payload["system"], "input": self._redact_images(payload["messages"]), "output": out.get("text"),
            "stop_reason": out.get("stop_reason"), "usage": None if cached else out.get("usage"),
            "cache_hit": cached, "latency_ms": latency_ms, "attempt": 1, "error": out.get("error"),
            "notes": notes,
        }
        with (Path(self.usage_dir) / f"{self.run_id}.jsonl").open("a") as fh:
            fh.write(json.dumps(rec, default=str) + "\n")
