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
SECTIONS = {"today", "group", "events", "upcoming", "rebook", "discover", "categories", "new", "featured", "popular"}


class PrefsBody(BaseModel):
    hidden: List[str] = []
    order: List[str] = []


def _clean(body: PrefsBody) -> dict:
    hidden = [k for k in dict.fromkeys(body.hidden) if k in SECTIONS]
    order = [k for k in dict.fromkeys(body.order) if k in SECTIONS]
    return {"hidden": hidden, "order": order}


def register_prefs_routes(api_router: APIRouter, supabase: Any) -> None:
    @api_router.get("/me/dashboard-prefs")
    def get_prefs(authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        try:
            rows = supabase.table("dashboard_prefs").select("prefs").eq("auth_id", uid).limit(1).execute().data or []
        except Exception as exc:  # noqa: BLE001  (table not created yet)
            logger.warning("dashboard_prefs unavailable: %s", exc)
            return {"prefs": None, "stored": False}
        return {"prefs": rows[0]["prefs"] if rows else None, "stored": True}

    @api_router.put("/me/dashboard-prefs")
    def put_prefs(body: PrefsBody, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        prefs = _clean(body)
        try:
            supabase.table("dashboard_prefs").upsert({"auth_id": uid, "prefs": prefs, "updated_at": datetime.now(timezone.utc).isoformat()}).execute()
        except Exception as exc:  # noqa: BLE001
            logger.error("dashboard_prefs save failed: %s", exc)
            raise HTTPException(status_code=503, detail="Could not save yet (has phase77_dashboard_prefs.sql been run?)")
        return {"prefs": prefs}
