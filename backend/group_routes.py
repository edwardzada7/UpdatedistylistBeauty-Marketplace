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
    lines: List[LineIn] = Field(..., min_length=1)


class GroupCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    event_date: Optional[str] = None
    members: List[MemberIn] = Field(..., min_length=1, max_length=MAX_MEMBERS)


def register_group_routes(api_router: APIRouter, supabase: Any, create_booking: Callable, pay_with_wallet: Callable, booking_model: Any) -> None:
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
            raise HTTPException(status_code=404, detail="Party not found")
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
        pids = list({b["provider_id"] for b in bookings if b.get("provider_id")})
        if pids:
            for u in supabase.table("users").select("auth_id, name").in_("auth_id", pids).execute().data or []:
                names[u["auth_id"]] = u.get("name")
        total = 0.0
        out_members = []
        for m in members:
            lines = []
            for b in [x for x in bookings if x.get("member_id") == m["id"]]:
                price = sum(float(s.get("price") or 0) for s in svc_by_booking.get(b["id"], [])) + float(b.get("travel_fee") or 0)
                total += price
                lines.append({
                    "booking_id": b["id"], "provider_name": names.get(b.get("provider_id")),
                    "booking_date": b.get("booking_date"), "booking_time": b.get("booking_time"),
                    "status": b.get("status"), "amount": price,
                })
            out_members.append({**m, "lines": lines})
        return {**g, "total_amount": total, "members": out_members}

    @api_router.post("/groups", status_code=201)
    async def create_group(body: GroupCreate, authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        lines_total = sum(len(m.lines) for m in body.members)
        if lines_total > MAX_LINES:
            raise HTTPException(status_code=400, detail=f"A party can have at most {MAX_LINES} services")
        # Nobody in the party can be in two places at once
        for m in body.members:
            spans = sorted(((start_of(l), start_of(l) + timedelta(minutes=line_minutes(l))) for l in m.lines))
            for (s1, e1), (s2, _e2) in zip(spans, spans[1:]):
                if s2 < e1:
                    raise HTTPException(status_code=409, detail=f"{m.name} has two services that overlap around {s2.strftime('%H:%M')}. Move one of them.")
        user = first(supabase.table("users").select("id").eq("auth_id", auth_id))
        if not user:
            raise HTTPException(status_code=404, detail="User not found")

        g = supabase.table("booking_groups").insert({
            "organiser_auth_id": auth_id, "title": body.title.strip(), "event_date": body.event_date,
        }).execute().data[0]
        created: List[int] = []
        try:
            from booking_overlap import SKIP_OVERLAP
            token = SKIP_OVERLAP.set(True)
            try:
                for m in body.members:
                    mrow = supabase.table("booking_group_members").insert({
                        "group_id": g["id"], "name": m.name.strip(), "phone": (m.phone or "").strip() or None,
                    }).execute().data[0]
                    for l in m.lines:
                        try:
                            res = await create_booking(booking_model(
                                provider_id=l.provider_id, customer_id=user["id"], customer_auth_id=auth_id,
                                service_ids=l.service_ids, booking_date=l.booking_date, booking_time=l.booking_time,
                                staff_id=l.staff_id, status="pending_payment", service_mode=l.service_mode,
                                customer_address=l.customer_address, customer_latitude=l.customer_latitude,
                                customer_longitude=l.customer_longitude,
                                notes=f"Party: {body.title.strip()} - {m.name.strip()}"[:200],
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
        d = describe(g)
        supabase.table("booking_groups").update({"total_amount": d["total_amount"], "updated_at": datetime.utcnow().isoformat()}).eq("id", g["id"]).execute()
        return d

    @api_router.get("/groups")
    def my_groups(authorization: Optional[str] = Header(None)):
        auth_id = need_user(authorization)
        rows = supabase.table("booking_groups").select("*").eq("organiser_auth_id", auth_id).order("id", desc=True).execute().data or []
        return rows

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
            return {"status": "success", "message": "This party is already paid", "party": d}
        need = sum(ln["amount"] for ln in unpaid)
        w = first(supabase.table("wallets").select("*").eq("user_auth_id", auth_id))
        have = float((w or {}).get("balance") or 0)
        if have < need:
            raise HTTPException(status_code=402, detail={"error": "Insufficient wallet balance", "needed": need, "available": have, "shortfall": need - have})
        for ln in unpaid:
            pay_with_wallet(ln["booking_id"], auth_id)
        supabase.table("booking_groups").update({"status": "paid", "updated_at": datetime.utcnow().isoformat()}).eq("id", group_id).execute()
        return {"status": "success", "message": "Party paid", "party": describe(load_group(group_id, auth_id))}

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
