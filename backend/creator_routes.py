"""Content Creator tools.

  Media kit        : GET/PUT /creator/profile, GET /creator/profile/{auth_id}   (table creator_profiles)
  Project brief    : PUT /bookings/{id}/brief                                    (table booking_briefs)
  Deliverables     : POST /bookings/{id}/deliverables, POST .../{did}/review     (table booking_deliverables)
  Project view     : GET /bookings/{id}/creator-project
  Dashboard numbers: GET /creator/summary

A creator booking is any booking whose provider has stylists.provider_type = 'creator'. The client approving the
deliverables completes the booking through the normal customer-confirm path, which releases escrow.
Tables: migrations/phase65_creators.sql. Models are module-level on purpose (no `from __future__ import annotations`).
"""
import logging
import os
from datetime import datetime, timezone
from typing import Any, Callable, List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger(__name__)
REVISIONS_INCLUDED = int(os.environ.get("CREATOR_REVISIONS_INCLUDED", "2"))
MAX_LINKS = 10


class CreatorProfileIn(BaseModel):
    niche: Optional[str] = Field(None, max_length=80)
    instagram: Optional[str] = Field(None, max_length=200)
    tiktok: Optional[str] = Field(None, max_length=200)
    youtube: Optional[str] = Field(None, max_length=200)
    website: Optional[str] = Field(None, max_length=300)
    followers_instagram: Optional[int] = Field(None, ge=0, le=1_000_000_000)
    followers_tiktok: Optional[int] = Field(None, ge=0, le=1_000_000_000)
    followers_youtube: Optional[int] = Field(None, ge=0, le=1_000_000_000)
    portfolio_links: Optional[List[str]] = None
    equipment: Optional[str] = Field(None, max_length=300)


class BriefIn(BaseModel):
    brief: str = Field(..., min_length=5, max_length=2000)
    reference_link: Optional[str] = Field(None, max_length=500)
    deadline: Optional[str] = Field(None, max_length=10)  # YYYY-MM-DD


class DeliverableIn(BaseModel):
    links: List[str] = Field(..., min_length=1, max_length=MAX_LINKS)
    note: Optional[str] = Field(None, max_length=500)


class ReviewIn(BaseModel):
    action: str = Field(..., pattern="^(approve|revision)$")
    note: Optional[str] = Field(None, max_length=500)


def _clean_links(links: Optional[List[str]]) -> List[str]:
    out: List[str] = []
    for raw in links or []:
        u = str(raw or "").strip()
        if not u:
            continue
        if not (u.startswith("https://") or u.startswith("http://")):
            raise HTTPException(status_code=400, detail=f"'{u[:40]}' is not a link. Links must start with https://")
        out.append(u[:500])
    return out[:MAX_LINKS]


