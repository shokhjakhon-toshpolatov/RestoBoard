"""Dish photo upload: raw image bytes in the request body (no multipart dependency), served back at /api/uploads/<name>."""
import re
import secrets
import time
from pathlib import Path

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse

from ..errors import ApiError
from .. import auth, ratelimit

router = APIRouter()
UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"
MAX_BYTES = 5 * 1024 * 1024
_NAME = re.compile(r"^[A-Za-z0-9_-]{8,40}\.(jpg|png|webp|gif)$")


def _kind(b: bytes) -> str | None:
    """Detect the image type from magic bytes; the client-declared Content-Type is not trusted."""
    if b.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    if b[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


@router.post("/admin/upload-image", status_code=201,
             dependencies=[Depends(auth.require_manager), Depends(ratelimit.limit("upload", 30, 600))])
async def upload_image(request: Request):
    size = request.headers.get("content-length")
    if size and size.isdigit() and int(size) > MAX_BYTES:
        raise ApiError(413, "image_too_large", "Image is larger than 5 MB")
    buf = bytearray()
    async for chunk in request.stream():
        buf += chunk
        if len(buf) > MAX_BYTES:
            raise ApiError(413, "image_too_large", "Image is larger than 5 MB")
    data = bytes(buf)
    kind = _kind(data)
    if kind is None:
        raise ApiError(422, "image_invalid", "Upload a JPG, PNG, WebP or GIF image")
    UPLOAD_DIR.mkdir(exist_ok=True)
    name = f"{secrets.token_urlsafe(12)}.{kind}"
    (UPLOAD_DIR / name).write_bytes(data)
    return {"url": f"/api/uploads/{name}"}


@router.get("/uploads/{name}")
def get_upload(name: str):
    path = UPLOAD_DIR / name
    if not _NAME.match(name) or not path.is_file():
        raise ApiError(404, "not_found", "Not found")
    return FileResponse(path, headers={"Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff",
                                       "Content-Security-Policy": "default-src 'none'; sandbox"})


def remove_orphans(conn, min_age_s: int = 24 * 3600) -> int:
    """Delete uploaded photos that no dish uses any more (older than a day, so a photo picked in an unsaved form survives)."""
    if not UPLOAD_DIR.is_dir():
        return 0
    used = {r["image_url"].rsplit("/", 1)[-1] for r in conn.execute(
        "SELECT image_url FROM menu_items WHERE image_url LIKE '/api/uploads/%'").fetchall()}
    now, n = time.time(), 0
    for f in UPLOAD_DIR.iterdir():
        if f.is_file() and _NAME.match(f.name) and f.name not in used and now - f.stat().st_mtime > min_age_s:
            f.unlink(missing_ok=True)
            n += 1
    return n
