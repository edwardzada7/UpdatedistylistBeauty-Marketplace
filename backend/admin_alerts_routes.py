"""Admin alerts: things that need the admin's attention (paid dropship orders, held event payments, reports,
support tickets, feedback, withdrawal requests). Needs migrations/phase90_admin_alerts.sql."""
import logging
import os
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query

from consultation_routes import _admin_key

logger = logging.getLogger("admin_alerts")


def add_admin_alert(supabase: Any, kind: str, title: str, message: str = "", link: Optional[str] = None, push: bool = True) -> None:
    """Records an alert for the admin dashboard and pushes it to ADMIN_PUSH_AUTH_IDS. Never raises."""
    try:
        supabase.table("admin_alerts").insert({"kind": kind, "title": title[:200], "message": (message or "")[:500], "link": link}).execute()
    except Exception as exc:  # noqa: BLE001  (table not created yet)
        logger.info("admin alert not stored (run phase90_admin_alerts.sql): %s", exc)
    if not push:
        return
    try:
        targets = [t.strip() for t in os.environ.get("ADMIN_PUSH_AUTH_IDS", "").split(",") if t.strip()]
        if targets:
            from push_and_public import notify_user_sync
            for t in targets:
                notify_user_sync(t, "admin_alert", title, message or title, {"route": "/admin", "kind": kind})
    except Exception as exc:  # noqa: BLE001
        logger.info("admin alert push failed: %s", exc)


def register_admin_alert_routes(api_router: APIRouter, supabase: Any) -> None:
    @api_router.get("/admin/alerts", dependencies=[Depends(_admin_key)])
    def list_alerts(unread_only: bool = Query(False), limit: int = Query(100, ge=1, le=300)):
        try:
            q = supabase.table("admin_alerts").select("*").order("created_at", desc=True).limit(limit)
            if unread_only:
                q = q.eq("read", False)
            rows = q.execute().data or []
            unread = supabase.table("admin_alerts").select("id", count="exact").eq("read", False).execute()
            return {"alerts": rows, "unread": unread.count if unread.count is not None else sum(1 for r in rows if not r.get("read"))}
        except Exception:  # noqa: BLE001
            return {"alerts": [], "unread": 0}

    @api_router.get("/admin/alerts/count", dependencies=[Depends(_admin_key)])
    def unread_count():
        try:
            r = supabase.table("admin_alerts").select("id", count="exact").eq("read", False).execute()
            return {"unread": r.count or 0}
        except Exception:  # noqa: BLE001
            return {"unread": 0}

    @api_router.post("/admin/alerts/{alert_id}/read", dependencies=[Depends(_admin_key)])
    def mark_read(alert_id: int):
        supabase.table("admin_alerts").update({"read": True}).eq("id", alert_id).execute()
        return {"ok": True}

    @api_router.post("/admin/alerts/read-all", dependencies=[Depends(_admin_key)])
    def mark_all_read():
        supabase.table("admin_alerts").update({"read": True}).eq("read", False).execute()
        return {"ok": True}
