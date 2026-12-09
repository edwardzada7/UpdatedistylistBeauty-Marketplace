"""Backgrounds for the landing page and the mobile login / sign-up screens.

Admins upload images or short videos and order them; the sites and the apps fetch the list, and keep their
built-in photos as a fallback when the list is empty or unreachable. Needs migrations/phase76_site_backgrounds.sql.
"""
import base64
import logging
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel

from consultation_routes import _admin_key

logger = logging.getLogger("backgrounds")

BUCKET = "backgrounds"
PLACEMENTS = {"landing", "login", "signup"}
IMAGE_TYPES = {"image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp"}
VIDEO_TYPES = {"video/mp4": "mp4", "video/webm": "webm"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_VIDEO_BYTES = 10 * 1024 * 1024
MAX_PER_PLACEMENT = 12
LAGOS = timezone(timedelta(hours=1))


class BgBody(BaseModel):
    placement: str
    kind: str
    url: str
    poster_url: Optional[str] = None
    label: Optional[str] = None
    place_name: Optional[str] = None
    seconds: int = 6
    active: bool = True


class BgPatch(BaseModel):
    label: Optional[str] = None
    place_name: Optional[str] = None
    seconds: Optional[int] = None
    active: Optional[bool] = None
    poster_url: Optional[str] = None


class ReorderBody(BaseModel):
    placement: str
    ids: List[int]


class UploadBody(BaseModel):
    data: str
    mime: str


def register_background_routes(api_router: APIRouter, supabase: Any) -> None:
    cache: dict = {}

    def drop_cache() -> None:
        cache.clear()

    @api_router.get("/backgrounds")
    def public_backgrounds(response: Response, placement: str = Query(...)):
        if placement not in PLACEMENTS:
            raise HTTPException(status_code=400, detail="Unknown placement")
        hit = cache.get(placement)
        if hit and time.time() - hit[0] < 60:
            items = hit[1]
        else:
            try:
                rows = (
                    supabase.table("site_backgrounds")
                    .select("id, kind, url, poster_url, label, place_name, seconds")
                    .eq("placement", placement).eq("active", True)
                    .order("sort").order("id").execute().data or []
                )
            except Exception as exc:  # noqa: BLE001  (table not created yet: clients use their built-in photos)
                logger.warning("backgrounds unavailable: %s", exc)
                rows = []
            items = rows
            cache[placement] = (time.time(), items)
        response.headers["Cache-Control"] = "public, max-age=60"
        return {"items": items}

    @api_router.get("/admin/backgrounds")
    def admin_list(_: None = Depends(_admin_key)):
        rows = supabase.table("site_backgrounds").select("*").order("placement").order("sort").order("id").execute().data or []
        return {"items": rows}

    @api_router.post("/admin/backgrounds/upload")
    def admin_upload(body: UploadBody, _: None = Depends(_admin_key)):
        mime = (body.mime or "").lower()
        ext = IMAGE_TYPES.get(mime) or VIDEO_TYPES.get(mime)
        if not ext:
            raise HTTPException(status_code=400, detail="Use a JPG, PNG or WebP image, or an MP4 or WebM video")
        try:
            raw = base64.b64decode(body.data.split(",")[-1], validate=True)
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=400, detail="Could not read the file")
        limit = MAX_VIDEO_BYTES if mime in VIDEO_TYPES else MAX_IMAGE_BYTES
        if len(raw) > limit:
            raise HTTPException(status_code=413, detail=f"File is over {limit // (1024 * 1024)} MB")
        path = f"{datetime.now(LAGOS).strftime('%Y%m')}/{uuid.uuid4().hex[:12]}.{ext}"
        try:
            supabase.storage.from_(BUCKET).upload(path=path, file=raw, file_options={"content-type": mime, "upsert": "true"})
        except Exception as exc:  # noqa: BLE001
            logger.error("background upload failed: %s", exc)
            raise HTTPException(status_code=503, detail="Could not store the file (has phase76_site_backgrounds.sql been run?)")
        return {"url": supabase.storage.from_(BUCKET).get_public_url(path).rstrip("?"), "kind": "video" if mime in VIDEO_TYPES else "image"}

    @api_router.post("/admin/backgrounds")
    def admin_create(body: BgBody, _: None = Depends(_admin_key)):
        if body.placement not in PLACEMENTS:
            raise HTTPException(status_code=400, detail="Choose landing, login or signup")
        if body.kind not in ("image", "video"):
            raise HTTPException(status_code=400, detail="Kind must be image or video")
        if not body.url.startswith("https://"):
            raise HTTPException(status_code=400, detail="Upload a file first")
        if body.kind == "video" and not (body.poster_url or "").startswith("https://"):
            raise HTTPException(status_code=400, detail="A video needs a cover picture")
        existing = supabase.table("site_backgrounds").select("id, sort").eq("placement", body.placement).execute().data or []
        if len(existing) >= MAX_PER_PLACEMENT:
            raise HTTPException(status_code=400, detail=f"You can keep up to {MAX_PER_PLACEMENT} backgrounds per place; delete one first")
        nxt = max([r["sort"] for r in existing], default=-1) + 1
        row = {
            "placement": body.placement, "kind": body.kind, "url": body.url, "poster_url": body.poster_url,
            "label": (body.label or "").strip()[:80] or None, "place_name": (body.place_name or "").strip()[:40] or None,
            "seconds": max(3, min(30, int(body.seconds))), "sort": nxt, "active": bool(body.active),
        }
        res = supabase.table("site_backgrounds").insert(row).execute()
        drop_cache()
        return (res.data or [row])[0]

    @api_router.patch("/admin/backgrounds/{bg_id}")
    def admin_update(bg_id: int, body: BgPatch, _: None = Depends(_admin_key)):
        patch = {k: v for k, v in body.dict().items() if v is not None}
        if "seconds" in patch:
            patch["seconds"] = max(3, min(30, int(patch["seconds"])))
        if not patch:
            return {"ok": True}
        supabase.table("site_backgrounds").update(patch).eq("id", bg_id).execute()
        drop_cache()
        return {"ok": True}

    @api_router.post("/admin/backgrounds/reorder")
    def admin_reorder(body: ReorderBody, _: None = Depends(_admin_key)):
        if body.placement not in PLACEMENTS:
            raise HTTPException(status_code=400, detail="Unknown placement")
        for pos, bg_id in enumerate(body.ids):
            supabase.table("site_backgrounds").update({"sort": pos}).eq("id", bg_id).eq("placement", body.placement).execute()
        drop_cache()
        return {"ok": True}

    @api_router.delete("/admin/backgrounds/{bg_id}")
    def admin_delete(bg_id: int, _: None = Depends(_admin_key)):
        rows = supabase.table("site_backgrounds").select("url, poster_url").eq("id", bg_id).execute().data or []
        supabase.table("site_backgrounds").delete().eq("id", bg_id).execute()
        for r in rows:  # best effort: free the storage too
            for u in (r.get("url"), r.get("poster_url")):
                if u and f"/{BUCKET}/" in u:
                    try:
                        supabase.storage.from_(BUCKET).remove([u.split(f"/{BUCKET}/", 1)[1].split("?")[0]])
                    except Exception:  # noqa: BLE001
                        pass
        drop_cache()
        return {"ok": True}
