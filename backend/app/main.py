"""FastAPI app: JSON API under /api, React build (../frontend/dist) served at / with SPA fallback."""
from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import config, db, state  # config first: loads backend/.env and checks JWT_SECRET
from .errors import default_code
from .i18n import LangMiddleware
from .security_headers import SecurityHeaders
from .csrf import OriginCheck
from .routers import auth as auth_router
from .routers import ai as ai_router
from .routers import waiter
from .routers import chat, courier, finance, interactions, kitchen, menu, orders, promos, purchasing, reports, staff, stock, tables, uploads

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_pool()
    with db.tx() as conn:
        state.rebuild_queue(conn)
        state.rebuild_trie(conn)
        uploads.remove_orphans(conn)
        conn.execute("DELETE FROM revoked_tokens WHERE expires_at < now()")
    if config.DEMO_PAYMENTS:
        logging.getLogger("uvicorn.error").warning("DEMO_PAYMENTS is on: 'pay online' marks orders paid without charging anyone")
    yield
    db.close_pool()


# the API map (/docs, /openapi.json) is for developers only
app = FastAPI(title="Cafe Order & Stock API", lifespan=lifespan,
              docs_url=None if config.PRODUCTION else "/docs", redoc_url=None if config.PRODUCTION else "/redoc",
              openapi_url=None if config.PRODUCTION else "/openapi.json")
app.add_middleware(LangMiddleware)
_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()] or \
    ([] if config.PRODUCTION else ["http://localhost:5173", "http://127.0.0.1:5173"])
app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_credentials=True,
                   allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Content-Type", "Accept-Language", "X-Order-Token"])
app.add_middleware(OriginCheck, allowed=_origins)        # CSRF: state-changing /api calls only from this site or CORS_ORIGINS
app.add_middleware(SecurityHeaders)

for r in (auth_router.router, menu.router, orders.router, kitchen.router, stock.router, reports.router, ai_router.router,
          tables.router, purchasing.router, uploads.router, promos.router, finance.router, chat.router, interactions.router, courier.router, waiter.router, staff.router):
    app.include_router(r, prefix="/api")


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, exc: StarletteHTTPException):
    """Every error body: {detail (English), code (stable), params?}."""
    body = {"detail": exc.detail, "code": getattr(exc, "code", None) or default_code(exc.status_code)}
    if getattr(exc, "params", None):
        body["params"] = jsonable_encoder(exc.params)
    return JSONResponse(body, status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    return JSONResponse({"detail": jsonable_encoder(exc.errors()), "code": "validation_error"}, status_code=422)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"], include_in_schema=False)
def api_404(path: str):
    raise HTTPException(404, "Not found")


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str):
    """Serve real files from frontend/dist; anything else -> index.html (client-side routing)."""
    if not FRONTEND_DIST.is_dir():
        raise HTTPException(404, "Frontend not built yet: run `npm run build` in frontend/")
    candidate = (FRONTEND_DIST / path).resolve()
    if path and candidate.is_file() and FRONTEND_DIST.resolve() in candidate.parents:
        return FileResponse(candidate)
    if path.startswith("assets/"):
        raise HTTPException(404, "Not found")
    index = FRONTEND_DIST / "index.html"
    if index.is_file():
        return FileResponse(index)
    raise HTTPException(404, "Frontend not built yet: run `npm run build` in frontend/")