def register_creator_routes(api_router: APIRouter, supabase: Any, notify: Callable, customer_confirm: Callable, ConfirmBody: Any, confirmer_of: Callable) -> None:
    def one(table: str, col: str, val: Any) -> Optional[dict]:
        try:
            rows = supabase.table(table).select("*").eq(col, val).limit(1).execute().data or []
            return rows[0] if rows else None
        except Exception as exc:  # noqa: BLE001
            logger.info("creator: %s lookup failed (run phase65?): %s", table, exc)
            return None

    def is_creator(auth_id: Any) -> bool:
        if not auth_id:
            return False
        s = one("stylists", "auth_id", str(auth_id))
        if not s:
            # Rows made by the web sign up may lack auth_id: find via the user, then link it.
            u = one("users", "auth_id", str(auth_id))
            s = one("stylists", "user_id", u["id"]) if u else None
            if s:
                try:
                    supabase.table("stylists").update({"auth_id": str(auth_id)}).eq("id", s["id"]).execute()
                except Exception:  # noqa: BLE001
                    pass
        return bool(s and s.get("provider_type") == "creator")

    def booking_or_404(booking_id: int) -> dict:
        b = one("bookings", "id", booking_id)
        if not b:
            raise HTTPException(status_code=404, detail="Booking not found")
        return b

    @api_router.get("/creator/profile/{auth_id}")
    def public_profile(auth_id: str):
        return {"profile": one("creator_profiles", "auth_id", auth_id)}

    @api_router.get("/creator/profile")
    def my_profile(authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        return {"profile": one("creator_profiles", "auth_id", uid)}

    @api_router.put("/creator/profile")
    def save_profile(body: CreatorProfileIn, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        if not is_creator(uid):
            raise HTTPException(status_code=403, detail="Only Content Creator accounts have a media kit")
        data = body.dict(exclude_unset=True)
        if "portfolio_links" in data:
            data["portfolio_links"] = _clean_links(data["portfolio_links"])
        data["auth_id"] = uid
        data["updated_at"] = datetime.now(timezone.utc).isoformat()
        try:
            supabase.table("creator_profiles").upsert(data, on_conflict="auth_id").execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("creator profile save failed: %s", exc)
            raise HTTPException(status_code=500, detail="Could not save (has the phase65 SQL been run?)")
        return {"profile": one("creator_profiles", "auth_id", uid)}

    def project_view(b: dict, uid: str) -> dict:
        provider = b.get("provider_id")
        confirmer = confirmer_of(b)
        deliverables = []
        try:
            deliverables = supabase.table("booking_deliverables").select("*").eq("booking_id", b["id"]).order("id").execute().data or []
        except Exception:  # noqa: BLE001
            pass
        revisions_used = sum(1 for d in deliverables if d.get("status") == "revision_requested")
        latest = deliverables[-1] if deliverables else None
        is_provider = uid == provider
        is_client = uid in (confirmer, b.get("customer_auth_id"))
        open_booking = b.get("status") == "confirmed"
        return {
            "is_creator": is_creator(provider),
            "brief": one("booking_briefs", "booking_id", b["id"]),
            "deliverables": deliverables,
            "revisions_used": revisions_used,
            "revisions_included": REVISIONS_INCLUDED,
            "can_edit_brief": is_client and b.get("status") in ("pending", "confirmed"),
            "can_submit": is_provider and open_booking and (latest is None or latest.get("status") == "revision_requested"),
            "can_review": is_client and open_booking and bool(latest) and latest.get("status") == "submitted",
            "role": "provider" if is_provider else ("client" if is_client else "other"),
        }

    @api_router.get("/bookings/{booking_id}/creator-project")
    def creator_project(booking_id: int, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        b = booking_or_404(booking_id)
        if uid not in (b.get("provider_id"), b.get("customer_auth_id"), confirmer_of(b)):
            raise HTTPException(status_code=403, detail="Not your booking")
        return project_view(b, uid)

    @api_router.put("/bookings/{booking_id}/brief")
    async def save_brief(booking_id: int, body: BriefIn, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        b = booking_or_404(booking_id)
        if uid not in (b.get("customer_auth_id"), confirmer_of(b)):
            raise HTTPException(status_code=403, detail="Only the client can write the brief")
        if not is_creator(b.get("provider_id")):
            raise HTTPException(status_code=400, detail="Briefs are for Content Creator bookings")
        link = (body.reference_link or "").strip()
        if link and not link.startswith(("https://", "http://")):
            raise HTTPException(status_code=400, detail="The reference link must start with https://")
        row = {"booking_id": booking_id, "brief": body.brief.strip(), "reference_link": link or None,
               "deadline": body.deadline or None, "updated_at": datetime.now(timezone.utc).isoformat()}
        try:
            supabase.table("booking_briefs").upsert(row, on_conflict="booking_id").execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("brief save failed: %s", exc)
            raise HTTPException(status_code=500, detail="Could not save the brief (has the phase65 SQL been run?)")
        await notify(recipient_auth_id=b.get("provider_id"), notification_type="creator_brief", title="New project brief",
                     message=f"The client added a brief for booking #{booking_id}. Open the booking to read it.", metadata={"booking_id": booking_id})
        return project_view(b, uid)

    @api_router.post("/bookings/{booking_id}/deliverables")
    async def submit_deliverable(booking_id: int, body: DeliverableIn, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        b = booking_or_404(booking_id)
        view = project_view(b, uid)
        if not view["can_submit"]:
            raise HTTPException(status_code=400, detail="You can submit work only on your own confirmed booking, and only when the client is not already reviewing something")
        links = _clean_links(body.links)
        if not links:
            raise HTTPException(status_code=400, detail="Add at least one link to the finished work")
        try:
            supabase.table("booking_deliverables").insert({"booking_id": booking_id, "links": links, "note": (body.note or "").strip() or None}).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("deliverable save failed: %s", exc)
            raise HTTPException(status_code=500, detail="Could not save (has the phase65 SQL been run?)")
        for rcpt in {b.get("customer_auth_id"), confirmer_of(b)} - {None}:
            await notify(recipient_auth_id=rcpt, notification_type="creator_delivered", title="Your content is ready to review",
                         message=f"Your creator submitted the work for booking #{booking_id}. Approve it to release payment, or ask for a revision.",
                         metadata={"booking_id": booking_id})
        return project_view(b, uid)

    @api_router.post("/bookings/{booking_id}/deliverables/{deliverable_id}/review")
    async def review_deliverable(booking_id: int, deliverable_id: int, body: ReviewIn, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        b = booking_or_404(booking_id)
        view = project_view(b, uid)
        d = one("booking_deliverables", "id", deliverable_id)
        if not d or d.get("booking_id") != booking_id:
            raise HTTPException(status_code=404, detail="Deliverable not found")
        if not view["can_review"] or d.get("status") != "submitted":
            raise HTTPException(status_code=400, detail="There is nothing waiting for your review")
        now = datetime.now(timezone.utc).isoformat()
        if body.action == "revision":
            if view["revisions_used"] >= REVISIONS_INCLUDED:
                raise HTTPException(status_code=400, detail=f"The {REVISIONS_INCLUDED} included revisions are used. Approve the work, or contact support if there is a problem.")
            if not (body.note or "").strip():
                raise HTTPException(status_code=400, detail="Tell the creator what to change")
            supabase.table("booking_deliverables").update({"status": "revision_requested", "review_note": body.note.strip(), "reviewed_at": now}).eq("id", deliverable_id).execute()
            await notify(recipient_auth_id=b.get("provider_id"), notification_type="creator_revision", title="Revision requested",
                         message=f"The client asked for changes on booking #{booking_id}: {body.note.strip()[:200]}", metadata={"booking_id": booking_id})
            return project_view(b, uid)
        # approve -> complete the booking through the normal confirmation (releases escrow)
        result = await customer_confirm(booking_id, ConfirmBody(auth_id=uid, completed=True))
        supabase.table("booking_deliverables").update({"status": "approved", "reviewed_at": now}).eq("id", deliverable_id).execute()
        out = project_view(one("bookings", "id", booking_id) or b, uid)
        out["message"] = (result or {}).get("message") or "Approved. Payment released."
        return out

    @api_router.get("/creator/summary")
    def creator_summary(authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        if not is_creator(uid):
            raise HTTPException(status_code=403, detail="Creators only")
        try:
            rows = supabase.table("bookings").select("*").eq("provider_id", uid).limit(1000).execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("creator summary: bookings unreadable: %s", exc)
            rows = []
        by = {}
        for r in rows:
            by[r.get("status")] = by.get(r.get("status"), 0) + 1
        ids = [r["id"] for r in rows if r.get("status") == "confirmed"]
        awaiting_work, in_review = 0, 0
        if ids:
            try:
                dl = supabase.table("booking_deliverables").select("booking_id, status, id").in_("booking_id", ids).order("id").execute().data or []
                latest = {}
                for d in dl:
                    latest[d["booking_id"]] = d["status"]
                in_review = sum(1 for v in latest.values() if v == "submitted")
                awaiting_work = sum(1 for i in ids if latest.get(i) in (None, "revision_requested"))
            except Exception:  # noqa: BLE001
                awaiting_work = len(ids)
        return {
            "requests": by.get("pending", 0), "awaiting_work": awaiting_work, "in_review": in_review,
            "completed": by.get("completed", 0),
            "earned": round(sum(float(r.get("total_amount") or r.get("total_price") or r.get("amount") or 0) for r in rows if r.get("status") == "completed"), 2),
        }
