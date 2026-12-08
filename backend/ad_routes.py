"""Advertising: admin manages ads; public pages fetch live ads and report views / clicks.

Placements: landing (clickable), login and sign-up (label only, never clickable).
Counts only: no personal data is stored. Repeat views/clicks from one visitor are ignored for a while.
Needs migrations/phase71_ads.sql.
"""
import base64
import csv
import hashlib
import io
import logging
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from pydantic import BaseModel

from consultation_routes import _admin_key

logger = logging.getLogger("ads")

BUCKET = "ads"
PLACEMENTS = {"landing", "login", "signup"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_LIVE = 3
VIEW_QUIET_S = 30 * 60
CLICK_QUIET_S = 5 * 60
FALLBACK_URL = "https://istylist.online"
LAGOS = timezone(timedelta(hours=1))


class AdBody(BaseModel):
    title: str
    advertiser: str
    image_url: str
    link_url: Optional[str] = None
    placements: List[str] = ["landing"]
    starts_on: Optional[str] = None
    ends_on: Optional[str] = None
    priority: int = 0
    active: bool = True


class UploadBody(BaseModel):
    data: str
    mime: str


class ViewBody(BaseModel):
    placement: Optional[str] = None


def _today() -> str:
    return datetime.now(LAGOS).date().isoformat()


def _clean(body: AdBody) -> dict:
    title, adv = body.title.strip(), body.advertiser.strip()
    if not title or not adv:
        raise HTTPException(status_code=400, detail="Title and advertiser are required")
    if not body.image_url.strip().startswith("https://"):
        raise HTTPException(status_code=400, detail="Upload an image first")
    link = (body.link_url or "").strip() or None
    if link and (not link.startswith("https://") or len(link) > 500):
        raise HTTPException(status_code=400, detail="The link must start with https://")
    places = [p for p in body.placements if p in PLACEMENTS]
    if not places:
        raise HTTPException(status_code=400, detail="Choose at least one place to show the ad")
    for label, v in (("Start", body.starts_on), ("End", body.ends_on)):
        if v:
            try:
                date.fromisoformat(v)
            except ValueError:
                raise HTTPException(status_code=400, detail=f"{label} date must look like 2027-01-31")
    if body.starts_on and body.ends_on and body.ends_on < body.starts_on:
        raise HTTPException(status_code=400, detail="The end date is before the start date")
    return {
        "title": title[:120], "advertiser": adv[:120], "image_url": body.image_url.strip(),
        "link_url": link, "placements": places, "starts_on": body.starts_on or None,
        "ends_on": body.ends_on or None, "priority": int(body.priority), "active": bool(body.active),
    }


def register_ad_routes(api_router: APIRouter, supabase: Any) -> None:
    seen: dict = {}

    def visitor(request: Request, ad_id: int, kind: str) -> str:
        fwd = request.headers.get("x-forwarded-for", "")
        ip = fwd.split(",")[0].strip() or (request.client.host if request.client else "")
        raw = f"{ip}|{request.headers.get('user-agent', '')}|{ad_id}|{kind}"
        return hashlib.sha256(raw.encode()).hexdigest()

    def should_count(key: str, quiet: int) -> bool:
        now = time.time()
        if len(seen) > 20000:
            for k in [k for k, t in seen.items() if now - t > 3600]:
                seen.pop(k, None)
        last = seen.get(key)
        if last and now - last < quiet:
            return False
        seen[key] = now
        return True

    def record(ad_id: int, kind: str, placement: Optional[str]) -> None:
        try:
            supabase.table("ad_events").insert({"ad_id": ad_id, "kind": kind, "placement": placement if placement in PLACEMENTS else None}).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("ad event not saved: %s", exc)

    def live_ads(placement: Optional[str] = None) -> list:
        today = _today()
        rows = supabase.table("ad_campaigns").select("*").eq("active", True).execute().data or []
        out = []
        for r in rows:
            if r.get("starts_on") and today < r["starts_on"]:
                continue
            if r.get("ends_on") and today > r["ends_on"]:
                continue
            if placement and placement not in (r.get("placements") or []):
                continue
            out.append(r)
        out.sort(key=lambda r: (-(r.get("priority") or 0), r["id"]))
        return out

    # ---------- public ----------
    @api_router.get("/ads/active")
    def active_ads(placement: str = Query("landing")):
        if placement not in PLACEMENTS:
            return JSONResponse({"ads": []})
        try:
            rows = live_ads(placement)[:MAX_LIVE]
        except Exception as exc:  # noqa: BLE001  (table missing etc: pages fall back to city photos)
            logger.warning("ads unavailable: %s", exc)
            rows = []
        ads = [{
            "id": r["id"], "advertiser": r["advertiser"], "title": r["title"], "image_url": r["image_url"],
            "clickable": bool(placement == "landing" and r.get("link_url")),
        } for r in rows]
        return JSONResponse({"ads": ads}, headers={"Cache-Control": "public, max-age=60"})

    @api_router.post("/ads/{ad_id}/view")
    def ad_view(ad_id: int, body: ViewBody, request: Request):
        if should_count(visitor(request, ad_id, "view"), VIEW_QUIET_S):
            record(ad_id, "view", body.placement)
        return {"ok": True}

    @api_router.get("/ads/{ad_id}/click")
    def ad_click(ad_id: int, request: Request, placement: Optional[str] = None):
        try:
            rows = supabase.table("ad_campaigns").select("link_url, active").eq("id", ad_id).limit(1).execute().data or []
        except Exception:  # noqa: BLE001
            rows = []
        link = rows[0].get("link_url") if rows and rows[0].get("active") else None
        if not link or not link.startswith("https://"):
            return RedirectResponse(FALLBACK_URL, status_code=302)
        if should_count(visitor(request, ad_id, "click"), CLICK_QUIET_S):
            record(ad_id, "click", placement)
        return RedirectResponse(link, status_code=302)

    # ---------- admin ----------
    def totals() -> dict:
        out: dict = {}
        for r in supabase.table("ad_totals").select("*").execute().data or []:
            out.setdefault(r["ad_id"], {"view": 0, "click": 0})[r["kind"]] = r["n"]
        return out

    def with_stats(rows: list) -> list:
        t = totals()
        today = _today()
        res = []
        for r in rows:
            s = t.get(r["id"], {})
            views, clicks = s.get("view", 0), s.get("click", 0)
            if not r.get("active"):
                state = "paused"
            elif r.get("starts_on") and today < r["starts_on"]:
                state = "scheduled"
            elif r.get("ends_on") and today > r["ends_on"]:
                state = "ended"
            else:
                state = "live"
            res.append({**r, "views": views, "clicks": clicks, "ctr": round(100 * clicks / views, 1) if views else 0, "state": state})
        return res

    @api_router.get("/admin/ads")
    def admin_list(_: None = Depends(_admin_key)):
        try:
            rows = supabase.table("ad_campaigns").select("*").order("id", desc=True).execute().data or []
            return {"ads": with_stats(rows)}
        except Exception as exc:  # noqa: BLE001
            logger.warning("admin ads: %s", exc)
            raise HTTPException(status_code=500, detail="Run phase71_ads.sql first")

    @api_router.post("/admin/ads")
    def admin_create(body: AdBody, _: None = Depends(_admin_key)):
        res = supabase.table("ad_campaigns").insert(_clean(body)).execute()
        return {"ad": (res.data or [None])[0]}

    @api_router.put("/admin/ads/{ad_id}")
    def admin_update(ad_id: int, body: AdBody, _: None = Depends(_admin_key)):
        data = _clean(body)
        data["updated_at"] = datetime.now(timezone.utc).isoformat()
        res = supabase.table("ad_campaigns").update(data).eq("id", ad_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Ad not found")
        return {"ad": res.data[0]}

    @api_router.delete("/admin/ads/{ad_id}")
    def admin_delete(ad_id: int, _: None = Depends(_admin_key)):
        supabase.table("ad_campaigns").delete().eq("id", ad_id).execute()
        return {"ok": True}

    @api_router.post("/admin/ads/upload")
    def admin_upload(body: UploadBody, _: None = Depends(_admin_key)):
        mime = (body.mime or "").lower()
        ext = {"image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp"}.get(mime)
        if not ext:
            raise HTTPException(status_code=400, detail="Use a JPG, PNG or WebP image")
        try:
            raw = base64.b64decode(body.data.split(",")[-1], validate=True)
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=400, detail="Could not read the image")
        if len(raw) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="Image is over 5 MB")
        path = f"{datetime.now(LAGOS).strftime('%Y%m')}/{uuid.uuid4().hex[:12]}.{ext}"
        try:
            supabase.storage.from_(BUCKET).upload(path=path, file=raw, file_options={"content-type": mime, "upsert": "true"})
        except Exception as exc:  # noqa: BLE001
            logger.error("ad upload failed: %s", exc)
            raise HTTPException(status_code=503, detail="Could not store the image (has phase71_ads.sql been run?)")
        url = supabase.storage.from_(BUCKET).get_public_url(path)
        return {"url": url.rstrip("?")}

    @api_router.get("/admin/ads/report.csv")
    def admin_report(_: None = Depends(_admin_key)):
        rows = with_stats(supabase.table("ad_campaigns").select("*").order("id").execute().data or [])
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["id", "advertiser", "title", "state", "starts_on", "ends_on", "placements", "views", "clicks", "click_rate_%"])
        for r in rows:
            w.writerow([r["id"], r["advertiser"], r["title"], r["state"], r.get("starts_on") or "", r.get("ends_on") or "", " ".join(r.get("placements") or []), r["views"], r["clicks"], r["ctr"]])
        return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=istylist-ads-report.csv"})
