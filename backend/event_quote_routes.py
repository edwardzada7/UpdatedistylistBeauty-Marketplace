"""Event planner quote requests: a customer describes an event, the planner replies with a price, the customer accepts.
Accepting creates payment milestones (deposit, balance). The customer pays each one with Paystack; iStylist holds the money
(status 'paid') until the customer releases it to the planner or an admin releases/refunds it. The platform commission is
taken when money is released. Needs migrations/phase88_event_quotes.sql and phase89_event_payments.sql."""
import logging
import os
import threading
import uuid
from datetime import date, datetime, timezone
from typing import Any, Optional

import requests
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id, _admin_key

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


def _auto_release_days() -> tuple:
    """(days after the planner marks it delivered, days after the event date if never marked). Env-tunable."""
    def _i(name: str, default: int) -> int:
        try:
            return max(1, int(os.environ.get(name, default)))
        except ValueError:
            return default
    return _i("EVENT_AUTO_RELEASE_DAYS", 3), _i("EVENT_AUTO_RELEASE_NO_DELIVERY_DAYS", 7)


def _parse_ts(v: Any) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def auto_release_at(q: dict) -> Optional[str]:
    """When held money is released on its own: N days after delivery, or M days after the event date. None if held back."""
    if q.get("status") != "accepted" or q.get("disputed_at"):
        return None
    after_delivery, after_event = _auto_release_days()
    from datetime import timedelta
    delivered = _parse_ts(q.get("delivered_at"))
    if delivered:
        return (delivered + timedelta(days=after_delivery)).isoformat()
    if q.get("event_date"):
        try:
            ev = datetime.fromisoformat(str(q["event_date"])).replace(tzinfo=timezone.utc)
            return (ev + timedelta(days=1 + after_event)).isoformat()
        except ValueError:
            return None
    return None


class DeliverBody(BaseModel):
    note: Optional[str] = Field(default=None, max_length=500)


class DisputeBody(BaseModel):
    note: str = Field(..., min_length=3, max_length=1000)


_RUN_AUTO_RELEASE = None


def run_event_auto_release() -> int:
    """Entry point for the scheduler (no-op until the routes are registered)."""
    return _RUN_AUTO_RELEASE() if _RUN_AUTO_RELEASE else 0


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class PayBody(BaseModel):
    email: str = Field(..., min_length=3, max_length=200)
    redirect_url: Optional[str] = None


