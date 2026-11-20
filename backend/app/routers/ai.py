"""Cafe Assistant: manager-only chat with Claude over read-only cafe data tools. Replies stream as SSE."""
from __future__ import annotations

import json
import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import ai_tools, auth, db

try:  # backend/.env is optional
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
except ImportError:  # pragma: no cover
    pass

DEFAULT_MODEL = "claude-sonnet-5-5"
HISTORY_LIMIT = 20
MAX_TOOL_ROUNDS = 8

router = APIRouter(prefix="/ai", dependencies=[Depends(auth.require_manager)])


def model_name() -> str:
    return os.environ.get("AI_MODEL") or DEFAULT_MODEL


def api_key() -> str | None:
    return os.environ.get("ANTHROPIC_API_KEY") or None


def get_client():
    """Anthropic client (tests monkeypatch this)."""
    import anthropic
    return anthropic.Anthropic(api_key=api_key())


def system_prompt() -> str:
    today = datetime.now(ZoneInfo("Asia/Tashkent")).strftime("%A, %Y-%m-%d")
    return (
        "You are Cafe Assistant, a concise operations analyst for a cafe manager. You answer questions about sales, "
        "menu performance, stock, expiry, orders and reordering for this cafe.\n"
        f"Today is {today} (Asia/Tashkent). Resolve relative dates like 'yesterday' or 'last week' from it.\n"
        "Rules:\n"
        "- Never invent numbers. Get every figure from the tools; if the tools cannot answer, say so.\n"
        "- All money is in Uzbek so'm (UZS); write amounts like 1 250 000 so'm.\n"
        "- Be brief. Use markdown tables when comparing several items; add one line of insight or a recommendation.\n"
        "- Sales count served and paid orders only. Stock quantities are in each ingredient's own unit (g, ml, piece).\n"
        "- You are read-only: you cannot change orders or stock; suggest actions for the manager instead."
    )


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def _title_from(text: str) -> str:
    t = " ".join(text.split())
    return t if len(t) <= 60 else t[:57].rstrip() + "..."


def _owned(conn, cid: int, user: dict) -> dict:
    row = conn.execute("SELECT id, title FROM ai_conversations WHERE id = %s AND user_id = %s",
                       (cid, user["user_id"])).fetchone()
    if row is None:
        raise HTTPException(404, "Conversation not found")
    return row


@router.get("/status")
def status():
    return {"enabled": api_key() is not None, "model": model_name()}


@router.get("/conversations")
def list_conversations(q: str | None = Query(default=None), user: dict = Depends(auth.current_user)):
    like = "%" + (q or "").strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    with db.tx() as conn:
        return conn.execute(
            "SELECT c.id, c.title, c.updated_at, COALESCE((SELECT left(content, 120) FROM ai_messages m "
            "WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1), '') AS preview "
            "FROM ai_conversations c WHERE c.user_id = %s AND (%s = '%%%%' OR c.title ILIKE %s OR EXISTS "
            "(SELECT 1 FROM ai_messages m WHERE m.conversation_id = c.id AND m.content ILIKE %s)) "
            "ORDER BY c.updated_at DESC, c.id DESC LIMIT 200",
            (user["user_id"], like, like, like)).fetchall()


