"""Tips. After a service is done the customer can say thanks: the amount moves from their wallet to the provider's wallet
(no commission), with a note ("for Amaka, the braider") and, for businesses with staff, an optional staff member.
Works for bookings and for paid event/custom jobs. Needs migrations/phase98_tips.sql."""
from __future__ import annotations

import logging
import threading
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger(__name__)

MIN_TIP = 100.0
MAX_TIP = 500_000.0


class TipBody(BaseModel):
    booking_id: Optional[int] = None
    quote_id: Optional[int] = None
    amount: float = Field(..., gt=0, le=MAX_TIP)
    note: Optional[str] = Field(default=None, max_length=200)
    staff_id: Optional[int] = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def register_tip_routes(api_router: APIRouter, supabase: Any) -> None:
    def me(authorization: Optional[str]) -> dict:
        auth_id = _current_auth_id(authorization)
        rows = supabase.table("users").select("id, auth_id, name").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="User not found")
        return rows[0]

    def notify(auth_id: str, title: str, message: str, meta: Optional[dict] = None) -> None:
        def run():
            try:
                from push_and_public import notify_user_sync
                notify_user_sync(auth_id, "tip", title, message, meta or {})
            except Exception as exc:  # noqa: BLE001
                logger.warning("tip notification failed: %s", exc)
        threading.Thread(target=run, daemon=True).start()

    def provider_name(auth_id: str) -> str:
        try:
            st = supabase.table("stylists").select("business_name, name").eq("auth_id", auth_id).limit(1).execute().data or []
            if st and (st[0].get("business_name") or st[0].get("name")):
                return st[0].get("business_name") or st[0].get("name")
            us = supabase.table("users").select("name").eq("auth_id", auth_id).limit(1).execute().data or []
            return (us[0].get("name") if us else None) or "your provider"
        except Exception:  # noqa: BLE001
            return "your provider"

    def staff_for(provider_auth: str) -> list:
        try:
            return supabase.table("staff").select("id, name, role").eq("business_auth_id", provider_auth).eq("is_active", True).order("display_order").execute().data or []
        except Exception:  # noqa: BLE001
            return []

    def target(u: dict, booking_id: Optional[int], quote_id: Optional[int]) -> dict:
        """Who gets the tip and whether this customer may tip for it. Raises with a friendly reason if not."""
        if bool(booking_id) == bool(quote_id):
            raise HTTPException(status_code=422, detail="Tip a booking or a job")
        if booking_id:
            rows = supabase.table("bookings").select("*").eq("id", booking_id).limit(1).execute().data or []
            if not rows or rows[0].get("customer_auth_id") != u["auth_id"]:
                raise HTTPException(status_code=403, detail="You can only tip for your own bookings")
            b = rows[0]
            if b.get("status") != "completed":
                raise HTTPException(status_code=409, detail="You can tip once the service is completed")
            return {"provider_auth_id": b["provider_id"], "assigned_staff_id": b.get("staff_id"), "booking_id": booking_id, "quote_id": None}
        rows = supabase.table("event_quotes").select("*").eq("id", quote_id).limit(1).execute().data or []
        if not rows or rows[0].get("customer_auth_id") != u["auth_id"]:
            raise HTTPException(status_code=403, detail="You can only tip for your own jobs")
        q = rows[0]
        done = bool(q.get("delivered_at"))
        if not done:
            paid = supabase.table("event_quote_payments").select("id").eq("quote_id", quote_id).eq("status", "released").limit(1).execute().data or []
            done = bool(paid)
        if not done:
            raise HTTPException(status_code=409, detail="You can tip once the job is delivered")
        return {"provider_auth_id": q["provider_auth_id"], "assigned_staff_id": None, "booking_id": None, "quote_id": quote_id}

    @api_router.get("/tips/info")
    def tip_info(booking_id: Optional[int] = None, quote_id: Optional[int] = None, authorization: Optional[str] = Header(None)):
        """What the tip sheet needs: who is tipped, the staff list, and whether a tip was already sent."""
        u = me(authorization)
        try:
            t = target(u, booking_id, quote_id)
        except HTTPException as e:
            return {"eligible": False, "reason": e.detail}
        col, val = ("booking_id", booking_id) if booking_id else ("quote_id", quote_id)
        try:
            done = supabase.table("tips").select("amount, note, staff_name, created_at").eq(col, val).neq("status", "failed").limit(1).execute().data or []
        except Exception:  # noqa: BLE001
            done = []
        return {"eligible": not done, "reason": "You already sent a tip. Thank you!" if done else None, "already": done[0] if done else None,
                "provider_name": provider_name(t["provider_auth_id"]), "staff": staff_for(t["provider_auth_id"]), "assigned_staff_id": t["assigned_staff_id"],
                "min": MIN_TIP, "max": MAX_TIP}

    def adjust_wallet(auth_id: str, delta: float) -> float:
        """Adds delta to the wallet balance with a compare-and-set, retried if another payment lands at the same moment. Returns the new balance."""
        for _ in range(4):
            w = supabase.table("wallets").select("id, balance").eq("user_auth_id", auth_id).limit(1).execute().data or []
            if not w:
                if delta < 0:
                    raise HTTPException(status_code=402, detail="Your wallet balance is too low. Top up your wallet to send a tip.")
                supabase.table("wallets").insert({"user_auth_id": auth_id, "balance": delta, "escrow_balance": 0}).execute()
                return delta
            old = float(w[0].get("balance") or 0)
            new = round(old + delta, 2)
            if new < 0:
                raise HTTPException(status_code=402, detail="Your wallet balance is too low. Top up your wallet to send a tip.")
            hit = supabase.table("wallets").update({"balance": new}).eq("id", w[0]["id"]).eq("balance", w[0].get("balance")).execute().data
            if hit:
                return new
        raise HTTPException(status_code=409, detail="Your wallet was busy. Please try again.")

    def log_tx(auth_id: str, kind: str, amount: float, ref: str, desc: str) -> None:
        try:
            supabase.table("wallet_transactions").insert({"user_auth_id": auth_id, "auth_id": auth_id, "type": kind, "direction": kind, "amount": amount,
                                                          "reference": ref, "description": desc, "status": "completed", "created_at": _now()}).execute()
        except Exception as exc:  # noqa: BLE001
            logger.error("tip wallet history row failed (balance was updated): %s", exc)

    @api_router.post("/tips", status_code=201)
    def send_tip(body: TipBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        if body.amount < MIN_TIP:
            raise HTTPException(status_code=422, detail=f"The smallest tip is ₦{MIN_TIP:,.0f}")
        t = target(u, body.booking_id, body.quote_id)
        note = (body.note or "").strip() or None
        if note:
            from contact_guard import enforce_no_contact_sharing
            enforce_no_contact_sharing(note)
        staff_name = None
        if body.staff_id:
            match = [s for s in staff_for(t["provider_auth_id"]) if s["id"] == body.staff_id]
            if not match:
                raise HTTPException(status_code=422, detail="That staff member was not found")
            staff_name = match[0]["name"]
        amount = round(float(body.amount), 2)
        row = {"customer_auth_id": u["auth_id"], "customer_name": u.get("name"), "provider_auth_id": t["provider_auth_id"], "booking_id": t["booking_id"], "quote_id": t["quote_id"],
               "amount": amount, "note": note, "staff_id": body.staff_id, "staff_name": staff_name, "status": "pending"}
        try:
            tip = supabase.table("tips").insert(row).execute().data[0]
        except Exception as exc:  # noqa: BLE001
            if "tips_one_per" in str(exc) or "duplicate" in str(exc).lower():
                raise HTTPException(status_code=409, detail="You already sent a tip for this. Thank you!")
            raise HTTPException(status_code=503, detail=f"Needs the latest database update (phase98): {exc}")
        try:
            adjust_wallet(u["auth_id"], -amount)  # fails first if the balance is too low
        except HTTPException:
            supabase.table("tips").update({"status": "failed"}).eq("id", tip["id"]).execute()
            raise
        try:
            adjust_wallet(t["provider_auth_id"], amount)
        except Exception as exc:  # noqa: BLE001
            logger.error("tip %s: provider credit failed, refunding customer: %s", tip["id"], exc)
            try:
                adjust_wallet(u["auth_id"], amount)
            finally:
                supabase.table("tips").update({"status": "failed"}).eq("id", tip["id"]).execute()
            raise HTTPException(status_code=500, detail="The tip could not be sent and you were not charged.")
        supabase.table("tips").update({"status": "paid"}).eq("id", tip["id"]).execute()
        who = f" for {staff_name}" if staff_name else ""
        log_tx(u["auth_id"], "debit", amount, f"tip_{tip['id']}_out", f"Tip to {provider_name(t['provider_auth_id'])}{who}")
        log_tx(t["provider_auth_id"], "credit", amount, f"tip_{tip['id']}_in", f"Tip from {u.get('name') or 'a customer'}{who}" + (f": {note}" if note else ""))
        notify(t["provider_auth_id"], f"You received a ₦{amount:,.0f} tip", f"{u.get('name') or 'A customer'} sent you a tip{who}." + (f' "{note}"' if note else ""),
               {"tip_id": tip["id"], "booking_id": t["booking_id"], "quote_id": t["quote_id"]})
        return {**tip, "status": "paid"}

    @api_router.get("/tips/received")
    def tips_received(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        try:
            rows = supabase.table("tips").select("*").eq("provider_auth_id", u["auth_id"]).eq("status", "paid").order("id", desc=True).limit(200).execute().data or []
        except Exception:  # noqa: BLE001
            return {"total": 0, "tips": []}
        return {"total": round(sum(float(r["amount"]) for r in rows), 2), "tips": rows}

    @api_router.get("/tips/sent")
    def tips_sent(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        try:
            rows = supabase.table("tips").select("*").eq("customer_auth_id", u["auth_id"]).eq("status", "paid").order("id", desc=True).limit(100).execute().data or []
        except Exception:  # noqa: BLE001
            return []
        return rows
