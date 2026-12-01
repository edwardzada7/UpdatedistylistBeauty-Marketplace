"""Live booking status and queue.

Booking flow shown to people:  Confirmed -> Checked in -> In session -> Completed

- Check in: either person taps "I've arrived" (provider at a home visit, customer at the shop). Starts nothing else.
- Start session: the provider taps it. Marks the booking "In session" and tells the customer.
- Completed stays the existing manual step (it releases the money), so nothing ever closes by itself.
- Provider queue: today's confirmed bookings (in session, checked in, up next, later).
- Customer queue: same-day place in line with that provider/staff and a rough wait. Only counts and minutes are
  returned, never other customers' details.
"""
import logging
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from fastapi import Header, HTTPException, Query

logger = logging.getLogger(__name__)
WAT = timezone(timedelta(hours=1))  # Nigeria time; the app stores booking times as local time
DEFAULT_MINUTES = 60


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _today() -> str:
    return datetime.now(WAT).date().isoformat()


def _too_early(b: dict) -> Optional[str]:
    """If the appointment has not started yet (Nigeria time), the start time to show; otherwise None."""
    d, t = b.get("booking_date"), str(b.get("booking_time") or "")[:5]
    if not d or not t:
        return None
    try:
        start = datetime.fromisoformat(f"{d}T{t}:00").replace(tzinfo=WAT)
    except Exception:  # noqa: BLE001
        return None
    if datetime.now(WAT) >= start:
        return None
    h, m = start.hour, start.minute
    return f"{h % 12 or 12}:{m:02d} {'PM' if h >= 12 else 'AM'}"


def _parse(v) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except Exception:  # noqa: BLE001
        return None


def _minutes(b: dict) -> int:
    try:
        m = int(b.get("_dur") or b.get("service_duration_minutes") or b.get("duration_minutes") or DEFAULT_MINUTES)
        return m if m > 0 else DEFAULT_MINUTES
    except Exception:  # noqa: BLE001
        return DEFAULT_MINUTES


def _hhmm(b: dict) -> str:
    return str(b.get("booking_time") or "")[:5]


def state_of(b: dict) -> str:
    if b.get("status") == "completed":
        return "completed"
    if b.get("status") != "confirmed":
        return b.get("status") or "unknown"
    if b.get("session_started_at"):
        return "in_session"
    if b.get("checked_in_at"):
        return "checked_in"
    return "confirmed"


