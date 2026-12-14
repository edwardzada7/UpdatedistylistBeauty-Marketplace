"""User and provider feedback (needs migrations/phase84_feedback.sql).

Customers and providers send general feedback from Settings, and rate a finished booking or delivered shop order once.
Admins read, filter and mark feedback in the admin dashboard.
"""
from __future__ import annotations

import logging
import os
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from consultation_routes import _admin_key, _current_auth_id

logger = logging.getLogger(__name__)

KINDS = {"general", "booking", "order", "survey"}
CATEGORIES = {"bug", "idea", "payment", "other"}
STATUSES = {"new", "seen", "done"}


class FeedbackInput(BaseModel):
    kind: str = "general"
    category: Optional[str] = None
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    message: Optional[str] = Field(default=None, max_length=2000)
    ref_type: Optional[str] = None
    ref_id: Optional[str] = None
    role: Optional[str] = None
    attachment_urls: Optional[List[str]] = None


class FeedbackUpdate(BaseModel):
    status: Optional[str] = None
    admin_note: Optional[str] = Field(default=None, max_length=1000)


def register_feedback_routes(api_router: APIRouter, supabase: Any) -> None:
    def guard(fn):
        try:
            return fn()
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            msg = str(exc)
            if "app_feedback" in msg and ("does not exist" in msg or "schema cache" in msg or "PGRST205" in msg):
                raise HTTPException(status_code=503, detail="Feedback is not set up yet. Run migrations/phase84_feedback.sql.")
            logger.error("feedback error: %s", exc)
            raise HTTPException(status_code=500, detail="Could not save feedback. Please try again.")

    @api_router.post("/feedback", status_code=201)
    def send_feedback(payload: FeedbackInput, authorization: Optional[str] = Header(default=None)):
        auth_id = _current_auth_id(authorization)
        kind = payload.kind if payload.kind in KINDS else "general"
        category = payload.category if payload.category in CATEGORIES else None
        message = (payload.message or "").strip() or None
        if payload.rating is None and not message:
            raise HTTPException(status_code=400, detail="Please add a rating or a message.")
        if payload.ref_type and not payload.ref_id:
            raise HTTPException(status_code=400, detail="Missing reference.")
        role = payload.role if payload.role in ("customer", "provider") else None

        def run():
            row = {"auth_id": auth_id, "role": role, "kind": kind, "category": category, "rating": payload.rating,
                   "message": message, "ref_type": payload.ref_type, "ref_id": str(payload.ref_id) if payload.ref_id else None}
            base = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
            shots = [str(u).strip() for u in (payload.attachment_urls or [])[:4]
                     if base and str(u).strip().startswith(base + "/storage/v1/object/public/media/") and len(str(u)) < 600]
            if shots:
                row["attachment_urls"] = shots
            if payload.ref_type:
                had = supabase.table("app_feedback").select("id").eq("auth_id", auth_id).eq("ref_type", payload.ref_type).eq("ref_id", str(payload.ref_id)).limit(1).execute().data
                if had:
                    return {"ok": True, "already": True}
            try:
                supabase.table("app_feedback").insert(row).execute()
            except Exception as col_err:
                if "attachment_urls" in row and "attachment_urls" in str(col_err):
                    row.pop("attachment_urls")  # phase85 not run yet: keep the feedback, drop the screenshots
                    supabase.table("app_feedback").insert(row).execute()
                else:
                    raise
            try:
                from admin_alerts_routes import add_admin_alert
                add_admin_alert(supabase, "feedback", "New feedback", "A user left feedback" + (f" ({row.get('rating')} stars)." if row.get("rating") else "."), "/admin/feedback", push=False)
            except Exception:  # noqa: BLE001
                pass
            return {"ok": True}
        return guard(run)

    @api_router.get("/feedback/given")
    def already_given(ref_type: str = Query(...), ref_id: str = Query(...), authorization: Optional[str] = Header(default=None)):
        auth_id = _current_auth_id(authorization)

        def run():
            rows = supabase.table("app_feedback").select("id").eq("auth_id", auth_id).eq("ref_type", ref_type).eq("ref_id", str(ref_id)).limit(1).execute().data or []
            return {"given": bool(rows)}
        try:
            return run()
        except Exception:  # noqa: BLE001 - table missing: treat as "not given" so the prompt stays quiet-safe
            return {"given": True}

    # ------------------------------------------------------------------ admin
    @api_router.get("/admin/feedback", dependencies=[Depends(_admin_key)])
    def admin_list(status: Optional[str] = None, category: Optional[str] = None, role: Optional[str] = None,
                   max_rating: Optional[int] = Query(default=None, ge=1, le=5), limit: int = Query(default=200, le=500)):
        def run():
            q = supabase.table("app_feedback").select("*").order("created_at", desc=True).limit(limit)
            if status in STATUSES:
                q = q.eq("status", status)
            if category in CATEGORIES:
                q = q.eq("category", category)
            if role in ("customer", "provider"):
                q = q.eq("role", role)
            if max_rating:
                q = q.lte("rating", max_rating)
            rows = q.execute().data or []
            ids = sorted({r["auth_id"] for r in rows})
            names = {}
            if ids:
                for u in supabase.table("users").select("auth_id, name, email").in_("auth_id", ids).execute().data or []:
                    names[u["auth_id"]] = {"name": u.get("name"), "email": u.get("email")}
            for r in rows:
                r["user"] = names.get(r["auth_id"]) or {}
            return rows
        return guard(run)

    @api_router.get("/admin/feedback/summary", dependencies=[Depends(_admin_key)])
    def admin_summary():
        def run():
            rows = supabase.table("app_feedback").select("rating, status, role, kind, created_at").order("created_at", desc=True).limit(2000).execute().data or []
            rated = [r["rating"] for r in rows if r.get("rating")]
            out = {"total": len(rows), "new": sum(1 for r in rows if r.get("status") == "new"),
                   "average_rating": round(sum(rated) / len(rated), 2) if rated else None, "rated": len(rated),
                   "low_ratings": sum(1 for x in rated if x <= 2)}
            for role in ("customer", "provider"):
                rr = [r["rating"] for r in rows if r.get("rating") and r.get("role") == role]
                out[f"average_{role}"] = round(sum(rr) / len(rr), 2) if rr else None
            return out
        return guard(run)

    @api_router.patch("/admin/feedback/{feedback_id}", dependencies=[Depends(_admin_key)])
    def admin_update(feedback_id: int, payload: FeedbackUpdate):
        upd = {}
        if payload.status:
            if payload.status not in STATUSES:
                raise HTTPException(status_code=400, detail="Invalid status")
            upd["status"] = payload.status
        if payload.admin_note is not None:
            upd["admin_note"] = payload.admin_note
        if not upd:
            raise HTTPException(status_code=400, detail="Nothing to update")

        def run():
            res = supabase.table("app_feedback").update(upd).eq("id", feedback_id).execute()
            return (res.data or [None])[0]
        return guard(run)
