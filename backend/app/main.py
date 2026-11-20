"""FastAPI app: JSON API under /api, React build (../frontend/dist) served at / with SPA fallback."""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from . import db, state
from .routers import auth as auth_router
from .routers import ai as ai_router
from .routers import kitchen, menu, orders, purchasing, reports, stock, tables

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_pool()
    with db.tx() as conn:
        state.rebuild_queue(conn)
        state.rebuild_trie(conn)
    yield
    db.close_pool()


app = FastAPI(title="Cafe Order & Stock API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

for r in (auth_router.router, menu.router, orders.router, kitchen.router, stock.router, reports.router, ai_router.router,
          tables.router, purchasing.router):
    app.include_router(r, prefix="/api")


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
