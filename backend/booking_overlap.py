"""One person can't be in two places at once.

assert_customer_free() refuses a booking (or a reschedule) whose time range overlaps another open booking of the
same customer. Back-to-back is fine; home visits need a travel gap on either side.
"""
from contextvars import ContextVar
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import HTTPException, status

# Bookings that still occupy the customer's time. An unpaid booking only holds its slot briefly.
# Group bookings book several people under one organiser account, so the per-customer check is skipped there
# (group_routes checks overlaps per member instead).
SKIP_OVERLAP: ContextVar[bool] = ContextVar("skip_overlap", default=False)
# Set while a group member pays their own share of a booking the organiser owns.
PAY_FOR_OTHER: ContextVar[bool] = ContextVar("pay_for_other", default=False)

OPEN_STATES = ("pending_payment", "pending", "confirmed", "checked_in", "in_session")
UNPAID_HOLD_MINUTES = 15
HOME_TRAVEL_GAP_MIN = 30
DEFAULT_DURATION_MIN = 60


def _start(date_s: Any, time_s: Any) -> Optional[datetime]:
    try:
        return datetime.strptime(f"{str(date_s)[:10]} {str(time_s)[:5]}", "%Y-%m-%d %H:%M")
    except Exception:  # noqa: BLE001
        return None


def _created(value: Any) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=None)
    except Exception:  # noqa: BLE001
        return None


def busy_ranges(supabase: Any, customer_auth_id: str, booking_date: str, exclude_booking_id: Optional[int] = None) -> list:
    """Open bookings that occupy this person's time on a date: [{id, start, end, home}]. Lookup failures give []."""
    day = str(booking_date)[:10]
    try:
        rows = (
            supabase.table("bookings")
            .select("id, booking_time, status, service_mode, created_at, provider_id, group_id, member_id")
            .eq("customer_auth_id", customer_auth_id)
            .eq("booking_date", day)
            .in_("status", list(OPEN_STATES))
            .execute()
            .data
            or []
        )
    except Exception:  # noqa: BLE001
        return []

    # Party bookings are owned by the organiser: they only count for the person they are for.
    try:
        linked = (
            supabase.table("booking_group_members")
            .select("id")
            .eq("member_auth_id", customer_auth_id)
            .eq("invite_status", "accepted")
            .execute()
            .data
            or []
        )
        linked_ids = {m["id"] for m in linked}
        rows = [r for r in rows if not r.get("group_id") or r.get("member_id") in linked_ids]
        if linked_ids:
            have = {r["id"] for r in rows}
            for r in (
                supabase.table("bookings")
                .select("id, booking_time, status, service_mode, created_at, provider_id, group_id, member_id")
                .in_("member_id", list(linked_ids))
                .eq("booking_date", day)
                .in_("status", list(OPEN_STATES))
                .execute()
                .data
                or []
            ):
                if r["id"] not in have:
                    rows.append(r)
    except Exception:  # noqa: BLE001
        rows = [r for r in rows if not r.get("group_id")]

    now_utc = datetime.utcnow()
    others = []
    for r in rows:
        if exclude_booking_id is not None and r.get("id") == exclude_booking_id:
            continue
        if r.get("status") == "pending_payment":
            made = _created(r.get("created_at"))
            if made and now_utc - made > timedelta(minutes=UNPAID_HOLD_MINUTES):
                continue
        others.append(r)
    if not others:
        return []

    durations = {}
    try:
        for bs in (
            supabase.table("booking_services")
            .select("booking_id, duration_minutes")
            .in_("booking_id", [r["id"] for r in others])
            .execute()
            .data
            or []
        ):
            durations[bs["booking_id"]] = durations.get(bs["booking_id"], 0) + int(bs.get("duration_minutes") or 0)
    except Exception:  # noqa: BLE001
        pass

    out = []
    for r in others:
        o_start = _start(day, r.get("booking_time"))
        if not o_start:
            continue
        out.append({
            "id": r["id"],
            "start": o_start,
            "end": o_start + timedelta(minutes=durations.get(r["id"]) or DEFAULT_DURATION_MIN),
            "home": r.get("service_mode") == "home",
        })
    return out


def assert_customer_free(
    supabase: Any,
    customer_auth_id: Optional[str],
    booking_date: Optional[str],
    booking_time: Optional[str],
    duration_min: int,
    *,
    is_home: bool = False,
    exclude_booking_id: Optional[int] = None,
) -> None:
    """Raise 409 if this customer already has an overlapping open booking. Never blocks on a lookup failure."""
    if SKIP_OVERLAP.get() or not (customer_auth_id and booking_date and booking_time):
        return
    new_start = _start(booking_date, booking_time)
    if not new_start:
        return
    new_end = new_start + timedelta(minutes=max(int(duration_min or 0), 1))
    for r in busy_ranges(supabase, customer_auth_id, booking_date, exclude_booking_id):
        gap = timedelta(minutes=HOME_TRAVEL_GAP_MIN) if (is_home or r["home"]) else timedelta(0)
        if new_start < r["end"] + gap and r["start"] < new_end + gap:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"You already have a booking from {r['start'].strftime('%H:%M')} to {r['end'].strftime('%H:%M')} that day"
                    + (" (home visits need a 30-minute travel gap)" if gap else "")
                    + ". Pick another time or cancel that booking first."
                ),
            )
