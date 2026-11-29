"""Admin usability endpoints: photo upload, quick show/hide, table edit/delete, orders date filter."""
from datetime import date, timedelta

from .conftest import add_dish, place

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def test_upload_image_roundtrip_and_validation(manager, anon, kitchen, tmp_path, monkeypatch):
    from app.routers import uploads
    monkeypatch.setattr(uploads, "UPLOAD_DIR", tmp_path)
    r = manager.post("/api/admin/upload-image", content=PNG, headers={"Content-Type": "image/png"})
    assert r.status_code == 201
    url = r.json()["url"]
    got = anon.get(url)
    assert got.status_code == 200 and got.content == PNG
    # not an image (declared type is ignored), too big, wrong role
    assert manager.post("/api/admin/upload-image", content=b"<html>", headers={"Content-Type": "image/png"}).status_code == 422
    assert manager.post("/api/admin/upload-image", content=PNG + b"0" * (5 * 1024 * 1024)).status_code == 413
    assert kitchen.post("/api/admin/upload-image", content=PNG).status_code == 403
    assert anon.get("/api/uploads/bad.png").status_code == 404
    assert anon.get("/api/uploads/missing12345.png").status_code == 404


def test_quick_toggle_dish_visibility(manager, anon):
    mid = add_dish("Soup")
    assert any(i["id"] == mid for i in anon.get("/api/menu").json()["items"])
    assert manager.patch(f"/api/admin/menu/{mid}/active", json={"active": False}).json() == {"id": mid, "active": False}
    assert not any(i["id"] == mid for i in anon.get("/api/menu").json()["items"])
    assert manager.patch(f"/api/admin/menu/{mid}/active", json={"active": True}).status_code == 200
    assert manager.patch("/api/admin/menu/9999/active", json={"active": True}).status_code == 404


def test_table_rename_and_delete(manager, anon):
    assert manager.put("/api/admin/tables/2", json={"label": "Window"}).json()["label"] == "Window"
    assert manager.put("/api/admin/tables/99", json={"label": "x"}).status_code == 404
    assert manager.delete("/api/admin/tables/3").status_code == 200
    assert manager.delete("/api/admin/tables/3").status_code == 404
    mid = add_dish("Tea")
    place(anon, mid, table_no=1)
    r = manager.delete("/api/admin/tables/1")                 # has orders -> cannot delete
    assert r.status_code == 409 and r.json()["code"] == "table_in_use"


def test_admin_orders_date_filter(manager, anon):
    mid = add_dish("Tea")
    place(anon, mid)
    today, tomorrow = date.today(), date.today() + timedelta(days=1)
    # Asia/Tashkent may be a day ahead of the server clock; accept either side but require filtering to work
    all_ = manager.get("/api/admin/orders").json()
    assert len(all_) == 1
    far = (today + timedelta(days=5)).isoformat()
    assert manager.get("/api/admin/orders", params={"date_from": far}).json() == []
    assert manager.get("/api/admin/orders", params={"date_to": (today - timedelta(days=5)).isoformat()}).json() == []
    wide = manager.get("/api/admin/orders", params={"date_from": (today - timedelta(days=1)).isoformat(), "date_to": tomorrow.isoformat()}).json()
    assert len(wide) == 1


def test_delete_used_dish_and_ingredient_is_409_not_500(manager, anon):
    from .conftest import add_batch, add_ingredient
    ing = add_ingredient(); add_batch(ing, 1000)
    mid = add_dish("Stew", recipe=[(ing, 100)])
    place(anon, mid)
    r = manager.delete(f"/api/admin/menu/{mid}")
    assert r.status_code == 409 and r.json()["code"] == "dish_has_orders"
    assert manager.delete(f"/api/admin/ingredients/{ing}").status_code == 409
    assert manager.delete("/api/admin/categories/1").status_code == 409
