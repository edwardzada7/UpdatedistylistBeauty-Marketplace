"""Event planner quote requests: a customer describes an event, the planner replies with a price, the customer accepts.
Needs migrations/phase88_event_quotes.sql. Money for accepted quotes is arranged with the planner for now
(deposit and milestones are handled manually; the accepted price and deposit % are recorded here)."""
import logging
import threading
from datetime import date, datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger("event_quotes")
EVENT_TYPES = ["Wedding", "Birthday", "Corporate event", "Baby shower", "Burial / memorial", "Graduation", "Anniversary", "Launch / pop-up", "Other"]


class QuoteRequest(BaseModel):
    provider_user_id: int
    event_type: str = Field(..., min_length=2, max_length=60)
    event_date: Optional[str] = None  # YYYY-MM-DD
    venue: Optional[str] = Field(default=None, max_length=200)
    guests: Optional[int] = Field(default=None, ge=1, le=100000)
    budget: Optional[float] = Field(default=None, ge=0, le=1_000_000_000)
    notes: Optional[str] = Field(default=None, max_length=1500)


class QuoteReply(BaseModel):
    amount: float = Field(..., gt=0, le=1_000_000_000)
    deposit_percent: Optional[int] = Field(default=None, ge=0, le=100)
    note: Optional[str] = Field(default=None, max_length=1500)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def register_event_quote_routes(api_router: APIRouter, supabase: Any) -> None:
    def me(authorization: Optional[str]) -> dict:
        auth_id = _current_auth_id(authorization)
        rows = supabase.table("users").select("id, auth_id, name, role").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="User not found")
        return rows[0]

    def notify(auth_id: str, title: str, message: str, meta: Optional[dict] = None) -> None:
        try:
            supabase.table("notifications").insert({"auth_id": auth_id, "type": "event_quote", "title": title, "message": message,
                                                    "read": False, "created_at": _now()}).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("quote notification failed: %s", exc)

        def push():
            try:
                from push_and_public import send_push_sync
                send_push_sync(auth_id, title, message, {"type": "event_quote", **(meta or {})})
            except Exception as exc:  # noqa: BLE001
                logger.warning("quote push failed: %s", exc)
        threading.Thread(target=push, daemon=True).start()

    def get_row(quote_id: int) -> dict:
        rows = supabase.table("event_quotes").select("*").eq("id", quote_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Request not found")
        return rows[0]

    def names(rows: list, key: str) -> dict:
        ids = list({r[key] for r in rows if r.get(key)})
        if not ids:
            return {}
        us = supabase.table("users").select("auth_id, name").in_("auth_id", ids).execute().data or []
        sty = supabase.table("stylists").select("auth_id, business_name").in_("auth_id", ids).execute().data or []
        out = {u["auth_id"]: u.get("name") for u in us}
        out.update({s["auth_id"]: s.get("business_name") or out.get(s["auth_id"]) for s in sty if s.get("business_name")})
        return out

    @api_router.get("/event-quotes/event-types")
    def event_types():
        return EVENT_TYPES

    @api_router.post("/event-quotes", status_code=201)
    def create_request(body: QuoteRequest, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        prov = supabase.table("users").select("id, auth_id, name").eq("id", body.provider_user_id).limit(1).execute().data or []
        if not prov:
            raise HTTPException(status_code=404, detail="Planner not found")
        p = prov[0]
        if p["auth_id"] == u["auth_id"]:
            raise HTTPException(status_code=400, detail="You cannot request a quote from yourself")
        st = supabase.table("stylists").select("provider_type").eq("auth_id", p["auth_id"]).limit(1).execute().data or []
        if not st or st[0].get("provider_type") != "event_planner":
            raise HTTPException(status_code=400, detail="This provider does not take event quote requests")
        ev = None
        if body.event_date:
            try:
                ev = date.fromisoformat(body.event_date)
            except ValueError:
                raise HTTPException(status_code=400, detail="Enter the event date as YYYY-MM-DD")
            if ev < date.today():
                raise HTTPException(status_code=400, detail="The event date must be in the future")
        row = {"customer_auth_id": u["auth_id"], "customer_name": u.get("name"), "provider_auth_id": p["auth_id"],
               "provider_user_id": p["id"], "event_type": body.event_type.strip(), "event_date": ev.isoformat() if ev else None,
               "venue": (body.venue or "").strip() or None, "guests": body.guests, "budget": body.budget,
               "notes": (body.notes or "").strip() or None, "status": "requested"}
        res = supabase.table("event_quotes").insert(row).execute()
        notify(p["auth_id"], "New event request", f"{u.get('name') or 'A customer'} wants a quote for a {row['event_type'].lower()}"
               + (f" on {row['event_date']}" if row["event_date"] else "") + ".", {"quote_id": res.data[0]["id"]})
        return res.data[0]

    @api_router.get("/event-quotes/mine")
    def my_requests(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        rows = supabase.table("event_quotes").select("*").eq("customer_auth_id", u["auth_id"]).order("created_at", desc=True).limit(100).execute().data or []
        nm = names(rows, "provider_auth_id")
        return [{**r, "provider_name": nm.get(r["provider_auth_id"])} for r in rows]

    @api_router.get("/event-quotes/provider")
    def provider_inbox(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        rows = supabase.table("event_quotes").select("*").eq("provider_auth_id", u["auth_id"]).order("created_at", desc=True).limit(200).execute().data or []
        return rows

    @api_router.get("/event-quotes/provider/summary")
    def provider_summary(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        try:
            rows = supabase.table("event_quotes").select("status, event_date, quote_amount").eq("provider_auth_id", u["auth_id"]).execute().data or []
        except Exception:  # noqa: BLE001  (table not created yet)
            return {"requested": 0, "quoted": 0, "accepted": 0, "upcoming": 0, "accepted_value": 0}
        today = date.today().isoformat()
        acc = [r for r in rows if r["status"] == "accepted"]
        return {"requested": sum(1 for r in rows if r["status"] == "requested"), "quoted": sum(1 for r in rows if r["status"] == "quoted"),
                "accepted": len(acc), "upcoming": sum(1 for r in acc if (r.get("event_date") or "") >= today),
                "accepted_value": sum(float(r.get("quote_amount") or 0) for r in acc)}

    @api_router.post("/event-quotes/{quote_id}/quote")
    def send_quote(quote_id: int, body: QuoteReply, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        q = get_row(quote_id)
        if q["provider_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        if q["status"] not in ("requested", "quoted"):
            raise HTTPException(status_code=409, detail="This request is already closed")
        res = supabase.table("event_quotes").update({"status": "quoted", "quote_amount": body.amount, "deposit_percent": body.deposit_percent,
                                                     "quote_note": (body.note or "").strip() or None, "quoted_at": _now(), "updated_at": _now()}).eq("id", quote_id).execute()
        notify(q["customer_auth_id"], "Your event quote is ready", f"{u.get('name') or 'Your planner'} sent a quote of ₦{body.amount:,.0f} for your {q['event_type'].lower()}.", {"quote_id": quote_id})
        return res.data[0]

    def close(quote_id: int, who: str, allowed_from: tuple, new_status: str, authorization: Optional[str], title: str, text: str):
        u = me(authorization)
        q = get_row(quote_id)
        mine = q["customer_auth_id"] if who == "customer" else q["provider_auth_id"]
        if mine != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        if q["status"] not in allowed_from:
            raise HTTPException(status_code=409, detail="This request can no longer be changed")
        res = supabase.table("event_quotes").update({"status": new_status, "responded_at": _now(), "updated_at": _now()}).eq("id", quote_id).execute()
        other = q["provider_auth_id"] if who == "customer" else q["customer_auth_id"]
        notify(other, title, text.format(name=u.get("name") or "The other side", event=q["event_type"].lower()), {"quote_id": quote_id})
        return res.data[0]

    @api_router.post("/event-quotes/{quote_id}/accept")
    def accept(quote_id: int, authorization: Optional[str] = Header(None)):
        return close(quote_id, "customer", ("quoted",), "accepted", authorization, "Quote accepted", "{name} accepted your quote for the {event}. Agree the deposit and next steps in chat.")

    @api_router.post("/event-quotes/{quote_id}/decline")
    def decline(quote_id: int, who: str = "customer", authorization: Optional[str] = Header(None)):
        if who == "provider":
            return close(quote_id, "provider", ("requested", "quoted"), "declined", authorization, "Request declined", "{name} cannot take your {event}.")
        return close(quote_id, "customer", ("quoted",), "declined", authorization, "Quote declined", "{name} declined your quote for the {event}.")

    @api_router.post("/event-quotes/{quote_id}/cancel")
    def cancel(quote_id: int, authorization: Optional[str] = Header(None)):
        return close(quote_id, "customer", ("requested", "quoted"), "cancelled", authorization, "Request cancelled", "{name} cancelled the request for the {event}.")
