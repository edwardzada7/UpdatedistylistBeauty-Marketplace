"""Customise dashboard: a person's choice of home-screen sections (shown / hidden) and their order.

Stored per account so it follows them across phone and web. Needs migrations/phase77_dashboard_prefs.sql;
without it the apps keep the choice on the device only.
"""
import logging
from datetime import datetime, timezone
from typing import Any, List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from consultation_routes import _current_auth_id

logger = logging.getLogger("prefs")

# The sections a customer can turn off or move. Anything else is ignored.
SECTIONS = {"today", "group", "events", "upcoming", "rebook", "discover", "categories", "new", "featured", "popular", "quick", "feed"}


class PrefsBody(BaseModel):
    hidden: List[str] = []
    order: List[str] = []
    platform: Optional[str] = None  # "app" or "web": the phone app and the website have different sections


def _clean(body: PrefsBody) -> dict:
    hidden = [k for k in dict.fromkeys(body.hidden) if k in SECTIONS]
    order = [k for k in dict.fromkeys(body.order) if k in SECTIONS]
    return {"hidden": hidden, "order": order}


def _plat(p: Optional[str]) -> str:
    return "web" if p == "web" else "app"


def register_prefs_routes(api_router: APIRouter, supabase: Any) -> None:
    def load(uid: str) -> tuple:
        """Returns (stored_dict_or_None, table_ok). Falls back to provider_prefs if dashboard_prefs was never created."""
        try:
            rows = supabase.table("dashboard_prefs").select("prefs").eq("auth_id", uid).limit(1).execute().data or []
            return (rows[0]["prefs"] if rows else None), True
        except Exception as exc:  # noqa: BLE001
            logger.warning("dashboard_prefs unavailable: %s", exc)
        try:
            rows = supabase.table("provider_prefs").select("dashboard_layout").eq("auth_id", uid).limit(1).execute().data or []
            return ((rows[0].get("dashboard_layout") or {}).get("home") if rows else None), False
        except Exception as exc:  # noqa: BLE001
            logger.warning("provider_prefs fallback unavailable: %s", exc)
            return None, False

    @api_router.get("/me/dashboard-prefs")
    def get_prefs(platform: Optional[str] = None, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        stored, ok = load(uid)
        if not stored:
            return {"prefs": None, "stored": ok}
        plat = _plat(platform)
        if plat in stored and isinstance(stored[plat], dict):
            return {"prefs": stored[plat], "stored": True}
        # older saves kept one shared list at the top level (the phone app's)
        if "order" in stored and plat == "app":
            return {"prefs": {"hidden": stored.get("hidden", []), "order": stored.get("order", [])}, "stored": True}
        return {"prefs": None, "stored": True}

    @api_router.put("/me/dashboard-prefs")
    def put_prefs(body: PrefsBody, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        prefs = _clean(body)
        stored, _ = load(uid)
        merged = {**(stored or {}), _plat(body.platform): prefs}
        now = datetime.now(timezone.utc).isoformat()
        try:
            supabase.table("dashboard_prefs").upsert({"auth_id": uid, "prefs": merged, "updated_at": now}).execute()
        except Exception as exc:  # noqa: BLE001
            logger.error("dashboard_prefs save failed, trying provider_prefs: %s", exc)
            try:
                row = supabase.table("provider_prefs").select("dashboard_layout").eq("auth_id", uid).limit(1).execute().data or []
                lay = dict((row[0].get("dashboard_layout") if row else None) or {})
                lay["home"] = merged
                supabase.table("provider_prefs").upsert({"auth_id": uid, "dashboard_layout": lay, "updated_at": now}, on_conflict="auth_id").execute()
            except Exception as exc2:  # noqa: BLE001
                logger.error("dashboard prefs fallback failed: %s", exc2)
                raise HTTPException(status_code=503, detail="Could not save yet. Please try again shortly.")
        return {"prefs": prefs}
