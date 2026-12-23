"""Platform fee + VAT maths, and the fee breakdown endpoints.

VAT only ever applies to iStylist's own fee (the commission), never to the provider's price.
  inclusive: the commission already contains VAT. The provider still gets price - commission; iStylist keeps commission - VAT.
  added:     VAT is charged on top of the commission and taken from the provider as well: price - commission - VAT.
Switched off (the default) everything works exactly as before."""
from __future__ import annotations

import logging
import os
from datetime import datetime
from typing import Any, Callable, Optional

from fastapi import APIRouter, Header, HTTPException, Query

logger = logging.getLogger(__name__)


def compute_fee(amount: float, commission_pct: float, settings: dict) -> dict:
    amount = float(amount or 0)
    fee = round(amount * commission_pct / 100.0, 2) if commission_pct and commission_pct > 0 else 0.0
    vat, mode, rate = 0.0, "inclusive" if settings.get("vat_mode") != "added" else "added", float(settings.get("vat_percentage") or 0)
    if settings.get("vat_enabled") and fee > 0 and rate > 0:
        r = rate / 100.0
        vat = round(fee * r, 2) if mode == "added" else round(fee * r / (1 + r), 2)
    taken = fee + (vat if mode == "added" else 0.0)
    return {"amount": round(amount, 2), "commission_percent": commission_pct or 0.0, "fee": fee, "vat": vat, "vat_mode": mode,
            "vat_percent": rate if vat else 0.0, "provider_net": round(max(0.0, amount - taken), 2),
            "platform_net": round(fee - (vat if mode == "inclusive" else 0.0), 2)}


