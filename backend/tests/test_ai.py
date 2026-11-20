"""AI assistant: tools against cafe_test, endpoints with the Anthropic client mocked (no network)."""
import json
from types import SimpleNamespace as NS

import pytest

from app import ai_tools, db
from app.routers import ai as ai_router
from .conftest import add_batch, add_dish, add_ingredient, make_client, place


# ---- tools ----------------------------------------------------------------------------------------
def test_tools_stock_portions_and_reorder():
    ing = add_ingredient("Chicken", "g", low=1000)
    add_batch(ing, 800, days=2)
    add_dish("Chicken Burger", recipe=[(ing, 200)])
    assert [r["name"] for r in ai_tools.get_low_stock()] == ["Chicken"]
    assert ai_tools.get_expiring_batches(3)[0]["ingredient"] == "Chicken"
    assert ai_tools.get_available_portions("burg")[0]["portions"] == 4
    assert ai_tools.get_available_portions("zzz") == []
    sug = ai_tools.suggest_reorder()
    assert sug and sug[0]["name"] == "Chicken" and sug[0]["suggested_qty"] > 0


def test_tools_orders_and_usage():
    ing = add_ingredient("Beef", "g")
    add_batch(ing, 5000)
    dish = add_dish("Steak", 100000, recipe=[(ing, 300)])
    o = place(make_client(), dish, 2)
    assert ai_tools.get_active_orders()[0]["order_id"] == o["order_id"]
    assert ai_tools.get_top_dishes() == []
    kitchen, manager = make_client("kitchen"), make_client("manager")
    kitchen.post(f"/api/kitchen/orders/{o['order_id']}/accept")
    kitchen.post(f"/api/kitchen/orders/{o['order_id']}/start")
    kitchen.post(f"/api/kitchen/orders/{o['order_id']}/ready")
    manager.post(f"/api/admin/orders/{o['order_id']}/pay", json={"method": "cash"})
    kitchen.post(f"/api/kitchen/orders/{o['order_id']}/served")
    use = ai_tools.get_ingredient_usage("beef", 7)
    assert float(use[0]["used"]) == 600
    top = ai_tools.get_top_dishes(30, 5)
    assert top[0]["name"] == "Steak" and top[0]["qty_sold"] == 2
    assert ai_tools.get_orders_by_channel(30)[0]["channel"] == "dine_in"
    s = ai_tools.get_sales_summary()
    assert s["orders"] == 1 and s["revenue_uzs"] == 200000


def test_run_tool_safe_on_bad_input():
    assert "error" in json.loads(ai_tools.run_tool("nope", {}))
    assert "error" in json.loads(ai_tools.run_tool("get_low_stock", {"bogus": 1}))
    assert json.loads(ai_tools.run_tool("get_available_portions", {"query": "%"})) == []


# ---- endpoints (mock client) ----------------------------------------------------------------------
class FakeStream:
    def __init__(self, texts, content, stop):
        self.text_stream = iter(texts)
        self._final = NS(content=content, stop_reason=stop)

    def __enter__(self): return self
    def __exit__(self, *a): return False
    def get_final_message(self): return self._final


class FakeClient:
    def __init__(self, scripts):
        self.scripts, self.calls = list(scripts), []
        self.messages = self

    def stream(self, **kw):
        self.calls.append(kw)
        return self.scripts.pop(0)


