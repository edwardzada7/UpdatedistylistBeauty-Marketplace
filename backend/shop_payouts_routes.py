"""Shop seller payouts.

A paid shop order is held until it is delivered + SHOP_PAYOUT_HOLD_HOURS (default 48h, covers returns). Then admin releases
the seller's share (order value minus the shop commission) into the seller's wallet, from where the normal withdrawal flow
applies. One payout row per (order, seller), so orders with several sellers pay each correctly.
"""
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, Header, HTTPException

logger = logging.getLogger(__name__)
HOLD_HOURS = int(os.environ.get("SHOP_PAYOUT_HOLD_HOURS", "48"))
PAID_STATES = ("confirmed", "processing", "shipped", "delivered")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(v) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def register_shop_payout_routes(api_router, supabase, admin_dep, credit_wallet, notify, load_settings, current_auth_id):
    def sync() -> None:
        """Create payout rows for delivered orders; void rows for canceled/returned orders."""
        try:
            orders = supabase.table("shop_orders").select("id,status,updated_at,total_amount").in_("status", ["delivered", "canceled", "returned"]).order("id", desc=True).limit(500).execute().data or []
            if not orders:
                return
            existing = supabase.table("shop_payouts").select("order_id,seller_auth_id,status").in_("order_id", [o["id"] for o in orders]).execute().data or []
            have = {(r["order_id"], r["seller_auth_id"]) for r in existing}
            pct = float(load_settings().get("shop_commission_percentage") or 0)
            for o in orders:
                if o["status"] in ("canceled", "returned"):
                    supabase.table("shop_payouts").update({"status": "void"}).eq("order_id", o["id"]).eq("status", "held").execute()
                    continue
                items = supabase.table("shop_order_items").select("product_id,total_price").eq("order_id", o["id"]).execute().data or []
                if not items:
                    continue
                prods = supabase.table("products").select("id,stylist_auth_id").in_("id", [i["product_id"] for i in items]).execute().data or []
                owner = {p["id"]: p.get("stylist_auth_id") for p in prods}
                per_seller: dict = {}
                for i in items:
                    s = owner.get(i["product_id"])
                    if s:  # iStylist Official stock has no provider owner: nothing to pay out
                        per_seller[s] = per_seller.get(s, 0.0) + float(i.get("total_price") or 0)
                delivered_at = _parse(o.get("updated_at")) or _now()
                for s, gross in per_seller.items():
                    if (o["id"], s) in have:
                        continue
                    commission = round(gross * pct / 100.0, 2)
                    supabase.table("shop_payouts").insert({
                        "order_id": o["id"], "seller_auth_id": s, "gross": round(gross, 2), "commission_pct": pct,
                        "commission": commission, "net": round(gross - commission, 2), "status": "held",
                        "due_at": (delivered_at + timedelta(hours=HOLD_HOURS)).isoformat(),
                    }).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("shop payout sync failed (phase45 SQL run?): %s", exc)

    def seller_info(auth_ids):
        if not auth_ids:
            return {}
        rows = supabase.table("users").select("auth_id,name,email,phone").in_("auth_id", list(auth_ids)).execute().data or []
        return {r["auth_id"]: r for r in rows}

    def view(r, users):
        u = users.get(r["seller_auth_id"], {})
        due = _parse(r.get("due_at"))
        return {**r, "seller_name": u.get("name"), "seller_email": u.get("email"), "seller_phone": u.get("phone"),
                "is_due": bool(due and due <= _now() and r["status"] == "held")}

    @api_router.get("/admin/shop-payouts", dependencies=[Depends(admin_dep)])
    def list_payouts():
        sync()
        rows = supabase.table("shop_payouts").select("*").order("created_at", desc=True).limit(500).execute().data or []
        users = seller_info({r["seller_auth_id"] for r in rows})
        out = [view(r, users) for r in rows]
        out.sort(key=lambda r: (r["status"] != "held", not r["is_due"], r.get("due_at") or ""))
        held = [r for r in out if r["status"] == "held"]
        return {
            "hold_hours": HOLD_HOURS,
            "payouts": out,
            "summary": {
                "due_now": round(sum(r["net"] for r in held if r["is_due"]), 2),
                "held": round(sum(r["net"] for r in held if not r["is_due"]), 2),
                "released": round(sum(r["net"] for r in out if r["status"] == "released"), 2),
                "commission_earned": round(sum(r["commission"] for r in out if r["status"] == "released"), 2),
            },
        }

    async def release_one(row) -> float:
        net = float(row["net"] or 0)
        if net > 0:
            await credit_wallet(row["seller_auth_id"], net, "SHOP_PAYOUT", f"shop_payout_{row['id']}")
        supabase.table("shop_payouts").update({"status": "released", "released_at": _now().isoformat()}).eq("id", row["id"]).execute()
        try:
            await notify(row["seller_auth_id"], "shop_order", "Shop payout released",
                         f"₦{net:,.0f} from shop order #{row['order_id']} was added to your wallet" + (f" (after {row['commission_pct']:g}% platform fee)." if float(row["commission"] or 0) > 0 else "."),
                         None, {"route": "/provider/shop?tab=orders", "order_id": row["order_id"]})
        except Exception:  # noqa: BLE001
            pass
        return net

    @api_router.post("/admin/shop-payouts/{payout_id}/release", dependencies=[Depends(admin_dep)])
    async def release(payout_id: int, force: bool = False):
        rows = supabase.table("shop_payouts").select("*").eq("id", payout_id).limit(1).execute().data
        if not rows:
            raise HTTPException(status_code=404, detail="Payout not found")
        r = rows[0]
        if r["status"] != "held":
            raise HTTPException(status_code=400, detail=f"This payout is already {r['status']}")
        due = _parse(r.get("due_at"))
        if not force and due and due > _now():
            raise HTTPException(status_code=400, detail=f"Still on hold until {due.isoformat()} so the buyer can return the item. Use release anyway only if you are sure.")
        return {"status": "released", "amount": await release_one(r)}

    @api_router.post("/admin/shop-payouts/release-due", dependencies=[Depends(admin_dep)])
    async def release_due():
        sync()
        rows = supabase.table("shop_payouts").select("*").eq("status", "held").lte("due_at", _now().isoformat()).execute().data or []
        total = 0.0
        for r in rows:
            total += await release_one(r)
        return {"released": len(rows), "amount": round(total, 2)}

    @api_router.get("/shop/payouts/me")
    def my_payouts(authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        sync()
        rows = supabase.table("shop_payouts").select("*").eq("seller_auth_id", auth_id).order("created_at", desc=True).limit(100).execute().data or []
        held = [r for r in rows if r["status"] == "held"]
        return {
            "hold_hours": HOLD_HOURS,
            "payouts": rows,
            "summary": {"held": round(sum(float(r["net"]) for r in held), 2),
                        "released": round(sum(float(r["net"]) for r in rows if r["status"] == "released"), 2)},
        }