def register_fee_routes(api_router: APIRouter, supabase: Any, load_settings: Callable[[], dict], current_auth_id: Callable[[Optional[str]], str]) -> None:
    def admin_ok(key: Optional[str]) -> None:
        if not key or key != os.environ.get("ADMIN_DASH_KEY", ""):
            raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    def event_pct(s: dict) -> float:
        raw = os.environ.get("EVENT_COMMISSION_PERCENT")
        if raw not in (None, ""):
            try:
                return float(raw)
            except ValueError:
                pass
        return max(0.0, min(100.0, float(s.get("booking_commission_percentage") or 0)))

    @api_router.get("/fees/settings")
    def fee_settings():
        s = load_settings()
        return {"booking_commission_percentage": float(s.get("booking_commission_percentage") or 0), "event_commission_percentage": event_pct(s),
                "vat_enabled": bool(s.get("vat_enabled")), "vat_percentage": float(s.get("vat_percentage") or 0), "vat_mode": s.get("vat_mode") or "inclusive"}

    @api_router.get("/fees/preview")
    def fee_preview(amount: float = Query(..., gt=0, le=1_000_000_000), kind: str = Query("booking")):
        """What a provider receives from a price after iStylist's fee (and VAT on that fee, when switched on)."""
        s = load_settings()
        pct = event_pct(s) if kind in ("event", "job") else float(s.get("booking_commission_percentage") or 0)
        return compute_fee(amount, pct, s)

    @api_router.get("/fees/my-statement")
    def my_statement(month: Optional[str] = Query(None, description="YYYY-MM, default this month"), authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        month = month or datetime.utcnow().strftime("%Y-%m")
        try:
            datetime.strptime(month, "%Y-%m")
        except ValueError:
            raise HTTPException(status_code=422, detail="Use month as YYYY-MM")
        lines: list = []
        try:
            bks = (supabase.table("bookings").select("id, booking_date, platform_fee_amount, platform_fee_percentage, vat_amount, vat_mode, gross_amount")
                   .eq("provider_id", auth_id).eq("status", "completed").gte("booking_date", f"{month}-01").lt("booking_date", _next_month(month)).limit(1000).execute().data or [])
        except Exception:  # noqa: BLE001  (vat columns not migrated yet: fall back)
            bks = (supabase.table("bookings").select("id, booking_date, platform_fee_amount, platform_fee_percentage")
                   .eq("provider_id", auth_id).eq("status", "completed").gte("booking_date", f"{month}-01").lt("booking_date", _next_month(month)).limit(1000).execute().data or [])
        seen_bookings: set = set()
        # What the provider was actually paid is in the wallet: use it so a completed booking is never left out
        # (older bookings may lack the fee/gross columns, and a booking is paid on the day it completed, not the booking date).
        wallet_credits: dict = {}
        try:
            for col in ("user_auth_id", "auth_id"):
                try:
                    wrows = (supabase.table("wallet_transactions").select("booking_id, amount, created_at, description").eq(col, auth_id).eq("direction", "credit")
                             .gte("created_at", f"{month}-01").lt("created_at", _next_month(month)).limit(2000).execute().data or [])
                except Exception:  # noqa: BLE001
                    continue
                for w in wrows:
                    if w.get("booking_id") and "refund" not in str(w.get("description") or "").lower():
                        wallet_credits.setdefault(w["booking_id"], {"amount": 0.0, "date": str(w.get("created_at") or "")[:10]})
                        wallet_credits[w["booking_id"]]["amount"] += float(w.get("amount") or 0)
                if wallet_credits:
                    break
        except Exception as exc:  # noqa: BLE001
            logger.warning("statement: wallet credits skipped: %s", exc)
        if wallet_credits:
            try:
                fb = {b["id"]: b for b in (supabase.table("bookings").select("id, platform_fee_amount, vat_amount, vat_mode, status").in_("id", list(wallet_credits)).eq("provider_id", auth_id).execute().data or [])}
            except Exception:  # noqa: BLE001
                fb = {}
            for bid, w in wallet_credits.items():
                b = fb.get(bid)
                if not b or b.get("status") != "completed" or w["amount"] <= 0:
                    continue
                fee, vat = float(b.get("platform_fee_amount") or 0), float(b.get("vat_amount") or 0)
                net = round(w["amount"], 2)
                gross = round(net + fee + (vat if b.get("vat_mode") == "added" else 0.0), 2)
                seen_bookings.add(bid)
                lines.append({"kind": "booking", "ref": f"Booking #{bid}", "date": w["date"], "gross": gross, "fee": fee, "vat": vat, "vat_mode": b.get("vat_mode"), "net": net})
        try:
            tips = (supabase.table("tips").select("id, amount, created_at").eq("provider_auth_id", auth_id).eq("status", "paid")
                    .gte("created_at", f"{month}-01").lt("created_at", _next_month(month)).limit(1000).execute().data or [])
            for t in tips:
                amt = float(t.get("amount") or 0)
                if amt > 0:
                    lines.append({"kind": "tip", "ref": "Tip", "date": str(t.get("created_at") or "")[:10], "gross": amt, "fee": 0.0, "vat": 0.0, "vat_mode": None, "net": amt})
        except Exception as exc:  # noqa: BLE001
            logger.warning("statement: tips skipped: %s", exc)
        for b in bks:
            if b.get("id") in seen_bookings:
                continue
            fee, vat = float(b.get("platform_fee_amount") or 0), float(b.get("vat_amount") or 0)
            pct = float(b.get("platform_fee_percentage") or 0)
            gross = float(b.get("gross_amount") or 0) or (round(fee / (pct / 100.0), 2) if fee and pct else 0.0)
            if not gross:
                continue
            taken = fee + (vat if b.get("vat_mode") == "added" else 0.0)
            lines.append({"kind": "booking", "ref": f"Booking #{b['id']}", "date": b.get("booking_date"), "gross": gross, "fee": fee, "vat": vat, "vat_mode": b.get("vat_mode"), "net": round(gross - taken, 2)})
        try:
            qs = supabase.table("event_quotes").select("id, event_type").eq("provider_auth_id", auth_id).execute().data or []
            if qs:
                pays = (supabase.table("event_quote_payments").select("*").in_("quote_id", [q["id"] for q in qs]).eq("status", "released")
                        .gte("released_at", f"{month}-01").lt("released_at", _next_month(month)).limit(1000).execute().data or [])
                label = {q["id"]: q["event_type"] for q in qs}
                s = load_settings()
                for p in pays:
                    fee, vat = float(p.get("commission") or 0), float(p.get("vat") or 0)
                    mode = s.get("vat_mode") or "inclusive"
                    gross = float(p["amount"])
                    lines.append({"kind": "job", "ref": f"{label.get(p['quote_id'], 'Job')} ({p['label']})", "date": str(p.get("released_at") or "")[:10], "gross": gross, "fee": fee,
                                  "vat": vat, "vat_mode": mode if vat else None, "net": round(gross - fee - (vat if mode == "added" else 0.0), 2)})
        except Exception as exc:  # noqa: BLE001
            logger.warning("statement: job lines skipped: %s", exc)
        lines.sort(key=lambda x: x.get("date") or "")
        tot = {"gross": round(sum(x["gross"] for x in lines), 2), "fee": round(sum(x["fee"] for x in lines), 2), "vat": round(sum(x["vat"] for x in lines), 2), "net": round(sum(x["net"] for x in lines), 2)}
        return {"month": month, "totals": tot, "lines": lines}

    @api_router.get("/admin/fees/summary")
    def admin_summary(month: Optional[str] = Query(None), x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY")):
        """Fees earned and VAT to remit for a month (bookings completed + event/job payments released)."""
        admin_ok(x_admin_key)
        month = month or datetime.utcnow().strftime("%Y-%m")
        try:
            datetime.strptime(month, "%Y-%m")
        except ValueError:
            raise HTTPException(status_code=422, detail="Use month as YYYY-MM")
        out = {"month": month, "bookings": {"count": 0, "fees": 0.0, "vat": 0.0}, "jobs": {"count": 0, "fees": 0.0, "vat": 0.0}}
        try:
            for b in supabase.table("bookings").select("platform_fee_amount, vat_amount").eq("status", "completed").gte("booking_date", f"{month}-01").lt("booking_date", _next_month(month)).limit(5000).execute().data or []:
                if b.get("platform_fee_amount"):
                    out["bookings"]["count"] += 1
                    out["bookings"]["fees"] += float(b["platform_fee_amount"])
                    out["bookings"]["vat"] += float(b.get("vat_amount") or 0)
        except Exception as exc:  # noqa: BLE001
            logger.warning("summary: bookings skipped: %s", exc)
        try:
            for p in supabase.table("event_quote_payments").select("commission, vat").eq("status", "released").gte("released_at", f"{month}-01").lt("released_at", _next_month(month)).limit(5000).execute().data or []:
                if p.get("commission"):
                    out["jobs"]["count"] += 1
                    out["jobs"]["fees"] += float(p["commission"])
                    out["jobs"]["vat"] += float(p.get("vat") or 0)
        except Exception as exc:  # noqa: BLE001
            logger.warning("summary: jobs skipped: %s", exc)
        for k in ("bookings", "jobs"):
            out[k]["fees"], out[k]["vat"] = round(out[k]["fees"], 2), round(out[k]["vat"], 2)
        out["total_fees"] = round(out["bookings"]["fees"] + out["jobs"]["fees"], 2)
        out["total_vat"] = round(out["bookings"]["vat"] + out["jobs"]["vat"], 2)
        s = load_settings()
        out["settings"] = {"vat_enabled": bool(s.get("vat_enabled")), "vat_percentage": float(s.get("vat_percentage") or 0), "vat_mode": s.get("vat_mode") or "inclusive"}
        return out


def _next_month(month: str) -> str:
    y, m = int(month[:4]), int(month[5:7])
    return f"{y + (m == 12)}-{1 if m == 12 else m + 1:02d}-01"
