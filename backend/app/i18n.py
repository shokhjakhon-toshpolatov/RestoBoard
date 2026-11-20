"""Language resolution and translated data. English lives in the base tables; uz / ru overrides live in
`translations(entity, entity_id, lang, field, value)`. Anything missing falls back to English."""
from __future__ import annotations

from contextvars import ContextVar
from urllib.parse import parse_qs

from fastapi import Query, Request

from .errors import ApiError

LANGS = ("en", "uz", "ru")
TRANSLATED_LANGS = ("uz", "ru")
FIELDS = {"menu_item": ("name", "description"), "category": ("name",), "ingredient": ("name",)}


def parse_accept_language(header: str | None) -> str | None:
    """First supported primary subtag of an Accept-Language header, honouring q-values."""
    if not header:
        return None
    ranked = []
    for n, part in enumerate(header.split(",")):
        bits = part.strip().split(";")
        tag = bits[0].strip().lower()
        q = 1.0
        for b in bits[1:]:
            b = b.strip()
            if b.startswith("q="):
                try:
                    q = float(b[2:])
                except ValueError:
                    q = 0.0
        if tag and tag != "*":
            ranked.append((-q, n, tag.split("-")[0]))
    for _, _, primary in sorted(ranked):
        if primary in LANGS:
            return primary
    return None


current_lang: ContextVar[str] = ContextVar("current_lang", default="en")


class LangMiddleware:
    """Pure ASGI middleware: sets `current_lang` for the request (?lang= wins, then Accept-Language, else English),
    so every read model can localize names without threading a parameter through each call."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            lang = None
            q = parse_qs(scope.get("query_string", b"").decode("latin-1")).get("lang")
            if q and q[0].lower() in LANGS:
                lang = q[0].lower()
            if lang is None:
                hdr = dict(scope.get("headers", [])).get(b"accept-language")
                lang = parse_accept_language(hdr.decode("latin-1") if hdr else None)
            token = current_lang.set(lang or "en")
            try:
                await self.app(scope, receive, send)
            finally:
                current_lang.reset(token)
        else:
            await self.app(scope, receive, send)


def get_lang(request: Request, lang: str | None = Query(default=None)) -> str:
    """Dependency: ?lang= wins, then Accept-Language, then English."""
    if lang and lang.lower() in LANGS:
        return lang.lower()
    return parse_accept_language(request.headers.get("accept-language")) or "en"


def translation_map(conn, entity: str, lang: str, field: str = "name", ids: list[int] | None = None) -> dict[int, str]:
    if lang not in TRANSLATED_LANGS:
        return {}
    sql, params = "SELECT entity_id, value FROM translations WHERE entity = %s AND lang = %s AND field = %s", [entity, lang, field]
    if ids is not None:
        sql += " AND entity_id = ANY(%s)"
        params.append(ids)
    return {r["entity_id"]: r["value"] for r in conn.execute(sql, params).fetchall()}


def localize(conn, rows: list[dict], entity: str, lang: str | None = None, id_key: str = "id", fields: tuple[str, ...] | None = None,
             out_key: dict[str, str] | None = None) -> list[dict]:
    """Replace `name` (and `description`) in-place with the requested language where a translation exists."""
    lang = lang or current_lang.get()
    if lang not in TRANSLATED_LANGS or not rows:
        return rows
    ids = sorted({r[id_key] for r in rows if r.get(id_key) is not None})
    for f in fields or ("name",):
        tm = translation_map(conn, entity, lang, f, ids)
        key = (out_key or {}).get(f, f)
        for r in rows:
            v = tm.get(r.get(id_key))
            if v and key in r:
                r[key] = v
    return rows


def translations_for(conn, entity: str, ids: list[int]) -> dict[int, dict[str, dict[str, str]]]:
    """{id: {lang: {field: value}}} for the admin editors."""
    out: dict[int, dict[str, dict[str, str]]] = {}
    if not ids:
        return out
    for r in conn.execute("SELECT entity_id, lang, field, value FROM translations WHERE entity = %s AND entity_id = ANY(%s)",
                          (entity, ids)).fetchall():
        out.setdefault(r["entity_id"], {}).setdefault(r["lang"], {})[r["field"]] = r["value"]
    return out


def save_translations(conn, entity: str, entity_id: int, data: dict[str, dict[str, str]] | None) -> None:
    """Upsert non-empty values, delete empty ones. `data` = {lang: {field: value}}; None = leave untouched."""
    if data is None:
        return
    allowed = FIELDS[entity]
    for lang, fields in data.items():
        if lang not in TRANSLATED_LANGS:
            raise ApiError(422, "unsupported_language", f"Unsupported language: {lang}", lang=lang)
        for field, value in (fields or {}).items():
            if field not in allowed:
                raise ApiError(422, "unsupported_field", f"Unsupported translation field: {field}", field=field)
            value = (value or "").strip()
            if value:
                conn.execute("INSERT INTO translations (entity, entity_id, lang, field, value) VALUES (%s,%s,%s,%s,%s) "
                             "ON CONFLICT (entity, entity_id, lang, field) DO UPDATE SET value = EXCLUDED.value",
                             (entity, entity_id, lang, field, value))
            else:
                conn.execute("DELETE FROM translations WHERE entity=%s AND entity_id=%s AND lang=%s AND field=%s",
                             (entity, entity_id, lang, field))


def attach_admin_translations(conn, rows: list[dict], entity: str, id_key: str = "id") -> None:
    """Admin rows: add `translations` and base-English `*_en` fields (call BEFORE localize())."""
    tr = translations_for(conn, entity, [r[id_key] for r in rows])
    for r in rows:
        r["translations"] = tr.get(r[id_key], {})
        for f in FIELDS[entity]:
            if f in r:
                r[f + "_en"] = r[f]