def register_session_routes(api_router, supabase, current_auth_id, create_notification):
    def first(q):
        r = q.limit(1).execute().data
        return r[0] if r else None

    def booking_for(booking_id: int, auth_id: str) -> dict:
        b = first(supabase.table("bookings").select("*").eq("id", booking_id))
        if not b or auth_id not in (b.get("customer_auth_id"), b.get("provider_id")):
            raise HTTPException(status_code=404, detail="Booking not found")
        return b

    def fill_durations(rows: List[dict]) -> List[dict]:
        """Booking length = the sum of its services' durations (booking_services), like the booking screens show."""
        ids = [r["id"] for r in rows if r.get("id")]
        if not ids:
            return rows
        try:
            tot: Dict[int, int] = {}
            for bs in supabase.table("booking_services").select("booking_id,duration_minutes").in_("booking_id", ids).execute().data or []:
                tot[bs["booking_id"]] = tot.get(bs["booking_id"], 0) + int(bs.get("duration_minutes") or 0)
            for r in rows:
                if tot.get(r["id"]):
                    r["_dur"] = tot[r["id"]]
        except Exception as exc:  # noqa: BLE001
            logger.warning("session durations skipped: %s", exc)
        return rows

    def name_of(auth_id: Optional[str]) -> str:
        if not auth_id:
            return "Customer"
        u = first(supabase.table("users").select("name").eq("auth_id", auth_id)) or {}
        return u.get("name") or "Customer"

    def same_line(b: dict) -> List[dict]:
        """Confirmed, not-completed bookings on the same day for the same provider (and same staff member)."""
        q = (supabase.table("bookings").select("*").eq("provider_id", b["provider_id"]).eq("booking_date", b["booking_date"])
             .eq("status", "confirmed"))
        rows = q.execute().data or []
        sid = b.get("staff_id")
        rows = [r for r in rows if r.get("staff_id") == sid]
        rows.sort(key=lambda r: (_hhmm(r), r.get("id", 0)))
        return fill_durations(rows)

    def remaining_minutes(r: dict) -> int:
        started = _parse(r.get("session_started_at"))
        if not started:
            return _minutes(r)
        elapsed = (_now() - started).total_seconds() / 60
        return max(5, int(round(_minutes(r) - elapsed)))  # overrunning sessions count as 5 more minutes

    @api_router.post("/bookings/{booking_id}/check-in")
    async def check_in(booking_id: int, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        b = booking_for(booking_id, auth_id)
        if b.get("status") != "confirmed":
            raise HTTPException(status_code=409, detail="Only a confirmed booking can be checked in")
        early = _too_early(b)
        if early and not b.get("checked_in_at"):
            raise HTTPException(status_code=409, detail=f"Check-in opens at {early}")
        role = "provider" if b.get("provider_id") == auth_id else "customer"
        if not b.get("checked_in_at"):
            supabase.table("bookings").update({"checked_in_at": _now().isoformat(), "checked_in_by": role}).eq("id", booking_id).execute()
            if role == "provider":
                try:  # also satisfies the home-visit safety check-in
                    supabase.table("booking_checkins").insert({"booking_id": booking_id, "user_auth_id": auth_id, "role": "provider", "kind": "arrived"}).execute()
                except Exception:  # noqa: BLE001
                    pass
            other = b.get("customer_auth_id") if role == "provider" else b.get("provider_id")
            if other:
                await create_notification(
                    recipient_auth_id=other, notification_type="booking_checked_in",
                    title="Checked in" if role == "customer" else "Your provider has arrived",
                    message=("Your customer has arrived and checked in." if role == "customer" else "Your provider has checked in for your appointment."),
                    metadata={"booking_id": booking_id})
        return {"ok": True, "state": "checked_in"}

    @api_router.post("/bookings/{booking_id}/start-session")
    async def start_session(booking_id: int, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        b = booking_for(booking_id, auth_id)
        if b.get("provider_id") != auth_id:
            raise HTTPException(status_code=403, detail="Only the provider can start the session")
        if b.get("status") != "confirmed":
            raise HTTPException(status_code=409, detail="Only a confirmed booking can be started")
        if b.get("session_started_at"):
            return {"ok": True, "state": "in_session"}
        early = _too_early(b)
        if early:
            raise HTTPException(status_code=409, detail=f"You can start this session at {early}")
        now = _now().isoformat()
        upd = {"session_started_at": now}
        if not b.get("checked_in_at"):
            upd.update({"checked_in_at": now, "checked_in_by": "provider"})
        supabase.table("bookings").update(upd).eq("id", booking_id).execute()
        if b.get("customer_auth_id"):
            await create_notification(
                recipient_auth_id=b["customer_auth_id"], notification_type="booking_in_session",
                title="Your session has started", message="Your provider has started your appointment.",
                metadata={"booking_id": booking_id})
        return {"ok": True, "state": "in_session"}

    @api_router.get("/bookings/{booking_id}/queue")
    def booking_queue(booking_id: int, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        b = booking_for(booking_id, auth_id)
        st = state_of(b)
        out: Dict = {"booking_id": booking_id, "state": st, "checked_in_at": b.get("checked_in_at"),
                     "session_started_at": b.get("session_started_at"), "is_today": b.get("booking_date") == _today()}
        if st not in ("confirmed", "checked_in") or not out["is_today"]:
            return out
        line = same_line(b)
        wait = 0
        ahead = 0
        for r in line:
            if r["id"] == booking_id:
                break
            ahead += 1
            wait += remaining_minutes(r)
        in_session_now = any(state_of(r) == "in_session" for r in line)
        out.update({"position": ahead + 1, "ahead": ahead, "estimated_wait_minutes": wait, "someone_in_session": in_session_now})
        return out

    @api_router.get("/provider/queue")
    def provider_queue(date: Optional[str] = Query(None, max_length=10), authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        day = date or _today()
        rows = (supabase.table("bookings").select("*").eq("provider_id", auth_id).eq("booking_date", day)
                .in_("status", ["confirmed", "completed"]).execute().data or [])
        staff_names: Dict = {}
        sids = list({r.get("staff_id") for r in rows if r.get("staff_id")})
        if sids:
            try:
                for s in supabase.table("staff").select("id,name").in_("id", sids).execute().data or []:
                    staff_names[s["id"]] = s.get("name")
            except Exception:  # noqa: BLE001
                pass
        fill_durations(rows)
        items = []
        for r in sorted(rows, key=lambda r: (_hhmm(r), r.get("id", 0))):
            st = state_of(r)
            items.append({
                "id": r["id"], "time": _hhmm(r), "state": st, "minutes": _minutes(r),
                "customer_name": name_of(r.get("customer_auth_id")),
                "staff_id": r.get("staff_id"), "staff_name": staff_names.get(r.get("staff_id")),
                "checked_in_at": r.get("checked_in_at"), "session_started_at": r.get("session_started_at"),
            })
        active = [i for i in items if i["state"] != "completed"]
        now_item = next((i for i in active if i["state"] == "in_session"), None)
        up_next = [i for i in active if i["state"] in ("checked_in", "confirmed")]
        return {"date": day, "in_session": [i for i in active if i["state"] == "in_session"], "up_next": up_next,
                "completed": [i for i in items if i["state"] == "completed"], "now": now_item}

    return None