@router.post("/conversations")
def create_conversation(user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        return conn.execute("INSERT INTO ai_conversations (user_id) VALUES (%s) RETURNING id, title",
                            (user["user_id"],)).fetchone()


@router.get("/conversations/{cid}")
def get_conversation(cid: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        conv = _owned(conn, cid, user)
        msgs = conn.execute("SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = %s ORDER BY id",
                            (cid,)).fetchall()
    return {**conv, "messages": msgs}


@router.delete("/conversations/{cid}", status_code=204)
def delete_conversation(cid: int, user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        _owned(conn, cid, user)
        conn.execute("DELETE FROM ai_conversations WHERE id = %s", (cid,))


@router.delete("/conversations", status_code=204)
def delete_all(user: dict = Depends(auth.current_user)):
    with db.tx() as conn:
        conn.execute("DELETE FROM ai_conversations WHERE user_id = %s", (user["user_id"],))


class MessageIn(BaseModel):
    content: str = Field(min_length=1, max_length=8000)


def _history(conn, cid: int) -> list[dict]:
    rows = conn.execute("SELECT role, content FROM (SELECT id, role, content FROM ai_messages WHERE conversation_id = %s "
                        "ORDER BY id DESC LIMIT %s) t ORDER BY id", (cid, HISTORY_LIMIT)).fetchall()
    msgs = [{"role": r["role"], "content": r["content"]} for r in rows]
    while msgs and msgs[0]["role"] != "user":   # window must start with a user turn
        msgs.pop(0)
    return msgs


def _run(cid: int, content: str, title_is_new: bool):
    """Generator of SSE strings: agentic loop (stream -> tools -> stream ...)."""
    try:
        with db.tx() as conn:
            messages = _history(conn, cid)
        client = get_client()
        text_parts: list[str] = []
        for _ in range(MAX_TOOL_ROUNDS):
            with client.messages.stream(model=model_name(), max_tokens=16000, system=system_prompt(),
                                        tools=ai_tools.api_tools(), thinking={"type": "adaptive"},
                                        messages=messages) as stream:
                round_text = []
                for chunk in stream.text_stream:
                    round_text.append(chunk)
                    yield _sse("delta", {"text": chunk})
                final = stream.get_final_message()
            text_parts.append("".join(round_text))
            if final.stop_reason == "refusal":
                raise RuntimeError("The assistant declined to answer this request.")
            if final.stop_reason != "tool_use":
                break
            messages.append({"role": "assistant", "content": final.content})
            results = []
            for block in final.content:
                if getattr(block, "type", None) == "tool_use":
                    tool = ai_tools.BY_NAME.get(block.name)
                    yield _sse("tool", {"name": block.name, "label": tool["label"] if tool else block.name})
                    results.append({"type": "tool_result", "tool_use_id": block.id,
                                    "content": ai_tools.run_tool(block.name, block.input)})
            messages.append({"role": "user", "content": results})
        answer = "\n\n".join(p for p in text_parts if p.strip()).strip() or "(no answer)"
        with db.tx() as conn:
            mid = conn.execute("INSERT INTO ai_messages (conversation_id, role, content) VALUES (%s,'assistant',%s) RETURNING id",
                               (cid, answer)).fetchone()["id"]
            conn.execute("UPDATE ai_conversations SET updated_at = now() WHERE id = %s", (cid,))
            title = conn.execute("SELECT title FROM ai_conversations WHERE id = %s", (cid,)).fetchone()["title"]
        yield _sse("done", {"message_id": mid, "title": title})
    except Exception as e:  # noqa: BLE001
        detail = str(e) if isinstance(e, RuntimeError) else "The assistant is unavailable right now. Please try again."
        yield _sse("error", {"detail": detail})


@router.post("/conversations/{cid}/messages")
def send_message(cid: int, body: MessageIn, user: dict = Depends(auth.current_user)):
    if api_key() is None:
        raise HTTPException(503, "AI assistant is not configured (ANTHROPIC_API_KEY is missing)")
    content = body.content.strip()
    if not content:
        raise HTTPException(422, "Message is empty")
    with db.tx() as conn:
        conv = _owned(conn, cid, user)
        first = conn.execute("SELECT 1 FROM ai_messages WHERE conversation_id = %s LIMIT 1", (cid,)).fetchone() is None
        conn.execute("INSERT INTO ai_messages (conversation_id, role, content) VALUES (%s,'user',%s)", (cid, content))
        if first:
            conn.execute("UPDATE ai_conversations SET title = %s, updated_at = now() WHERE id = %s", (_title_from(content), cid))
    return StreamingResponse(_run(cid, content, first), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
