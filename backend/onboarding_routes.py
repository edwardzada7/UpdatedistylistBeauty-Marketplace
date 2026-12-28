"""Provider onboarding checklist + share kit data.

GET /provider/onboarding-checklist  ->  the steps a new provider needs to get bookings, which are done, and the public profile
link to share. Read-only; every check is best-effort so a missing table never breaks the screen."""
from __future__ import annotations

import logging
from typing import Any, Optional

from fastapi import APIRouter, Header, HTTPException

from consultation_routes import _current_auth_id

logger = logging.getLogger(__name__)

PUBLIC_BASE = "https://app.istylist.online"


def register_onboarding_routes(api_router: APIRouter, supabase: Any) -> None:
    def safe(fn, default=None):
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            logger.warning("onboarding check skipped: %s", exc)
            return default

    @api_router.get("/provider/onboarding-checklist")
    def onboarding_checklist(authorization: Optional[str] = Header(None)):
        auth_id = _current_auth_id(authorization)
        rows = supabase.table("users").select("id, auth_id, name, role, profile_image_url").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="User not found")
        u = rows[0]
        if str(u.get("role") or "").lower() not in ("provider", "stylist", "event_planner", "planner", "admin"):
            raise HTTPException(status_code=403, detail="Providers only")
        uid = u["id"]

        stylist = safe(lambda: (supabase.table("stylists").select("business_name, bio, profile_image_url").eq("auth_id", auth_id).limit(1).execute().data or [None])[0]) or {}
        has_photo = bool(u.get("profile_image_url") or stylist.get("profile_image_url"))

        def count_services() -> int:
            data = supabase.table("services").select("name, category").eq("stylist_id", uid).execute().data or []
            return sum(1 for r in data if "(disabled)" not in (r.get("name") or "") and not str(r.get("category") or "").startswith("custom|"))

        services = safe(count_services, 0)
        avail = safe(lambda: len([r for r in (supabase.table("provider_availability").select("is_active").eq("provider_id", auth_id).execute().data or []) if r.get("is_active") is not False]), 0)
        payout = safe(lambda: bool(supabase.table("payout_accounts").select("auth_id").eq("auth_id", auth_id).limit(1).execute().data), False)
        kyc = safe(lambda: (supabase.table("kyc_submissions").select("status").eq("user_auth_id", auth_id).limit(1).execute().data or [{}])[0].get("status"), None)

        def posts() -> int:
            for pid in (uid, auth_id):
                r = supabase.table("provider_posts").select("id", count="exact").eq("provider_id", pid).eq("is_active", True).limit(1).execute()
                if (r.count or 0) > 0:
                    return r.count
            return 0

        n_posts = safe(posts, 0)

        steps = [
            {"key": "photo", "label": "Add a profile photo", "hint": "Clients book people they can see.", "done": has_photo, "route": "profile"},
            {"key": "bio", "label": "Write your business name and bio", "hint": "Tell clients what you do best.", "done": bool(stylist.get("business_name") and stylist.get("bio")), "route": "profile"},
            {"key": "services", "label": "Add your services and prices", "hint": "At least one service switched on.", "done": services > 0, "route": "services"},
            {"key": "availability", "label": "Set your working hours", "hint": "Clients can only book open times.", "done": avail > 0, "route": "availability"},
            {"key": "portfolio", "label": "Post your work", "hint": "Photos of your work get more bookings.", "done": n_posts > 0, "route": "create-post"},
            {"key": "payout", "label": "Add your payout account", "hint": "Where your earnings are paid.", "done": bool(payout), "route": "withdraw"},
            {"key": "kyc", "label": "Verify your identity (KYC)", "hint": "Builds trust and unlocks payouts.", "done": str(kyc or "").lower() in ("approved", "verified", "pending", "submitted"), "route": "kyc"},
        ]
        done = sum(1 for s in steps if s["done"])
        return {
            "steps": steps,
            "done": done,
            "total": len(steps),
            "percent": round(done * 100 / len(steps)),
            "profile_url": f"{PUBLIC_BASE}/provider/{uid}",
            "first_name": (u.get("name") or "").strip().split(" ")[0],
        }
