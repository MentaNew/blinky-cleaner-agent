"""OpenRouter chat-completions adapter (OpenAI-compatible API), standard library only.

The API key is read from the environment variable named by OPENROUTER_KEY_ENV (default OPENROUTER_API_KEY),
optionally loaded from the repository's .env at runtime. The key is never printed or logged.
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request

from ..config import ROOT

ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_MODEL = "anthropic/claude-haiku-5.5"
# USD per token, from https://openrouter.ai/api/v1/models (read 2026-10-24).
PRICES = {"anthropic/claude-haiku-5.5": (0.10 / 1e6, 0.50 / 1e6)}


KEY_NAMES = ("OPENROUTER_API_KEY", "OPENROUTER-API-KEY", "OPENROUTER_KEY", "OPEN_ROUTER_API_KEY", "OPENROUTER_TOKEN")
MODEL_NAMES = ("OPENROUTER_MODEL", "OPENROUTER-MODEL")


def _api_key() -> str:
    try:
        from dotenv import load_dotenv
        load_dotenv(ROOT / ".env", override=False, encoding="utf-8-sig")   # tolerate a UTF-8 byte-order mark
    except ImportError:
        pass
    names = (os.environ["OPENROUTER_KEY_ENV"],) if os.environ.get("OPENROUTER_KEY_ENV") else KEY_NAMES
    for name in names:
        key = (os.environ.get(name) or "").strip().strip('"').strip("'")
        if key:
            return key
    raise RuntimeError(f"none of the environment variables {', '.join(names)} is set")


def provider_call(model: str, system: str, messages: list, params: dict, retries: int = 3) -> dict:
    body = {"model": model, "messages": [{"role": "system", "content": system}] + messages,
            "usage": {"include": True}, **params}
    data = json.dumps(body).encode()
    last_err = None
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(ENDPOINT, data=data, method="POST", headers={
            "Authorization": f"Bearer {_api_key()}", "Content-Type": "application/json",
            "X-Title": "ghost-data-deletion-audit"})
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                out = json.loads(resp.read())
            choice = out["choices"][0]
            usage = out.get("usage") or {}
            return {"text": choice["message"].get("content") or "", "stop_reason": choice.get("finish_reason"),
                    "tool_calls": choice["message"].get("tool_calls") or [],
                    "usage": {"input_tokens": usage.get("prompt_tokens"), "output_tokens": usage.get("completion_tokens"),
                              "cost_usd": usage.get("cost")},
                    "model": out.get("model", model), "attempt": attempt}
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:   # retry transient errors
            last_err = f"{type(e).__name__}: {getattr(e, 'code', '')} {getattr(e, 'reason', e)}"
            time.sleep(2 * attempt)
    raise RuntimeError(f"OpenRouter call failed after {retries} attempts: {last_err}")


def configured_model() -> str:
    """Model id from .env (OPENROUTER_MODEL or OPENROUTER-MODEL), else the default."""
    try:
        from dotenv import load_dotenv
        load_dotenv(ROOT / ".env", override=False, encoding="utf-8-sig")
    except ImportError:
        pass
    for name in MODEL_NAMES:
        if os.environ.get(name, "").strip():
            return os.environ[name].strip().strip('"').strip("'")
    return DEFAULT_MODEL
