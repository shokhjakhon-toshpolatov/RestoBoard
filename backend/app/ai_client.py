"""Minimal OpenRouter (OpenAI-compatible) streaming chat client with tool calls. Configuration comes only from the environment /
backend/.env: OPENROUTER_API_KEY, and optionally AI_MODEL and AI_BASE_URL. Keys are never stored in the database or sent to the UI."""
from __future__ import annotations

import json
import os
from pathlib import Path

import httpx

try:  # backend/.env is optional
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
except ImportError:  # pragma: no cover
    pass

DEFAULT_MODEL = "qwen/qwen3.8-flash"
DEFAULT_BASE = "https://openrouter.ai/api/v1"
ALIASES = {"qwen-3.8-flash": DEFAULT_MODEL, "qwen3.8-flash": DEFAULT_MODEL, "qwen/qwen-3.8-flash": DEFAULT_MODEL}


def api_key() -> str | None:
    return (os.environ.get("OPENROUTER_API_KEY") or "").strip() or None


def model_name() -> str:
    m = (os.environ.get("AI_MODEL") or "").strip() or DEFAULT_MODEL
    return ALIASES.get(m.lower(), m)


class AIError(Exception):
    """A provider failure, reduced to a stable code (provider error text is never shown to the user)."""
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _code_for(status) -> str:
    return {401: "ai_key_rejected", 403: "ai_key_rejected", 402: "ai_no_credits", 404: "ai_model_unavailable",
            429: "ai_rate_limited"}.get(status, "assistant_unavailable")


class OpenRouter:
    def __init__(self, key: str, model: str, base_url: str | None = None, transport: httpx.BaseTransport | None = None):
        self.key, self.model = key, model
        self.base = (base_url or os.environ.get("AI_BASE_URL") or DEFAULT_BASE).rstrip("/")
        self.transport = transport

    def stream(self, messages: list[dict], tools: list[dict]):
        """Yields ("delta", text) while the reply arrives, then ("final", {"text", "tool_calls", "finish_reason"})."""
        payload = {"model": self.model, "messages": messages, "tools": tools, "tool_choice": "auto", "stream": True,
                   "temperature": 0.2, "max_tokens": 8000}
        headers = {"Authorization": f"Bearer {self.key}", "Accept": "text/event-stream"}
        text: list[str] = []
        calls: dict[int, dict] = {}
        finish = None
        with httpx.Client(timeout=httpx.Timeout(180, connect=15), transport=self.transport) as client:
            with client.stream("POST", f"{self.base}/chat/completions", json=payload, headers=headers) as res:
                if res.status_code != 200:
                    res.read()
                    raise AIError(_code_for(res.status_code))
                for line in res.iter_lines():
                    if not line.startswith("data:"):
                        continue                                   # blank lines and ": keep-alive" comments
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except ValueError:
                        continue
                    if chunk.get("error"):
                        raise AIError(_code_for(chunk["error"].get("code")))
                    choice = (chunk.get("choices") or [None])[0]
                    if not choice:
                        continue
                    delta = choice.get("delta") or {}
                    if delta.get("content"):
                        text.append(delta["content"])
                        yield "delta", delta["content"]
                    for tc in delta.get("tool_calls") or []:
                        slot = calls.setdefault(tc.get("index", 0), {"id": "", "name": "", "arguments": ""})
                        slot["id"] = tc.get("id") or slot["id"]
                        fn = tc.get("function") or {}
                        slot["name"] = fn.get("name") or slot["name"]
                        slot["arguments"] += fn.get("arguments") or ""
                    finish = choice.get("finish_reason") or finish
        ordered = [calls[i] for i in sorted(calls)]
        for n, c in enumerate(ordered):
            c["id"] = c["id"] or f"call_{n}"
        yield "final", {"text": "".join(text), "tool_calls": ordered, "finish_reason": finish}
