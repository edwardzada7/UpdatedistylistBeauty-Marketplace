"""Group booking ("party"): an organiser books several services for several people, paying for all at once.

Members have no accounts: each is just a name on the party. Every service becomes an ordinary booking owned by the
organiser (so confirm / reschedule / complete / rating work as usual) tagged with group_id + member_id.
Tables: migrations/phase57_group_booking.sql. Phase 3 (members paying their own share) is not built yet.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any, Callable, List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger(__name__)

MAX_MEMBERS = 15
GROUP_TYPES = ("family", "friends", "colleagues", "bridal", "birthday", "corporate", "school", "other")
MAX_LINES = 40


class LineIn(BaseModel):
    provider_id: int
    service_ids: List[int] = Field(..., min_length=1)
    booking_date: str
    booking_time: str
    staff_id: Optional[int] = None
    service_mode: Optional[str] = "in_store"
    customer_address: Optional[str] = Field(None, max_length=300)
    customer_latitude: Optional[float] = None
    customer_longitude: Optional[float] = None


class MemberIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    phone: Optional[str] = Field(None, max_length=30)
    member_auth_id: Optional[str] = Field(None, max_length=64)
    lines: List[LineIn] = Field(..., min_length=1)


class GroupCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    event_date: Optional[str] = None
    group_type: str = "other"
    members: List[MemberIn] = Field(..., min_length=1, max_length=MAX_MEMBERS)


def register_group_routes(api_router: APIRouter, supabase: Any, create_booking: Callable, pay_with_wallet: Callable, booking_model: Any, notify: Optional[Callable] = None, get_slots: Optional[Callable] = None) -> None:
    def first(query) -> Optional[dict]:
        rows = query.limit(1).execute().data or []
        return rows[0] if rows else None

    def need_user(authorization: Optional[str]) -> str:
        auth_id = _current_auth_id(authorization)
        if not auth_id:
            raise HTTPException(status_code=401, detail="Please sign in")
        return auth_id

    def line_minutes(line: LineIn) -> int:
        rows = supabase.table("services").select("duration").in_("id", line.service_ids).execute().data or []
        return sum(int(r.get("duration") or 60) for r in rows) or 60

    def start_of(line: LineIn) -> datetime:
        try:
            return datetime.strptime(f"{line.booking_date[:10]} {line.booking_time[:5]}", "%Y-%m-%d %H:%M")
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=400, detail="Each service needs a valid date and time")

    def load_group(group_id: int, auth_id: str) -> dict:
        g = first(supabase.table("booking_groups").select("*").eq("id", group_id))
        if not g or g.get("organiser_auth_id") != auth_id:
            raise HTTPException(status_code=404, detail="Group not found")
        return g

    def describe(g: dict) -> dict:
        members = supabase.table("booking_group_members").select("*").eq("group_id", g["id"]).order("id").execute().data or []
        bookings = supabase.table("bookings").select("*").eq("group_id", g["id"]).execute().data or []
        bids = [b["id"] for b in bookings]
        svc_by_booking: dict = {}
        if bids:
            for bs in supabase.table("booking_services").select("booking_id, price, duration_minutes, service_id").in_("booking_id", bids).execute().data or []:
                svc_by_booking.setdefault(bs["booking_id"], []).append(bs)
        names = {}
        uids = {}
        pids = list({b["provider_id"] for b in bookings if b.get("provider_id")})
        if pids:
            for u in supabase.table("users").select("id, auth_id, name").in_("auth_id", pids).execute().data or []:
                names[u["auth_id"]] = u.get("name")
                uids[u["auth_id"]] = u.get("id")
        total = 0.0
        out_members = []
        for m in members:
            lines = []
            for b in [x for x in bookings if x.get("member_id") == m["id"]]:
                price = sum(float(s.get("price") or 0) for s in svc_by_booking.get(b["id"], [])) + float(b.get("travel_fee") or 0)
                if b.get("status") != "canceled":
                    total += price
                lines.append({
                    "provider_user_id": uids.get(b.get("provider_id")),
                    "duration": sum(int(s.get("duration_minutes") or 0) for s in svc_by_booking.get(b["id"], [])) or 60,
                    "booking_id": b["id"], "provider_name": names.get(b.get("provider_id")),
                    "booking_date": b.get("booking_date"), "booking_time": b.get("booking_time"),
                    "status": b.get("status"), "amount": price, "paid_by_member": bool(b.get("payer_auth_id")),
                })
            out_members.append({**m, "lines": lines})
        return {**g, "total_amount": total, "members": out_members}

    @api_router.get("/busy-times")
    def busy_times(date: str, authorization: Optional[str] = Header(None)):
        """The signed-in person's own busy ranges on a date, so the booking screen can grey out clashing slots."""
        auth_id = need_user(authorization)
        from booking_overlap import HOME_TRAVEL_GAP_MIN, busy_ranges
        return {
            "date": date[:10],
            "travel_gap_min": HOME_TRAVEL_GAP_MIN,
            "busy": [
                {"start": r["start"].strftime("%H:%M"), "end": r["end"].strftime("%H:%M"), "home": r["home"]}
                for r in busy_ranges(supabase, auth_id, date)
            ],
        }

    @api_router.post("/groups", status_code=201)
    async def create_group(body: GroupCreate, authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        lines_total = sum(len(m.lines) for m in body.members)
        if lines_total > MAX_LINES:
            raise HTTPException(status_code=400, detail=f"A group can have at most {MAX_LINES} services")
        # Nobody in the party can be in two places at once
        for m in body.members:
            spans = sorted(((start_of(l), start_of(l) + timedelta(minutes=line_minutes(l))) for l in m.lines))
            for (s1, e1), (s2, _e2) in zip(spans, spans[1:]):
                if s2 < e1:
                    raise HTTPException(status_code=409, detail=f"{m.name} has two services that overlap around {s2.strftime('%H:%M')}. Move one of them.")
        user = first(supabase.table("users").select("id").eq("auth_id", auth_id))
        if not user:
            raise HTTPException(status_code=404, detail="User not found")

        # A member with an account can't be booked over her own bookings (the organiser herself included)
        from booking_overlap import assert_customer_free
        for m in body.members:
            if not m.member_auth_id:
                continue
            if m.member_auth_id != auth_id and not first(supabase.table("users").select("id").eq("auth_id", m.member_auth_id)):
                raise HTTPException(status_code=404, detail=f"{m.name}: that account was not found")
            for l in m.lines:
                try:
                    assert_customer_free(supabase, m.member_auth_id, l.booking_date, l.booking_time, line_minutes(l),
                                         is_home=(l.service_mode or "in_store") == "home")
                except HTTPException as he:
                    raise HTTPException(status_code=he.status_code, detail=f"{m.name}: {he.detail}")

        gtype = body.group_type if body.group_type in GROUP_TYPES else "other"
        row = {"organiser_auth_id": auth_id, "title": body.title.strip(), "event_date": body.event_date, "group_type": gtype}
        try:
            g = supabase.table("booking_groups").insert(row).execute().data[0]
        except Exception as ge:  # noqa: BLE001
            if "group_type" not in str(ge):
                raise
            row.pop("group_type")  # phase59 SQL not run yet
            g = supabase.table("booking_groups").insert(row).execute().data[0]
        created: List[int] = []
        invited: List[tuple] = []
        try:
            from booking_overlap import SKIP_OVERLAP
            token = SKIP_OVERLAP.set(True)
            try:
                for m in body.members:
                    mrow = supabase.table("booking_group_members").insert({
                        "group_id": g["id"], "name": m.name.strip(), "phone": (m.phone or "").strip() or None,
                        "member_auth_id": m.member_auth_id or None,
                        "invite_status": ("accepted" if m.member_auth_id == auth_id else "invited") if m.member_auth_id else "none",
                    }).execute().data[0]
                    invited.append((m.member_auth_id, m.name)) if m.member_auth_id and m.member_auth_id != auth_id else None
                    for l in m.lines:
                        try:
                            res = await create_booking(booking_model(
                                provider_id=l.provider_id, customer_id=user["id"], customer_auth_id=auth_id,
                                service_ids=l.service_ids, booking_date=l.booking_date, booking_time=l.booking_time,
                                staff_id=l.staff_id, status="pending_payment", service_mode=l.service_mode,
                                customer_address=l.customer_address, customer_latitude=l.customer_latitude,
                                customer_longitude=l.customer_longitude,
                                notes=f"Group: {body.title.strip()} - {m.name.strip()}"[:200],
                            ))
                        except HTTPException as he:
                            raise HTTPException(status_code=he.status_code, detail=f"{m.name}: {he.detail}")
                        created.append(res["id"])
                        supabase.table("bookings").update({"group_id": g["id"], "member_id": mrow["id"]}).eq("id", res["id"]).execute()
            finally:
                SKIP_OVERLAP.reset(token)
        except Exception:
            # All or nothing: cancel what was made and remove the party
            for bid in created:
                try:
                    supabase.table("bookings").update({"status": "canceled", "group_id": None, "member_id": None}).eq("id", bid).execute()
                except Exception:  # noqa: BLE001
                    pass
            supabase.table("booking_groups").delete().eq("id", g["id"]).execute()
            raise
        try:
            organiser = first(supabase.table("users").select("name").eq("auth_id", auth_id)) or {}
            for who, _nm in invited:
                if notify is None:
                    break
                await notify(
                    who, "party_invite", "You were added to a group",
                    f"{organiser.get('name') or 'Someone'} added you to \"{body.title.strip()}\". Open Group bookings to accept or decline.",
                    actor_auth_id=auth_id, metadata={"group_id": g["id"]},
                )
        except Exception as ne:  # noqa: BLE001
            logger.warning("party invite notification failed: %s", ne)
        d = describe(g)
        supabase.table("booking_groups").update({"total_amount": d["total_amount"], "updated_at": datetime.utcnow().isoformat()}).eq("id", g["id"]).execute()
        return d

    @api_router.get("/groups")
    def my_groups(authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        rows = supabase.table("booking_groups").select("*").eq("organiser_auth_id", auth_id).order("id", desc=True).execute().data or []
        return rows

    @api_router.get("/groups/search-users")
    def search_users(q: str, authorization: Optional[str] = Header(None)):
        """Find an account to link to a party member. Name only, no contact details, at most 8 results."""
        auth_id = need_user(authorization)
        term = (q or "").strip()
        if len(term) < 3:
            return []
        rows = supabase.table("users").select("auth_id, name").ilike("name", f"%{term}%").limit(8).execute().data or []
        return [{"auth_id": r["auth_id"], "name": r.get("name")} for r in rows if r.get("auth_id") and r["auth_id"] != auth_id]

    @api_router.get("/groups/invites")
    def my_invites(authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        ms = supabase.table("booking_group_members").select("id, group_id, name").eq("member_auth_id", auth_id).eq("invite_status", "invited").execute().data or []
        out = []
        for m in ms:
            g = first(supabase.table("booking_groups").select("id, title, event_date, organiser_auth_id, status").eq("id", m["group_id"]))
            if not g or g.get("status") == "canceled":
                continue
            org = first(supabase.table("users").select("name").eq("auth_id", g["organiser_auth_id"])) or {}
            n = len(supabase.table("bookings").select("id").eq("member_id", m["id"]).execute().data or [])
            out.append({"group_id": g["id"], "title": g["title"], "event_date": g.get("event_date"), "organiser_name": org.get("name"), "member_name": m["name"], "sessions": n})
        return out

    @api_router.post("/groups/{group_id}/respond")
    def respond_invite(group_id: int, body: dict, authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        action = str((body or {}).get("action") or "")
        if action not in ("accept", "decline"):
            raise HTTPException(status_code=400, detail="action must be accept or decline")
        m = first(supabase.table("booking_group_members").select("*").eq("group_id", group_id).eq("member_auth_id", auth_id).eq("invite_status", "invited"))
        if not m:
            raise HTTPException(status_code=404, detail="No invitation found")
        supabase.table("booking_group_members").update({"invite_status": "accepted" if action == "accept" else "declined"}).eq("id", m["id"]).execute()
        return {"status": "accepted" if action == "accept" else "declined"}

    @api_router.get("/groups/my-sessions")
    def my_sessions(authorization: Optional[str] = Header(None)):
        """Sessions booked for me by someone else's party. No prices: the organiser may be paying as a gift."""
        auth_id = need_user(authorization)
        ms = supabase.table("booking_group_members").select("id, group_id").eq("member_auth_id", auth_id).eq("invite_status", "accepted").execute().data or []
        out = []
        for m in ms:
            g = first(supabase.table("booking_groups").select("id, title, organiser_auth_id").eq("id", m["group_id"]))
            if not g or g["organiser_auth_id"] == auth_id:
                continue
            org = first(supabase.table("users").select("name").eq("auth_id", g["organiser_auth_id"])) or {}
            for b in supabase.table("bookings").select("id, provider_id, booking_date, booking_time, status, service_mode, travel_fee").eq("member_id", m["id"]).execute().data or []:
                prov = first(supabase.table("users").select("id, name").eq("auth_id", b["provider_id"])) or {}
                owe = None
                dur = sum(int(x.get("duration_minutes") or 0) for x in supabase.table("booking_services").select("duration_minutes").eq("booking_id", b["id"]).execute().data or []) or 60
                if b.get("status") == "pending_payment":
                    owe = sum(float(x.get("price") or 0) for x in supabase.table("booking_services").select("price").eq("booking_id", b["id"]).execute().data or []) + float(b.get("travel_fee") or 0)
                out.append({"group_id": g["id"], "party": g["title"], "booked_by": org.get("name"), "booking_id": b["id"],
                            "provider_name": prov.get("name"), "booking_date": b.get("booking_date"), "booking_time": b.get("booking_time"),
                            "status": b.get("status"), "service_mode": b.get("service_mode"), "amount_due": owe, "provider_user_id": prov.get("id"), "duration": dur})
        out.sort(key=lambda x: (str(x["booking_date"]), str(x["booking_time"])))
        return out

    @api_router.get("/groups/{group_id}")
    def get_group(group_id: int, authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        return describe(load_group(group_id, auth_id))

    @api_router.post("/groups/{group_id}/pay-with-wallet")
    def pay_group(group_id: int, authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        g = load_group(group_id, auth_id)
        d = describe(g)
        unpaid = [ln for m in d["members"] for ln in m["lines"] if ln["status"] == "pending_payment"]
        if not unpaid:
            return {"status": "success", "message": "This group is already paid", "party": d}
        need = sum(ln["amount"] for ln in unpaid)
        w = first(supabase.table("wallets").select("*").eq("user_auth_id", auth_id))
        have = float((w or {}).get("balance") or 0)
        if have < need:
            raise HTTPException(status_code=402, detail={"error": "Insufficient wallet balance", "needed": need, "available": have, "shortfall": need - have})
        for ln in unpaid:
            pay_with_wallet(ln["booking_id"], auth_id)
        supabase.table("booking_groups").update({"status": "paid", "updated_at": datetime.utcnow().isoformat()}).eq("id", group_id).execute()
        return {"status": "success", "message": "Group paid", "party": describe(load_group(group_id, auth_id))}

    @api_router.post("/groups/{group_id}/pay-my-share")
    async def pay_my_share(group_id: int, authorization: Optional[str] = Header(None)):
        """A linked member pays their own lines from their own wallet. The money is tracked to them (payer_auth_id)
        so any later refund or release uses their wallet, not the organiser's."""
        auth_id = need_user(authorization)
        mem = first(supabase.table("booking_group_members").select("*").eq("group_id", group_id).eq("member_auth_id", auth_id).eq("invite_status", "accepted"))
        if not mem:
            raise HTTPException(status_code=404, detail="You are not an accepted member of this group")
        g = first(supabase.table("booking_groups").select("*").eq("id", group_id))
        if not g or g.get("status") == "canceled":
            raise HTTPException(status_code=409, detail="This group is no longer active")
        d = describe(g)
        mine = next((m for m in d["members"] if m["id"] == mem["id"]), None)
        unpaid = [ln for ln in (mine or {}).get("lines", []) if ln["status"] == "pending_payment"]
        if not unpaid:
            return {"status": "success", "message": "Your share is already paid", "amount": 0}
        need = sum(ln["amount"] for ln in unpaid)
        w = first(supabase.table("wallets").select("*").eq("user_auth_id", auth_id))
        have = float((w or {}).get("balance") or 0)
        if have < need:
            raise HTTPException(status_code=402, detail={"error": "Insufficient wallet balance", "needed": need, "available": have, "shortfall": need - have})
        from booking_overlap import PAY_FOR_OTHER
        for ln in unpaid:
            token = PAY_FOR_OTHER.set(True)
            supabase.table("bookings").update({"payer_auth_id": auth_id}).eq("id", ln["booking_id"]).execute()
            try:
                pay_with_wallet(ln["booking_id"], auth_id)
            except Exception:
                supabase.table("bookings").update({"payer_auth_id": None}).eq("id", ln["booking_id"]).execute()
                raise
            finally:
                PAY_FOR_OTHER.reset(token)
        fresh = describe(g)
        if all(ln["status"] != "pending_payment" for m in fresh["members"] for ln in m["lines"]):
            supabase.table("booking_groups").update({"status": "paid", "updated_at": datetime.utcnow().isoformat()}).eq("id", group_id).execute()
        try:
            if notify is not None:
                await notify(g["organiser_auth_id"], "party_paid", "A member paid their share",
                             f"{mem.get('name') or 'A member'} paid their share of \"{g.get('title')}\".",
                             actor_auth_id=auth_id, metadata={"group_id": group_id})
        except Exception as ne:  # noqa: BLE001
            logger.warning("party paid notification failed: %s", ne)
        return {"status": "success", "message": "Your share is paid", "amount": need}

    def line_actor(group_id: int, booking_id: int, auth_id: str):
        """Organiser, or the linked member the line is for, may change an UNPAID line. Returns (group, booking, is_organiser, member)."""
        g = first(supabase.table("booking_groups").select("*").eq("id", group_id))
        b = first(supabase.table("bookings").select("*").eq("id", booking_id).eq("group_id", group_id))
        if not g or not b:
            raise HTTPException(status_code=404, detail="Booking not found in this group")
        is_org = g.get("organiser_auth_id") == auth_id
        mem = first(supabase.table("booking_group_members").select("*").eq("id", b.get("member_id"))) if b.get("member_id") else None
        is_member = bool(mem and mem.get("member_auth_id") == auth_id and mem.get("invite_status") == "accepted")
        if not (is_org or is_member):
            raise HTTPException(status_code=403, detail="You can't change this booking")
        if b.get("status") != "pending_payment":
            raise HTTPException(status_code=409, detail="Only unpaid bookings can be changed here. For paid ones use Reschedule or Cancel on the booking itself.")
        return g, b, is_org, mem

    def refresh_group(g: dict) -> dict:
        d = describe(g)
        active = [ln for m in d["members"] for ln in m["lines"] if ln["status"] != "canceled"]
        patch = {"total_amount": sum(ln["amount"] for ln in active), "updated_at": datetime.utcnow().isoformat()}
        if not active:
            patch["status"] = "canceled"
        elif all(ln["status"] != "pending_payment" for ln in active):
            patch["status"] = "paid"
        supabase.table("booking_groups").update(patch).eq("id", g["id"]).execute()
        return describe(first(supabase.table("booking_groups").select("*").eq("id", g["id"])))

    async def tell_other(g: dict, b: dict, is_org: bool, mem: Optional[dict], actor: str, title: str, msg: str) -> None:
        try:
            if notify is None:
                return
            target = (mem or {}).get("member_auth_id") if is_org else g.get("organiser_auth_id")
            if target and target != actor:
                await notify(target, "party_update", title, msg, actor_auth_id=actor, metadata={"group_id": g["id"]})
        except Exception as ne:  # noqa: BLE001
            logger.warning("party update notification failed: %s", ne)

    @api_router.post("/groups/{group_id}/lines/{booking_id}/cancel")
    async def cancel_line(group_id: int, booking_id: int, authorization: Optional[str] = Header(None)):
        """Opt out: cancel one unpaid line. Nothing was charged, so no refund is involved."""
        auth_id = need_user(authorization)
        g, b, is_org, mem = line_actor(group_id, booking_id, auth_id)
        supabase.table("bookings").update({"status": "canceled"}).eq("id", booking_id).execute()
        await tell_other(g, b, is_org, mem, auth_id, "A group booking line was cancelled",
                         f"A service in \"{g.get('title')}\" on {b.get('booking_date')} was cancelled before payment.")
        return refresh_group(g)

    @api_router.post("/groups/{group_id}/lines/{booking_id}/reschedule")
    async def reschedule_line(group_id: int, booking_id: int, body: dict, authorization: Optional[str] = Header(None)):
        """Move one unpaid line to another open time with the same provider."""
        auth_id = need_user(authorization)
        g, b, is_org, mem = line_actor(group_id, booking_id, auth_id)
        new_date = str((body or {}).get("booking_date") or "")[:10]
        new_time = str((body or {}).get("booking_time") or "")[:5]
        try:
            datetime.strptime(f"{new_date} {new_time}", "%Y-%m-%d %H:%M")
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=400, detail="Pick a valid date and time")
        if get_slots is None:
            raise HTTPException(status_code=503, detail="Rescheduling is not available right now")
        prov = first(supabase.table("users").select("id").eq("auth_id", b["provider_id"]))
        durs = supabase.table("booking_services").select("duration_minutes").eq("booking_id", booking_id).execute().data or []
        duration = sum(int(x.get("duration_minutes") or 0) for x in durs) or 60
        staff = b.get("staff_id")
        res = await get_slots(prov["id"], new_date, duration, int(staff) if staff else None) if prov else {}
        slots = [str(s.get("time") if isinstance(s, dict) else s)[:5] for s in (res.get("slots") or [])]
        open_now = new_time in slots
        if not open_now and new_date == str(b.get("booking_date"))[:10]:
            # The line's own current slot is free once it moves: accept when every step is open or inside the old range.
            def mins(t: str) -> int:
                h, m = str(t)[:5].split(":")
                return int(h) * 60 + int(m)
            o, n = mins(b.get("booking_time")), mins(new_time)
            if n < o + duration and n + duration > o:
                open_now = all(
                    o <= t < o + duration or any(mins(s) <= t < mins(s) + duration for s in slots)
                    for t in range(n, n + duration, 5)
                )
        if not open_now:
            raise HTTPException(status_code=409, detail="That time is no longer available. Pick another one.")
        # The person this line is for must be free too (their own other bookings)
        who = (mem or {}).get("member_auth_id") or b.get("customer_auth_id")
        if who:
            from booking_overlap import assert_customer_free
            assert_customer_free(supabase, who, new_date, new_time, duration, is_home=(b.get("service_mode") == "home"), exclude_booking_id=booking_id)
        supabase.table("bookings").update({"booking_date": new_date, "booking_time": new_time}).eq("id", booking_id).execute()
        await tell_other(g, b, is_org, mem, auth_id, "A group booking time changed",
                         f"A service in \"{g.get('title')}\" moved to {new_date} {new_time}.")
        return refresh_group(g)

    @api_router.post("/groups/{group_id}/cancel")
    def cancel_group(group_id: int, authorization: Optional[str] = Header(None)):
        """Cancel an unpaid party. Paid services are cancelled one by one so each provider's refund rules apply."""
        auth_id = need_user(authorization)
        g = load_group(group_id, auth_id)
        d = describe(g)
        lines = [ln for m in d["members"] for ln in m["lines"]]
        if any(ln["status"] not in ("pending_payment", "canceled") for ln in lines):
            raise HTTPException(status_code=409, detail="Some services are already paid. Cancel them one by one from your bookings so each provider's refund rules apply.")
        for ln in lines:
            supabase.table("bookings").update({"status": "canceled"}).eq("id", ln["booking_id"]).execute()
        supabase.table("booking_groups").update({"status": "canceled", "updated_at": datetime.utcnow().isoformat()}).eq("id", group_id).execute()
        return {"status": "canceled"}