def register_event_quote_routes(api_router: APIRouter, supabase: Any, commission_pct_fn: Any = None, fee_settings_fn: Any = None) -> None:
    def commission_pct() -> float:
        """Events can have their own platform fee: set EVENT_COMMISSION_PERCENT. Otherwise the shop commission applies."""
        raw = os.environ.get("EVENT_COMMISSION_PERCENT")
        if raw not in (None, ""):
            try:
                return max(0.0, min(100.0, float(raw)))
            except ValueError:
                pass
        try:
            return float(commission_pct_fn() or 0) if commission_pct_fn else 0.0
        except Exception:  # noqa: BLE001
            return 0.0

    def me(authorization: Optional[str]) -> dict:
        auth_id = _current_auth_id(authorization)
        rows = supabase.table("users").select("id, auth_id, name, role").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="User not found")
        return rows[0]

    def notify(auth_id: str, title: str, message: str, meta: Optional[dict] = None) -> None:
        # Saved WITH the quote id so tapping the notification can open that quote (the old insert dropped it).
        def run():
            try:
                from push_and_public import notify_user_sync
                notify_user_sync(auth_id, "event_quote", title, message, {"quote_id": (meta or {}).get("quote_id"), **(meta or {})})
            except Exception as exc:  # noqa: BLE001
                logger.warning("quote notification failed: %s", exc)
        threading.Thread(target=run, daemon=True).start()

    def get_row(quote_id: int) -> dict:
        rows = supabase.table("event_quotes").select("*").eq("id", quote_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Request not found")
        return rows[0]

    def has_payout_account(auth_id: str) -> bool:
        try:
            return bool(supabase.table("payout_accounts").select("auth_id").eq("auth_id", auth_id).limit(1).execute().data)
        except Exception as exc:  # noqa: BLE001  (never block a provider because of a lookup error)
            logger.warning("payout account lookup failed: %s", exc)
            return True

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
        return [{**r, "provider_name": nm.get(r["provider_auth_id"]), "auto_release_at": auto_release_at(r)} for r in rows]

    @api_router.get("/event-quotes/provider")
    def provider_inbox(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        rows = supabase.table("event_quotes").select("*").eq("provider_auth_id", u["auth_id"]).order("created_at", desc=True).limit(200).execute().data or []
        return [{**r, "auto_release_at": auto_release_at(r)} for r in rows]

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
        if not has_payout_account(u["auth_id"]):
            raise HTTPException(status_code=409, detail="Add your payout account details first (Wallet > Payout account). Clients are paid out to that account.")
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

    def make_milestones(q: dict) -> None:
        total = float(q.get("quote_amount") or 0)
        pct = int(q.get("deposit_percent") or 0)
        if total <= 0:
            return
        rows = []
        if 0 < pct < 100:
            dep = round(total * pct / 100.0, 2)
            rows = [{"quote_id": q["id"], "label": "Deposit", "amount": dep}, {"quote_id": q["id"], "label": "Balance", "amount": round(total - dep, 2)}]
        else:
            rows = [{"quote_id": q["id"], "label": "Full payment", "amount": total}]
        try:
            supabase.table("event_quote_payments").upsert(rows, on_conflict="quote_id,label", ignore_duplicates=True).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("could not create event milestones (run phase89_event_payments.sql): %s", exc)

    @api_router.post("/event-quotes/from-custom/{application_id}")
    def book_custom_offer(application_id: int, authorization: Optional[str] = Header(None)):
        """Customer pays for an accepted custom-request offer. It becomes a job with the normal payment steps:
        deposit (credited to the provider at once) then balance (held until delivery), or one full payment for small jobs."""
        u = me(authorization)
        apps = supabase.table("custom_request_applications").select("*").eq("id", application_id).limit(1).execute().data or []
        if not apps:
            raise HTTPException(status_code=404, detail="Offer not found")
        a = apps[0]
        reqs = supabase.table("custom_requests").select("*").eq("id", a["request_id"]).limit(1).execute().data or []
        if not reqs or reqs[0]["customer_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        r = reqs[0]
        if a["status"] != "accepted":
            raise HTTPException(status_code=409, detail="Accept the offer first")
        if a.get("quote_id"):
            return get_row(a["quote_id"])
        if not has_payout_account(a["provider_auth_id"]):
            raise HTTPException(status_code=409, detail="This provider has not added payout details yet. Ask them to add them, then try again.")
        price = float(a["price"])
        try:
            pct = int(os.environ.get("CUSTOM_JOB_DEPOSIT_PERCENT", "30"))
        except ValueError:
            pct = 30
        if price < 10000:
            pct = 0  # small jobs are one full payment
        row = {"customer_auth_id": u["auth_id"], "customer_name": u.get("name"), "provider_auth_id": a["provider_auth_id"], "provider_user_id": a.get("provider_user_id"),
               "event_type": (r.get("service_name") or r["title"])[:60], "event_date": r.get("needed_by"), "venue": ", ".join(x for x in (r.get("address"), r.get("area")) if x) or None, "budget": r.get("budget"),
               "notes": (r["title"] + (": " + r["details"] if r.get("details") else ""))[:1500], "status": "accepted", "quote_amount": price, "deposit_percent": pct or None,
               "quote_note": a.get("message"), "quoted_at": _now(), "responded_at": _now(), "source": "custom_request", "custom_request_id": r["id"], "custom_application_id": a["id"]}
        try:
            created = supabase.table("event_quotes").insert(row).execute().data[0]
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=503, detail=f"Needs the latest database update (phase96): {exc}")
        make_milestones(created)
        try:
            supabase.table("custom_request_applications").update({"quote_id": created["id"]}).eq("id", a["id"]).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("could not link offer %s to job %s: %s", a["id"], created["id"], exc)
        notify(a["provider_auth_id"], "Job confirmed, awaiting payment", f"{u.get('name') or 'The customer'} confirmed \"{r['title'][:60]}\" at ₦{price:,.0f}. You are notified when they pay.", {"quote_id": created["id"]})
        return created

    @api_router.post("/event-quotes/{quote_id}/accept")
    def accept(quote_id: int, authorization: Optional[str] = Header(None)):
        row = close(quote_id, "customer", ("quoted",), "accepted", authorization, "Quote accepted", "{name} accepted your quote for the {event}. The payment steps are now on the request.")
        make_milestones(row)
        # Tell the planner if that day already has bookings, so they can sort it out before the event.
        try:
            if row.get("event_date"):
                clash = supabase.table("bookings").select("id").eq("provider_id", row["provider_auth_id"]).eq("booking_date", row["event_date"]).in_("status", ["pending", "confirmed"]).execute().data or []
                if clash:
                    notify(row["provider_auth_id"], "Clash with an existing booking",
                           f"You already have {len(clash)} booking(s) on {row['event_date']}, the date of this {row['event_type'].lower()}. Once the client pays, no new bookings are accepted that day, but existing ones stay.", {"quote_id": quote_id})
        except Exception as exc:  # noqa: BLE001
            logger.warning("event clash check failed: %s", exc)
        return row

    # ---------------- payments ----------------
    def paystack_headers() -> Optional[dict]:
        key = os.environ.get("PAYSTACK_SECRET_KEY")
        return {"Authorization": f"Bearer {key}", "Content-Type": "application/json"} if key else None

    def pay_row(pid: int) -> dict:
        rows = supabase.table("event_quote_payments").select("*").eq("id", pid).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Payment not found")
        return rows[0]

    @api_router.get("/event-quotes/{quote_id}/payments")
    def quote_payments(quote_id: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        q = get_row(quote_id)
        if u["auth_id"] not in (q["customer_auth_id"], q["provider_auth_id"]):
            raise HTTPException(status_code=403, detail="Not your request")
        try:
            rows = supabase.table("event_quote_payments").select("*").eq("quote_id", quote_id).order("id").execute().data or []
        except Exception:  # noqa: BLE001
            return []
        if q["status"] == "accepted" and not rows and u["auth_id"] == q["customer_auth_id"]:
            make_milestones(q)  # accepted before payments existed
            rows = supabase.table("event_quote_payments").select("*").eq("quote_id", quote_id).order("id").execute().data or []
        pct = commission_pct()
        return [{**{k: r.get(k) for k in ("id", "quote_id", "label", "amount", "status", "paid_at", "released_at")}, "commission_percent": pct} for r in rows]

    @api_router.post("/event-quotes/payments/{pid}/pay")
    def pay_init(pid: int, body: PayBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        p = pay_row(pid)
        q = get_row(p["quote_id"])
        if q["customer_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        if q["status"] != "accepted" or p["status"] != "due":
            raise HTTPException(status_code=409, detail="This payment cannot be made now")
        if p["label"] == "Balance":
            dep = supabase.table("event_quote_payments").select("status").eq("quote_id", q["id"]).eq("label", "Deposit").limit(1).execute().data or []
            if dep and dep[0]["status"] == "due":
                raise HTTPException(status_code=409, detail="Pay the deposit first")
        headers = paystack_headers()
        if not headers:
            raise HTTPException(status_code=503, detail="Payment gateway not configured")
        reference = f"istylist_evtpay_{uuid.uuid4().hex[:14]}"
        amount = float(p["amount"])  # always the server amount, never one sent by the app
        payload = {"email": body.email, "amount": int(round(amount * 100)), "reference": reference,
                   "metadata": {"purpose": "event_milestone", "payment_id": pid, "quote_id": q["id"]}}
        if body.redirect_url:
            payload["callback_url"] = body.redirect_url
        res = requests.post("https://api.paystack.co/transaction/initialize", json=payload, headers=headers, timeout=30)
        data = res.json() if res.content else {}
        if res.status_code != 200 or not data.get("status"):
            logger.error("event payment init failed: %s", res.text[:300])
            raise HTTPException(status_code=502, detail="Could not start the payment")
        supabase.table("event_quote_payments").update({"reference": reference}).eq("id", pid).execute()
        return {"authorization_url": data["data"].get("authorization_url"), "reference": reference, "amount": amount}

    @api_router.post("/event-quotes/payments/{pid}/verify")
    def pay_verify(pid: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        p = pay_row(pid)
        q = get_row(p["quote_id"])
        if q["customer_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        if p["status"] != "due":
            return {"status": p["status"], "message": "Already processed"}
        if not p.get("reference"):
            return {"status": "due", "message": "No payment started yet"}
        headers = paystack_headers()
        if not headers:
            raise HTTPException(status_code=503, detail="Payment gateway not configured")
        res = requests.get(f"https://api.paystack.co/transaction/verify/{p['reference']}", headers=headers, timeout=30)
        if res.status_code != 200:
            raise HTTPException(status_code=502, detail="Could not verify the payment")
        tx = (res.json() or {}).get("data") or {}
        if tx.get("status") != "success":
            return {"status": "due", "message": f"Payment {tx.get('status') or 'not completed'}"}
        if abs(float(tx.get("amount", 0)) / 100 - float(p["amount"])) > 0.01:
            raise HTTPException(status_code=400, detail="Paid amount does not match this payment")
        claimed = (supabase.table("event_quote_payments").update({"status": "paid", "processed": True, "paid_at": _now()})
                   .eq("id", pid).eq("status", "due").eq("processed", False).execute().data)
        if not claimed:
            return {"status": "paid", "message": "Already processed"}
        if p["label"] == "Deposit":
            # The deposit is for the planner's upfront costs, so it is credited at once (less commission). Only the balance is held.
            try:
                out = release_payment(pid, "deposit")
                notify(q["provider_auth_id"], "Deposit paid", f"The client paid the deposit for the {q['event_type'].lower()}. ₦{out['net']:,.0f} was added to your wallet (less commission). The balance is held until the event is delivered."
                       + (f" {q['event_date']} is now blocked for new bookings." if q.get("event_date") else ""), {"quote_id": q["id"]})
                return {"status": "released", "message": "Deposit paid. The planner has been credited."}
            except Exception as exc:  # noqa: BLE001  (stays held; admin can settle it)
                logger.warning("deposit %s could not be credited straight away: %s", pid, exc)
        try:
            from admin_alerts_routes import add_admin_alert
            add_admin_alert(supabase, "event_payment", "Event payment held", f"₦{float(p['amount']):,.0f} {p['label'].lower()} for a {q['event_type'].lower()} is waiting for release.", "/admin/event-payments")
        except Exception:  # noqa: BLE001
            pass
        blocked_note = f" {q['event_date']} is now blocked for new bookings." if q.get("event_date") else ""
        notify(q["provider_auth_id"], f"{p['label']} paid", f"₦{float(p['amount']):,.0f} {p['label'].lower()} for the {q['event_type'].lower()} is held by iStylist and is released to you when the client confirms.{blocked_note}", {"quote_id": q["id"]})
        return {"status": "paid", "message": "Payment received and held safely"}

    def release_payment(pid: int, by: str) -> dict:
        p = pay_row(pid)
        q = get_row(p["quote_id"])
        claimed = (supabase.table("event_quote_payments").update({"status": "released", "released_at": _now()})
                   .eq("id", pid).eq("status", "paid").execute().data)
        if not claimed:
            raise HTTPException(status_code=409, detail="Only a paid, unreleased payment can be released")
        try:
            pct = commission_pct()
            amount = float(p["amount"])
            try:
                fs = fee_settings_fn() if fee_settings_fn else {}
            except Exception:  # noqa: BLE001
                fs = {}
            from vat_fees import compute_fee
            split = compute_fee(amount, pct, fs)  # VAT, when switched on, applies to iStylist's fee only
            fee, vat, net = split["fee"], split["vat"], split["provider_net"]
            prov = q["provider_auth_id"]
            w = supabase.table("wallets").select("*").eq("user_auth_id", prov).limit(1).execute().data or []
            if w:
                supabase.table("wallets").update({"balance": float(w[0].get("balance") or 0) + net}).eq("id", w[0]["id"]).execute()
            else:
                supabase.table("wallets").insert({"user_auth_id": prov, "balance": net, "escrow_balance": 0}).execute()
            supabase.table("event_quote_payments").update({"commission": fee}).eq("id", pid).execute()
            if vat:
                try:  # separate update so a missing column (phase99 not run yet) never breaks the payout
                    supabase.table("event_quote_payments").update({"vat": vat}).eq("id", pid).execute()
                except Exception as vat_err:  # noqa: BLE001
                    logger.warning("event payment %s: could not record VAT: %s", pid, vat_err)
            try:
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": prov, "auth_id": prov, "type": "credit", "direction": "credit", "amount": net,
                    "reference": f"evtpay_release_{pid}", "description": f"{p['label']} for {q['event_type']} released" + (f" (after ₦{fee:,.2f} fee" + (f" + ₦{vat:,.2f} VAT on the fee" if vat and split["vat_mode"] == "added" else (" incl. VAT" if vat else "")) + ")" if fee > 0 else ""),
                    "status": "completed", "created_at": _now()}).execute()
            except Exception as tx_err:  # noqa: BLE001
                logger.error("event payment %s: wallet history row failed (balance was credited): %s", pid, tx_err)
        except Exception as exc:  # noqa: BLE001
            supabase.table("event_quote_payments").update({"status": "paid", "released_at": None}).eq("id", pid).execute()
            logger.error("event payment %s release failed: %s", pid, exc)
            raise HTTPException(status_code=500, detail="Could not release the payment. Nothing was changed.")
        notify(q["provider_auth_id"], "Payment released", f"₦{net:,.0f} was added to your wallet for the {q['event_type'].lower()} ({p['label'].lower()}).", {"quote_id": q["id"]})
        return {"status": "released", "net": net, "commission": fee, "vat": vat, "by": by}

    @api_router.post("/event-quotes/payments/{pid}/release")
    def customer_release(pid: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        p = pay_row(pid)
        q = get_row(p["quote_id"])
        if q["customer_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Only the client can release this payment")
        return release_payment(pid, "customer")

    @api_router.get("/admin/event-payments", dependencies=[Depends(_admin_key)])
    def admin_list(status: Optional[str] = Query(None)):
        qy = supabase.table("event_quote_payments").select("*").order("id", desc=True).limit(200)
        if status:
            qy = qy.eq("status", status)
        rows = qy.execute().data or []
        qs = {q["id"]: q for q in (supabase.table("event_quotes").select("*").in_("id", list({r["quote_id"] for r in rows})).execute().data or [])} if rows else {}
        nm = names(list(qs.values()), "customer_auth_id")
        nm.update(names(list(qs.values()), "provider_auth_id"))
        return [{**r, "event_type": (qs.get(r["quote_id"]) or {}).get("event_type"), "event_date": (qs.get(r["quote_id"]) or {}).get("event_date"),
                 "customer": nm.get((qs.get(r["quote_id"]) or {}).get("customer_auth_id")), "planner": nm.get((qs.get(r["quote_id"]) or {}).get("provider_auth_id"))} for r in rows]

    def settle_groups(provider_auth_id: Optional[str] = None) -> list:
        """Held payments that are safe to pay out: accepted, not disputed, and the event is delivered or its date has passed."""
        today = date.today().isoformat()
        held = supabase.table("event_quote_payments").select("*").eq("status", "paid").limit(1000).execute().data or []
        if not held:
            return []
        qs = {q["id"]: q for q in (supabase.table("event_quotes").select("*").in_("id", list({r["quote_id"] for r in held})).execute().data or [])}
        disputed_by: dict = {}
        for q in qs.values():
            if q.get("disputed_at"):
                disputed_by[q["provider_auth_id"]] = disputed_by.get(q["provider_auth_id"], 0) + 1
        groups: dict = {}
        for r in held:
            q = qs.get(r["quote_id"])
            if not q or q["status"] != "accepted" or q.get("disputed_at"):
                continue
            if provider_auth_id and q["provider_auth_id"] != provider_auth_id:
                continue
            ended = bool(q.get("delivered_at")) or (bool(q.get("event_date")) and str(q["event_date"]) < today)
            if not ended:
                continue
            g = groups.setdefault(q["provider_auth_id"], {"provider_auth_id": q["provider_auth_id"], "payments": [], "total": 0.0})
            g["payments"].append({"id": r["id"], "quote_id": q["id"], "label": r["label"], "amount": float(r["amount"]), "event_type": q["event_type"], "event_date": q.get("event_date"),
                                  "delivered_at": q.get("delivered_at"), "reason": "Marked delivered" if q.get("delivered_at") else "Event date passed"})
            g["total"] += float(r["amount"])
        out = list(groups.values())
        if not out:
            return []
        ids = [g["provider_auth_id"] for g in out]
        nm = names([{"x": i} for i in ids], "x")
        try:
            kyc = {k["user_auth_id"]: k["status"] for k in (supabase.table("kyc_submissions").select("user_auth_id, status").in_("user_auth_id", ids).execute().data or [])}
        except Exception:  # noqa: BLE001
            kyc = {}
        try:
            acct = {a["auth_id"]: a for a in (supabase.table("payout_accounts").select("auth_id, bank_name, account_number, account_name, name_match").in_("auth_id", ids).execute().data or [])}
        except Exception:  # noqa: BLE001
            acct = {}
        for g in out:
            g["planner"] = nm.get(g["provider_auth_id"]) or "Planner"
            g["kyc_status"] = kyc.get(g["provider_auth_id"], "none")
            g["has_payout_account"] = g["provider_auth_id"] in acct
            g["payout_account"] = acct.get(g["provider_auth_id"])  # shown to admin so payouts can be made by hand
            g["other_open_disputes"] = disputed_by.get(g["provider_auth_id"], 0)
        return sorted(out, key=lambda g: -g["total"])

    @api_router.get("/admin/event-payments/ready", dependencies=[Depends(_admin_key)])
    def admin_ready():
        """Planners with held money that has no open issue, so you can settle them in one tap."""
        return settle_groups()

    class SettleBody(BaseModel):
        provider_auth_id: Optional[str] = None
        payment_ids: Optional[list] = None

    @api_router.post("/admin/event-payments/settle", dependencies=[Depends(_admin_key)])
    def admin_settle(body: SettleBody):
        """Credits the planner's wallet for every clean held payment (all of one planner's, or the chosen ids). Re-checks each one."""
        if not body.provider_auth_id and not body.payment_ids:
            raise HTTPException(status_code=400, detail="Choose a planner or payments to settle")
        want = {int(i) for i in (body.payment_ids or [])}
        released, total, failed = 0, 0.0, 0
        for g in settle_groups(body.provider_auth_id):
            for pay in g["payments"]:
                if want and pay["id"] not in want:
                    continue
                try:
                    release_payment(pay["id"], "admin")
                    released += 1
                    total += pay["amount"]
                except Exception as exc:  # noqa: BLE001
                    failed += 1
                    logger.warning("settle of payment %s failed: %s", pay["id"], exc)
        return {"released": released, "total": round(total, 2), "failed": failed}

    @api_router.post("/admin/event-payments/{pid}/release", dependencies=[Depends(_admin_key)])
    def admin_release(pid: int):
        return release_payment(pid, "admin")

    @api_router.post("/admin/event-payments/{pid}/refund", dependencies=[Depends(_admin_key)])
    def admin_refund(pid: int):
        """Marks a held payment as refunded. The bank/card refund itself is still done by hand (Paystack dashboard)."""
        p = pay_row(pid)
        claimed = (supabase.table("event_quote_payments").update({"status": "refunded", "refunded_at": _now()}).eq("id", pid).eq("status", "paid").execute().data)
        if not claimed:
            raise HTTPException(status_code=409, detail="Only a paid, unreleased payment can be refunded")
        q = get_row(p["quote_id"])
        notify(q["customer_auth_id"], "Payment refunded", f"₦{float(p['amount']):,.0f} for your {q['event_type'].lower()} will be refunded to you.", {"quote_id": q["id"]})
        return {"status": "refunded", "reference": p.get("reference"), "amount": p["amount"]}

    @api_router.post("/event-quotes/{quote_id}/delivered")
    def mark_delivered(quote_id: int, body: DeliverBody, authorization: Optional[str] = Header(None)):
        """Planner says the event is done. Tells the client to release the money, and starts the auto-release clock."""
        u = me(authorization)
        q = get_row(quote_id)
        if q["provider_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        if q["status"] != "accepted":
            raise HTTPException(status_code=409, detail="Only an accepted quote can be marked as delivered")
        if q.get("delivered_at"):
            raise HTTPException(status_code=409, detail="Already marked as delivered")
        upd = {"delivered_at": _now(), "delivery_note": (body.note or "").strip() or None, "updated_at": _now()}
        try:
            res = supabase.table("event_quotes").update(upd).eq("id", quote_id).execute()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=503, detail=f"Needs the latest database update (phase93): {exc}")
        row = res.data[0]
        days = _auto_release_days()[0]
        notify(q["customer_auth_id"], "Your event was marked as delivered",
               f"{u.get('name') or 'Your planner'} says the {q['event_type'].lower()} is done. Open the request to release the payment, or report a problem. "
               f"If you do nothing, held payments are released to the planner in {days} days.", {"quote_id": quote_id})
        return {**row, "auto_release_at": auto_release_at(row)}

    @api_router.post("/event-quotes/{quote_id}/dispute")
    def report_problem(quote_id: int, body: DisputeBody, authorization: Optional[str] = Header(None)):
        """Client reports a problem: automatic release stops and admin is alerted to step in."""
        u = me(authorization)
        q = get_row(quote_id)
        if q["customer_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        if q["status"] != "accepted":
            raise HTTPException(status_code=409, detail="Only an accepted quote can be disputed")
        try:
            res = supabase.table("event_quotes").update({"disputed_at": _now(), "dispute_note": body.note.strip(), "updated_at": _now()}).eq("id", quote_id).execute()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=503, detail=f"Needs the latest database update (phase93): {exc}")
        try:
            from admin_alerts_routes import add_admin_alert
            add_admin_alert(supabase, "event_dispute", "Event payment disputed", f"A client reported a problem with a {q['event_type'].lower()}: {body.note.strip()[:160]}", "/admin/event-payments")
        except Exception:  # noqa: BLE001
            pass
        notify(q["provider_auth_id"], "Client reported a problem", f"The client reported a problem with the {q['event_type'].lower()}. Held payments are paused while iStylist looks into it.", {"quote_id": quote_id})
        return res.data[0]

    def run_auto_release() -> int:
        """Scheduled hourly: release held event payments whose release time has passed and that nobody disputed."""
        released = 0
        try:
            quotes = supabase.table("event_quotes").select("*").eq("status", "accepted").is_("disputed_at", "null").execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("event auto-release skipped (run phase93_event_delivery.sql): %s", exc)
            return 0
        now = datetime.now(timezone.utc)
        for q in quotes:
            due = _parse_ts(auto_release_at(q))
            if not due or due > now:
                continue
            try:
                held = supabase.table("event_quote_payments").select("id").eq("quote_id", q["id"]).eq("status", "paid").execute().data or []
            except Exception:  # noqa: BLE001
                continue
            for pay in held:
                try:
                    release_payment(pay["id"], "auto")
                    released += 1
                except Exception as exc:  # noqa: BLE001
                    logger.warning("event auto-release of payment %s failed: %s", pay["id"], exc)
        if released:
            logger.info("event auto-release: released %s payment(s)", released)
        return released

    global _RUN_AUTO_RELEASE
    _RUN_AUTO_RELEASE = run_auto_release

    # ---------------- chat about one quote (its own table, not booking chat) ----------------
    CHAT_OPEN = ("requested", "quoted", "accepted")

    def chat_party(quote_id: int, authorization: Optional[str]) -> tuple:
        u = me(authorization)
        q = get_row(quote_id)
        if u["auth_id"] not in (q["customer_auth_id"], q["provider_auth_id"]):
            raise HTTPException(status_code=403, detail="Not your request")
        return u, q

    @api_router.get("/event-quotes/{quote_id}/messages")
    def list_messages(quote_id: int, after_id: int = Query(0, ge=0), authorization: Optional[str] = Header(None)):
        u, q = chat_party(quote_id, authorization)
        try:
            qy = supabase.table("event_quote_messages").select("*").eq("quote_id", quote_id).order("id").limit(500)
            if after_id:
                qy = qy.gt("id", after_id)
            rows = qy.execute().data or []
        except Exception:  # noqa: BLE001  (table not created yet)
            return {"messages": [], "open": q["status"] in CHAT_OPEN, "me": u["auth_id"]}
        unread = [r["id"] for r in rows if r["sender_auth_id"] != u["auth_id"] and not r.get("read_at")]
        if unread:
            try:
                supabase.table("event_quote_messages").update({"read_at": _now()}).in_("id", unread).execute()
            except Exception:  # noqa: BLE001
                pass
        return {"messages": rows, "open": q["status"] in CHAT_OPEN, "me": u["auth_id"]}

    @api_router.post("/event-quotes/{quote_id}/messages", status_code=201)
    def send_message(quote_id: int, body: MessageBody, authorization: Optional[str] = Header(None)):
        u, q = chat_party(quote_id, authorization)
        if q["status"] not in CHAT_OPEN:
            raise HTTPException(status_code=409, detail="This request is closed, so messages can no longer be sent")
        text = body.body.strip()
        if not text:
            raise HTTPException(status_code=422, detail="Write a message first")
        from contact_guard import enforce_no_contact_sharing
        enforce_no_contact_sharing(text)  # same no phone/email/social/link rule as booking chat
        try:
            res = supabase.table("event_quote_messages").insert({"quote_id": quote_id, "sender_auth_id": u["auth_id"], "body": text, "created_at": _now()}).execute()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=503, detail=f"Needs the latest database update (phase94): {exc}")
        other = q["provider_auth_id"] if u["auth_id"] == q["customer_auth_id"] else q["customer_auth_id"]
        notify(other, f"New message about the {q['event_type'].lower()}", f"{u.get('name') or 'Someone'}: {text[:120]}", {"quote_id": quote_id, "chat": True})
        return res.data[0]

    @api_router.get("/event-quotes/messages/unread")
    def unread_counts(authorization: Optional[str] = Header(None)):
        """{quote_id: unread messages} for the signed-in person, so the lists can show a badge."""
        u = me(authorization)
        try:
            mine = supabase.table("event_quotes").select("id").or_(f"customer_auth_id.eq.{u['auth_id']},provider_auth_id.eq.{u['auth_id']}").execute().data or []
            ids = [m["id"] for m in mine]
            if not ids:
                return {}
            rows = supabase.table("event_quote_messages").select("quote_id").in_("quote_id", ids).is_("read_at", "null").neq("sender_auth_id", u["auth_id"]).execute().data or []
        except Exception:  # noqa: BLE001
            return {}
        out: dict = {}
        for r in rows:
            out[str(r["quote_id"])] = out.get(str(r["quote_id"]), 0) + 1
        return out

    @api_router.post("/event-quotes/{quote_id}/decline")
    def decline(quote_id: int, who: str = "customer", authorization: Optional[str] = Header(None)):
        if who == "provider":
            return close(quote_id, "provider", ("requested", "quoted"), "declined", authorization, "Request declined", "{name} cannot take your {event}.")
        return close(quote_id, "customer", ("quoted",), "declined", authorization, "Quote declined", "{name} declined your quote for the {event}.")

    @api_router.post("/event-quotes/{quote_id}/cancel")
    def cancel(quote_id: int, authorization: Optional[str] = Header(None)):
        return close(quote_id, "customer", ("requested", "quoted"), "cancelled", authorization, "Request cancelled", "{name} cancelled the request for the {event}.")
