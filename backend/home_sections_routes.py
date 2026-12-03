"""Home dashboard helpers: which providers are open right now (Nigeria time, from their opening hours)."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Tuple

from fastapi import APIRouter, Query

logger = logging.getLogger(__name__)


def _hhmm(value: Any):
    s = str(value or "")
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            return datetime.strptime(s, fmt).time()
        except ValueError:
            continue
    return None


def _fmt(t) -> str:
    h = t.hour % 12 or 12
    return f"{h}:{t.minute:02d} {'AM' if t.hour < 12 else 'PM'}"


def open_now_map(supabase: Any, auth_ids: List[str], now_lagos: datetime) -> Dict[str, Dict[str, Any]]:
    """{auth_id: {"closes_at": "6:00 PM"}} for providers whose opening hours cover this moment.
    Providers with no hours set are NOT listed (we can't say they are open)."""
    if not auth_ids:
        return {}
    dow = (now_lagos.weekday() + 1) % 7  # 0 = Sunday, as stored
    now_t = now_lagos.time().replace(second=0, microsecond=0)
    try:
        rows = supabase.table("provider_availability").select("*").in_("provider_id", auth_ids).execute().data or []
    except Exception as e:  # noqa: BLE001
        logger.warning("[open-now] availability lookup failed: %s", e)
        return {}
    out: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        if r.get("is_active") is False:
            continue
        try:
            if int(r.get("day_of_week")) != dow:
                continue
        except (TypeError, ValueError):
            continue
        s, e = _hhmm(r.get("start_time")), _hhmm(r.get("end_time"))
        if s and e and s <= now_t < e:
            out[r["provider_id"]] = {"closes_at": _fmt(e)}
    return out


def register_home_sections_routes(api_router: APIRouter, supabase: Any) -> None:
    @api_router.get("/providers/open-now")
    def providers_open_now(ids: str = Query("", max_length=6000)):
        """Public. Given provider auth ids, returns which are open right now and when they close."""
        wanted = list(dict.fromkeys(i.strip() for i in ids.split(",") if i.strip()))[:200]
        now = datetime.now(timezone.utc) + timedelta(hours=1)  # Africa/Lagos (UTC+1, no DST)
        return {"open": open_now_map(supabase, wanted, now)}

    @api_router.get("/services/popular")
    def services_popular(limit: int = Query(8, ge=1, le=20)):
        """Public. The most-booked services over the last 30 days (empty until there are bookings)."""
        return {"services": popular_services(supabase, 30, limit)}


def popular_services(supabase: Any, days: int = 30, limit: int = 8) -> List[Dict[str, Any]]:
    """Most-booked service names in the last `days` days (paid or in-progress bookings only)."""
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    try:
        rows = supabase.table("bookings").select("service_name,status,created_at").gte("created_at", since).limit(5000).execute().data or []
    except Exception as e:  # noqa: BLE001
        logger.warning("[popular-services] lookup failed: %s", e)
        return []
    skip = {"pending_payment", "canceled", "cancelled", "declined", "no_response"}
    counts: Dict[str, Tuple[str, int]] = {}
    for r in rows:
        name = str(r.get("service_name") or "").strip()
        if not name or str(r.get("status") or "").lower() in skip:
            continue
        key = name.lower()
        counts[key] = (counts.get(key, (name, 0))[0], counts.get(key, (name, 0))[1] + 1)
    ranked = sorted(counts.values(), key=lambda x: -x[1])[:limit]
    return [{"name": n, "bookings": c} for n, c in ranked]