@pytest.fixture
def ai_on(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")

    def install(*scripts):
        fc = FakeClient(scripts)
        monkeypatch.setattr(ai_router, "get_client", lambda: fc)
        return fc
    return install


def events(resp):
    out = []
    for block in resp.text.strip().split("\n\n"):
        ev, data = block.split("\n")
        out.append((ev[7:], json.loads(data[6:])))
    return out


def test_status_and_503_without_key(manager, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    assert manager.get("/api/ai/status").json()["enabled"] is False
    cid = manager.post("/api/ai/conversations").json()["id"]
    r = manager.post(f"/api/ai/conversations/{cid}/messages", json={"content": "hi"})
    assert r.status_code == 503 and "detail" in r.json()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    assert manager.get("/api/ai/status").json()["enabled"] is True


def test_manager_only(anon, kitchen):
    assert anon.get("/api/ai/status").status_code == 401
    assert kitchen.get("/api/ai/status").status_code == 403


def test_chat_with_tool_loop_persists(manager, ai_on):
    tool_block = NS(type="tool_use", id="tu1", name="get_low_stock", input={})
    fc = ai_on(FakeStream([], [tool_block], "tool_use"),
               FakeStream(["Nothing ", "is low."], [NS(type="text", text="Nothing is low.")], "end_turn"))
    cid = manager.post("/api/ai/conversations").json()["id"]
    r = manager.post(f"/api/ai/conversations/{cid}/messages", json={"content": "What is low on stock today?"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    ev = events(r)
    assert [e for e, _ in ev] == ["tool", "delta", "delta", "done"]
    assert ev[0][1] == {"name": "get_low_stock", "label": "Checking stock levels"}
    assert ev[-1][1]["title"] == "What is low on stock today?"
    # second model call carried the tool_result
    last = fc.calls[1]["messages"][-1]
    assert last["role"] == "user" and last["content"][0]["tool_use_id"] == "tu1"
    assert "Today is" in fc.calls[0]["system"]
    conv = manager.get(f"/api/ai/conversations/{cid}").json()
    assert [m["role"] for m in conv["messages"]] == ["user", "assistant"]
    assert conv["messages"][1]["content"] == "Nothing is low."
    lst = manager.get("/api/ai/conversations", params={"q": "stock"}).json()
    assert lst[0]["id"] == cid and lst[0]["preview"] == "Nothing is low."
    assert manager.get("/api/ai/conversations", params={"q": "zzzz"}).json() == []


def test_history_capped_and_errors_stream(manager, ai_on, monkeypatch):
    cid = manager.post("/api/ai/conversations").json()["id"]
    with db.tx() as c:
        for i in range(30):
            c.execute("INSERT INTO ai_messages (conversation_id, role, content) VALUES (%s,%s,%s)",
                      (cid, "user" if i % 2 == 0 else "assistant", f"m{i}"))
    fc = ai_on(FakeStream(["ok"], [], "end_turn"))
    manager.post(f"/api/ai/conversations/{cid}/messages", json={"content": "latest"})
    sent = fc.calls[0]["messages"]
    assert len(sent) <= 21 and sent[0]["role"] == "user" and sent[-1]["content"] == "latest"

    class Boom:
        def stream(self, **kw): raise ValueError("secret internals")
        messages = None
    boom = Boom(); boom.messages = boom
    monkeypatch.setattr(ai_router, "get_client", lambda: boom)
    ev = events(manager.post(f"/api/ai/conversations/{cid}/messages", json={"content": "x"}))
    assert ev[-1][0] == "error" and "secret" not in ev[-1][1]["detail"]


def test_conversation_isolation_and_delete(manager, ai_on):
    cid = manager.post("/api/ai/conversations").json()["id"]
    with db.tx() as c:
        uid = c.execute("INSERT INTO users (name,email,password_hash,role) VALUES ('M2','m2@cafe.local','x','manager') RETURNING user_id").fetchone()["user_id"]
        other = c.execute("INSERT INTO ai_conversations (user_id) VALUES (%s) RETURNING id", (uid,)).fetchone()["id"]
    assert manager.get(f"/api/ai/conversations/{other}").status_code == 404
    assert manager.delete(f"/api/ai/conversations/{other}").status_code == 404
    assert manager.delete(f"/api/ai/conversations/{cid}").status_code == 204
    manager.post("/api/ai/conversations")
    assert manager.delete("/api/ai/conversations").status_code == 204
    assert manager.get("/api/ai/conversations").json() == []
    with db.tx() as c:
        assert c.execute("SELECT count(*) AS n FROM ai_conversations").fetchone()["n"] == 1


# ---- API key managed from the app --------------------------------------------------------------
GOOD = "sk-ant-api03-abcdefghijklmnop-wxyz"


def test_key_lifecycle(manager, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    seen = []
    monkeypatch.setattr(ai_router, "verify_key", lambda k: seen.append(k))
    st = manager.get("/api/ai/status").json()
    assert st["enabled"] is False and st["source"] is None and st["key_hint"] is None
    r = manager.put("/api/ai/key", json={"api_key": f"  {GOOD} "})
    assert r.status_code == 200 and seen == [GOOD]
    body = r.json()
    assert body["enabled"] is True and body["source"] == "app" and body["key_hint"] == "sk-ant-…wxyz"
    assert GOOD not in r.text and GOOD not in manager.get("/api/ai/status").text
    assert ai_router.api_key() == GOOD
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-envkey-0000000000")   # env wins
    assert manager.get("/api/ai/status").json()["source"] == "env"
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    d = manager.delete("/api/ai/key")
    assert d.status_code == 200 and d.json()["enabled"] is False and d.json()["source"] is None


def test_key_rejected(manager, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    r = manager.put("/api/ai/key", json={"api_key": "nope"})
    assert r.status_code == 400 and "sk-ant-" in r.json()["detail"]

    class Unauthorized(Exception):
        status_code = 401

    def bad(_k):
        raise Unauthorized("invalid x-api-key")
    monkeypatch.setattr(ai_router, "verify_key", bad)
    r = manager.put("/api/ai/key", json={"api_key": GOOD})
    assert r.status_code == 400 and "rejected" in r.json()["detail"]
    monkeypatch.setattr(ai_router, "verify_key", lambda k: (_ for _ in ()).throw(ConnectionError("down")))
    assert manager.put("/api/ai/key", json={"api_key": GOOD}).status_code == 400
    assert manager.get("/api/ai/status").json()["enabled"] is False


def test_key_manager_only(anon, kitchen):
    assert anon.put("/api/ai/key", json={"api_key": GOOD}).status_code == 401
    assert kitchen.put("/api/ai/key", json={"api_key": GOOD}).status_code == 403
    assert kitchen.delete("/api/ai/key").status_code == 403
