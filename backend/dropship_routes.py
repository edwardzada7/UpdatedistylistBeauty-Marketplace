"""Dropship (phase 1): iStylist is the seller. Products are official products with private supplier/cost details.

Paid orders containing dropship products appear in an admin queue (found lazily, no hook needed). The admin sends the
order to the supplier, adds tracking, and the buyer sees a timeline. What iStylist owes each supplier is tracked per line:
held -> payable (after delivery is confirmed or auto-closes) -> paid (admin records the transfer).

Needs migrations/phase82_dropship.sql. Supplier details and cost prices are only ever returned to admin routes.
"""
from __future__ import annotations

import hmac
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

from consultation_routes import _admin_key, _current_auth_id

logger = logging.getLogger(__name__)

PAID_STATUSES = ("confirmed", "processing", "shipped", "delivered", "refund_requested")
DEAD_STATUSES = ("refunded", "canceled", "returned")
AUTO_CLOSE_DAYS = {"local": 3, "international": 7}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: Optional[datetime] = None) -> str:
    return (dt or _now()).isoformat()


def _parse(v: Any) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except Exception:  # noqa: BLE001
        return None


class SupplierInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    origin: str = "local"
    country: Optional[str] = None
    contact_name: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_email: Optional[str] = None
    notes: Optional[str] = None
    is_active: bool = True


class DropshipProductInput(BaseModel):
    name: Optional[str] = Field(default=None, max_length=200)
    description: Optional[str] = None
    price: Optional[float] = Field(default=None, gt=0)
    image_urls: Optional[List[str]] = None
    category: Optional[str] = None
    main_category: Optional[str] = None
    subcategory: Optional[str] = None
    supplier_id: Optional[int] = None
    cost_price: Optional[float] = Field(default=None, ge=0)
    lead_days_min: Optional[int] = Field(default=None, ge=0, le=120)
    lead_days_max: Optional[int] = Field(default=None, ge=0, le=120)
    origin: Optional[str] = None
    active: Optional[bool] = None
    provider_price: Optional[float] = Field(default=None, ge=0)  # what a provider pays for 'Buy for My Shop'; 0 or blank = not for providers


class OrderAction(BaseModel):
    action: str  # sent | shipped | delivered | problem | note
    promised_date: Optional[str] = None
    carrier: Optional[str] = Field(default=None, max_length=80)
    tracking: Optional[str] = Field(default=None, max_length=120)
    note: Optional[str] = Field(default=None, max_length=1000)


class PayInput(BaseModel):
    item_ids: List[int] = Field(min_length=1, max_length=200)
    reference: str = Field(min_length=3, max_length=120)


def alert_new_dropship_order(supabase: Any, order_id: int) -> None:
    """Tell the admin a paid order contains dropship products: push (official seller account and any ids in
    ADMIN_PUSH_AUTH_IDS) plus an email to ADMIN_EMAIL. Never raises; the email is idempotency-keyed per order."""
    try:
        items = supabase.table("shop_order_items").select("*").eq("order_id", order_id).execute().data or []
        pids = [i["product_id"] for i in items if i.get("product_id") is not None]
        if not pids:
            return
        dps = supabase.table("dropship_products").select("product_id, origin").in_("product_id", pids).execute().data or []
        if not dps:
            return
        by_pid = {d["product_id"]: d for d in dps}
        lines = [i for i in items if i.get("product_id") in by_pid]
        count = sum(int(i.get("quantity") or 1) for i in lines)
        intl = any((by_pid[i["product_id"]].get("origin") or "local") != "local" for i in lines)
        title = "New dropship order"
        msg = f"Order #{order_id}: {count} item(s) to send to your supplier" + (" (international)." if intl else ".")
        try:
            from admin_alerts_routes import add_admin_alert
            add_admin_alert(supabase, "dropship_order", title, msg, "/admin/dropship", push=False)
        except Exception:  # noqa: BLE001
            pass
        import os
        targets = {t.strip() for t in os.environ.get("ADMIN_PUSH_AUTH_IDS", "").split(",") if t.strip()}
        prods = supabase.table("products").select("id, name, stylist_auth_id").in_("id", [i["product_id"] for i in lines]).execute().data or []
        targets |= {p["stylist_auth_id"] for p in prods if p.get("stylist_auth_id")}
        try:
            from push_and_public import notify_user_sync
            for t in targets:
                notify_user_sync(t, "dropship_order", title, msg, {"order_id": order_id, "route": "/(provider)/orders"})
        except Exception as exc:  # noqa: BLE001
            logger.warning("dropship admin push failed: %s", exc)
        try:
            from email_service import send_email
            to = os.environ.get("ADMIN_EMAIL") or os.environ.get("SUPPORT_EMAIL") or "support@istylist.online"
            names = {p["id"]: p.get("name") for p in prods}
            rows = "".join(f"<li>{names.get(i['product_id']) or 'Product'} x {int(i.get('quantity') or 1)}</li>" for i in lines)
            html = (f"<p><b>{title}</b></p><p>{msg}</p><ul>{rows}</ul>"
                    "<p>Open Admin &rarr; Dropship &rarr; Orders to send it to the supplier and set the delivery timeline.</p>")
            text = f"{title}\n{msg}\nOpen Admin > Dropship > Orders to send it to the supplier."
            send_email(to, f"{title} #{order_id}", html, text, idempotency_key=f"dropship-admin-{order_id}")
        except Exception as exc:  # noqa: BLE001
            logger.warning("dropship admin email failed: %s", exc)
    except Exception as exc:  # noqa: BLE001
        logger.warning("dropship admin alert failed: %s", exc)


def register_dropship_routes(api_router: APIRouter, supabase: Any) -> None:
    def first(query) -> Optional[dict]:
        data = query.limit(1).execute().data or []
        return data[0] if data else None

    def need_tables(fn):
        try:
            return fn()
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            msg = str(exc)
            if "dropship_" in msg and ("does not exist" in msg or "schema cache" in msg or "PGRST205" in msg):
                raise HTTPException(status_code=503, detail="Dropship is not set up yet. Run migrations/phase82_dropship.sql.")
            logger.error("dropship error: %s", exc)
            raise HTTPException(status_code=500, detail=f"Dropship error: {exc}")

    def notify(auth_id: Optional[str], title: str, message: str, order_id: int) -> None:
        if not auth_id:
            return
        try:
            from push_and_public import notify_user_sync
            notify_user_sync(auth_id, "shop_order", title, message, {"order_id": order_id})
        except Exception as exc:  # noqa: BLE001
            logger.warning("dropship notify failed: %s", exc)

    def email_guest(order: dict, subject: str, headline: str, body: str, key: str) -> None:
        try:
            if order.get("customer_auth_id") or not order.get("guest_email"):
                return
            import sys
            srv = sys.modules.get("server") or sys.modules.get("backend.server")
            if srv and hasattr(srv, "_email_guest_order"):
                srv._email_guest_order(order, subject, headline, body, idempotency_key=key)
        except Exception as exc:  # noqa: BLE001
            logger.warning("dropship guest email failed: %s", exc)

    def tell_buyer(order: dict, title: str, body: str, key: str) -> None:
        notify(order.get("customer_auth_id"), title, body, order["id"])
        email_guest(order, f"Order #{order['id']} update", title, body, key)

    # ------------------------------------------------------------------ sync
    def sync() -> None:
        """Bring the dropship tables in line with the shop orders. Cheap and safe to run on every admin/buyer read."""
        dps = supabase.table("dropship_products").select("*").execute().data or []
        if not dps:
            return
        dp_by_pid = {d["product_id"]: d for d in dps}
        items = supabase.table("shop_order_items").select("id, order_id, product_id, quantity, total_price").in_("product_id", list(dp_by_pid)).order("id", desc=True).limit(2000).execute().data or []
        if not items:
            return
        order_ids = sorted({i["order_id"] for i in items})
        orders = {o["id"]: o for o in (supabase.table("shop_orders").select("id, status, updated_at").in_("id", order_ids).execute().data or [])}
        have_orders = {r["order_id"]: r for r in (supabase.table("dropship_orders").select("*").in_("order_id", order_ids).execute().data or [])}
        have_items = {r["order_item_id"]: r for r in (supabase.table("dropship_order_items").select("*").in_("order_id", order_ids).execute().data or [])}
        now = _now()
        for oid in order_ids:
            order = orders.get(oid)
            if not order:
                continue
            st = order.get("status")
            row = have_orders.get(oid)
            if st in PAID_STATUSES and not row:
                origins = {dp_by_pid[i["product_id"]].get("origin") or "local" for i in items if i["order_id"] == oid}
                days = max(AUTO_CLOSE_DAYS.get(o, 3) for o in origins)
                supabase.table("dropship_orders").insert({"order_id": oid, "status": "awaiting_supplier"}).execute()
                row = {"order_id": oid, "status": "awaiting_supplier", "_days": days}
                have_orders[oid] = row
            if not row:
                continue
            # lines
            for it in [i for i in items if i["order_id"] == oid]:
                if it["id"] in have_items:
                    continue
                dp = dp_by_pid[it["product_id"]]
                if st not in PAID_STATUSES:
                    continue
                try:
                    res = supabase.table("dropship_order_items").insert({
                        "order_id": oid, "order_item_id": it["id"], "product_id": it["product_id"], "supplier_id": dp.get("supplier_id"),
                        "quantity": it.get("quantity") or 1, "cost_total": round(float(dp.get("cost_price") or 0) * int(it.get("quantity") or 1), 2),
                        "sale_total": float(it.get("total_price") or 0),
                    }).execute()
                    if res.data:
                        have_items[it["id"]] = res.data[0]
                except Exception as exc:  # noqa: BLE001 - unique clash from a parallel request is fine
                    logger.info("dropship item insert skipped: %s", exc)
            # refunded / cancelled orders
            if st in DEAD_STATUSES and row.get("status") != "cancelled":
                supabase.table("dropship_orders").update({"status": "cancelled", "updated_at": _iso()}).eq("order_id", oid).execute()
                supabase.table("dropship_order_items").update({"pay_status": "cancelled"}).eq("order_id", oid).neq("pay_status", "paid").execute()
                continue
            # delivered through the normal order screen
            if st == "delivered" and row.get("status") not in ("delivered", "cancelled"):
                origins = {dp_by_pid[i["product_id"]].get("origin") or "local" for i in items if i["order_id"] == oid}
                days = max(AUTO_CLOSE_DAYS.get(o, 3) for o in origins)
                when = _parse(order.get("updated_at")) or now
                upd = {"status": "delivered", "delivered_at": _iso(when), "auto_release_at": _iso(when + timedelta(days=days)), "updated_at": _iso()}
                supabase.table("dropship_orders").update(upd).eq("order_id", oid).execute()
                row.update(upd)
            # held -> payable once delivery is confirmed by the buyer, or the window after delivery has passed
            if row.get("status") == "delivered":
                confirmed = bool(row.get("buyer_confirmed_at"))
                due = _parse(row.get("auto_release_at"))
                if confirmed or (due and now >= due):
                    supabase.table("dropship_order_items").update({"pay_status": "payable"}).eq("order_id", oid).eq("pay_status", "held").execute()

    def guarded_sync() -> None:
        try:
            sync()
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            msg = str(exc)
            if "dropship_" in msg and ("does not exist" in msg or "schema cache" in msg or "PGRST205" in msg):
                raise HTTPException(status_code=503, detail="Dropship is not set up yet. Run migrations/phase82_dropship.sql.")
            logger.warning("dropship sync failed: %s", exc)

    # --------------------------------------------------------------- suppliers
    @api_router.get("/admin/dropship/suppliers", dependencies=[Depends(_admin_key)])
    def list_suppliers():
        return need_tables(lambda: supabase.table("dropship_suppliers").select("*").order("name").execute().data or [])

    @api_router.post("/admin/dropship/suppliers", status_code=201, dependencies=[Depends(_admin_key)])
    def create_supplier(payload: SupplierInput):
        def run():
            res = supabase.table("dropship_suppliers").insert(payload.dict()).execute()
            return (res.data or [None])[0]
        return need_tables(run)

    @api_router.put("/admin/dropship/suppliers/{supplier_id}", dependencies=[Depends(_admin_key)])
    def update_supplier(supplier_id: int, payload: SupplierInput):
        def run():
            res = supabase.table("dropship_suppliers").update(payload.dict()).eq("id", supplier_id).execute()
            if not res.data:
                raise HTTPException(status_code=404, detail="Supplier not found")
            return res.data[0]
        return need_tables(run)

    # ---------------------------------------------------------------- products
    def official_seller() -> dict:
        seller = first(supabase.table("shop_sellers").select("*").eq("seller_type", "official"))
        if seller:
            return seller
        for payload in ({"seller_type": "official", "display_name": "iStylist Official", "business_name": "iStylist Official", "status": "active", "is_active": True},
                        {"seller_type": "official", "display_name": "iStylist Official", "status": "active", "is_active": True},
                        {"seller_type": "official"}):
            try:
                row = supabase.table("shop_sellers").insert(payload).execute().data
                if row:
                    return row[0]
            except Exception:  # noqa: BLE001
                continue
        raise HTTPException(status_code=500, detail="Could not set up the iStylist Official seller")

    @api_router.get("/admin/dropship/products", dependencies=[Depends(_admin_key)])
    def list_products():
        def run():
            dps = supabase.table("dropship_products").select("*").order("created_at", desc=True).execute().data or []
            if not dps:
                return []
            pids = [d["product_id"] for d in dps]
            prods = {p["id"]: p for p in (supabase.table("products").select("*").in_("id", pids).execute().data or [])}
            listings = {l["product_id"]: l for l in (supabase.table("product_listings").select("*").in_("product_id", pids).execute().data or [])}
            sups = {s["id"]: s for s in (supabase.table("dropship_suppliers").select("id, name, origin").execute().data or [])}
            out = []
            for d in dps:
                p = prods.get(d["product_id"]) or {}
                l = listings.get(d["product_id"]) or {}
                price = float(p.get("price") or 0)
                out.append({**d, "name": p.get("name"), "description": p.get("description"), "price": price, "image_urls": p.get("image_urls") or [],
                            "category": p.get("category"), "main_category": p.get("main_category"), "subcategory": p.get("subcategory"), "listing_id": l.get("id"), "listing_status": l.get("status"), "provider_price": l.get("provider_purchase_price") if l.get("provider_purchase_enabled") else None, "approved": p.get("approved"),
                            "supplier": sups.get(d.get("supplier_id")), "margin": round(price - float(d.get("cost_price") or 0), 2)})
            return out
        return need_tables(run)

    def apply_product(product_id: int, payload: DropshipProductInput) -> dict:
        prod_update: Dict[str, Any] = {}
        if payload.name is not None:
            prod_update["name"] = payload.name.strip()
        if payload.description is not None:
            prod_update["description"] = payload.description.strip() or None
        if payload.price is not None:
            prod_update["price"] = payload.price
        if payload.image_urls is not None:
            prod_update["image_urls"] = [u for u in payload.image_urls if u][:5]
        main = payload.main_category or payload.category
        if payload.active is not None:
            prod_update["approved"] = payload.active
        if prod_update:
            supabase.table("products").update(prod_update).eq("id", product_id).execute()
        # newer columns: tolerated if the database does not have them
        extra = {}
        if main is not None:
            extra["category"] = main
            extra["main_category"] = main
        if payload.subcategory is not None:
            extra["subcategory"] = payload.subcategory
        for col, val in extra.items():  # one by one, so a missing column never blocks the others
            try:
                supabase.table("products").update({col: val}).eq("id", product_id).execute()
            except Exception as exc:  # noqa: BLE001
                logger.info("dropship: column %s not updated (run phase87_product_categories.sql): %s", col, exc)
        lst: Dict[str, Any] = {}
        if payload.price is not None:
            lst["price"] = payload.price
        if payload.active is not None:
            lst["status"] = "active" if payload.active else "inactive"
        if payload.provider_price is not None:
            lst["provider_purchase_enabled"] = payload.provider_price > 0
            lst["provider_purchase_price"] = payload.provider_price if payload.provider_price > 0 else None
        if lst:
            supabase.table("product_listings").update(lst).eq("product_id", product_id).execute()
        dp = {k: v for k, v in {
            "supplier_id": payload.supplier_id, "cost_price": payload.cost_price, "lead_days_min": payload.lead_days_min,
            "lead_days_max": payload.lead_days_max, "origin": payload.origin if payload.origin in ("local", "international") else None,
        }.items() if v is not None}
        existing = first(supabase.table("dropship_products").select("*").eq("product_id", product_id))
        if existing:
            if dp:
                dp["updated_at"] = _iso()
                supabase.table("dropship_products").update(dp).eq("product_id", product_id).execute()
        else:
            supabase.table("dropship_products").insert({"product_id": product_id, **dp}).execute()
        return first(supabase.table("dropship_products").select("*").eq("product_id", product_id)) or {}

    @api_router.post("/admin/dropship/products", status_code=201, dependencies=[Depends(_admin_key)])
    def create_product(payload: DropshipProductInput):
        def run():
            if not payload.name or not payload.price:
                raise HTTPException(status_code=422, detail="Name and selling price are required")
            if payload.cost_price is None or payload.supplier_id is None:
                raise HTTPException(status_code=422, detail="Pick a supplier and enter the cost price")
            if payload.lead_days_min is not None and payload.lead_days_max is not None and payload.lead_days_min > payload.lead_days_max:
                raise HTTPException(status_code=422, detail="Minimum delivery days cannot be more than the maximum")
            seller = official_seller()
            base = {"name": payload.name.strip(), "description": (payload.description or "").strip() or None, "price": payload.price,
                    "stock": 9999, "image_urls": [u for u in (payload.image_urls or []) if u][:5], "approved": True}
            main = payload.main_category or payload.category
            if not main:
                raise HTTPException(status_code=422, detail="Choose a category so the product shows in the shop")
            base["category"] = main
            base["main_category"] = main
            if payload.subcategory:
                base["subcategory"] = payload.subcategory
            product, last = None, None
            for owner in (None, "00000000-0000-4000-8000-000000000001"):
                for drop in ((), ("main_category", "subcategory"), ("category", "main_category", "subcategory")):
                    try:
                        row = {k: v for k, v in base.items() if k not in drop}
                        res = supabase.table("products").insert({**row, "stylist_auth_id": owner}).execute()
                        if res.data:
                            product = res.data[0]
                            break
                    except Exception as exc:  # noqa: BLE001
                        last = exc
                if product:
                    break
            if not product:
                raise HTTPException(status_code=500, detail=f"Could not create the product: {last}")
            supabase.table("product_listings").insert({"product_id": product["id"], "seller_id": seller["id"], "price": payload.price, "stock": 9999,
                                                       "status": "active", "provider_purchase_enabled": False}).execute()
            if payload.provider_price and payload.provider_price > 0:
                supabase.table("product_listings").update({"provider_purchase_enabled": True, "provider_purchase_price": payload.provider_price}).eq("product_id", product["id"]).execute()
            dp = apply_product(product["id"], DropshipProductInput(supplier_id=payload.supplier_id, cost_price=payload.cost_price,
                                                                   lead_days_min=payload.lead_days_min if payload.lead_days_min is not None else 2,
                                                                   lead_days_max=payload.lead_days_max if payload.lead_days_max is not None else 5,
                                                                   origin=payload.origin or "local"))
            return {"product": product, "dropship": dp}
        return need_tables(run)

    @api_router.put("/admin/dropship/products/{product_id}", dependencies=[Depends(_admin_key)])
    def update_product(product_id: int, payload: DropshipProductInput):
        def run():
            if not first(supabase.table("products").select("id").eq("id", product_id)):
                raise HTTPException(status_code=404, detail="Product not found")
            return apply_product(product_id, payload)
        return need_tables(run)

    # ------------------------------------------------------------------- queue
    def buyer_of(order: dict) -> dict:
        if order.get("customer_auth_id"):
            u = first(supabase.table("users").select("name, email, phone").eq("auth_id", order["customer_auth_id"])) or {}
            return {"name": u.get("name"), "email": u.get("email"), "phone": u.get("phone"), "guest": False}
        return {"name": order.get("guest_name"), "email": order.get("guest_email"), "phone": order.get("guest_phone"), "guest": True}

    @api_router.get("/admin/dropship/orders", dependencies=[Depends(_admin_key)])
    def admin_orders(state: Optional[str] = Query(None)):
        def run():
            guarded_sync()
            q = supabase.table("dropship_orders").select("*").order("created_at", desc=True).limit(300)
            if state:
                q = q.eq("status", state)
            rows = q.execute().data or []
            if not rows:
                return []
            oids = [r["order_id"] for r in rows]
            orders = {o["id"]: o for o in (supabase.table("shop_orders").select("*").in_("id", oids).execute().data or [])}
            items = supabase.table("dropship_order_items").select("*").in_("order_id", oids).execute().data or []
            pids = sorted({i["product_id"] for i in items})
            prods = {p["id"]: p for p in (supabase.table("products").select("id, name, image_urls").in_("id", pids).execute().data or [])} if pids else {}
            sups = {s["id"]: s for s in (supabase.table("dropship_suppliers").select("*").execute().data or [])}
            now = _now()
            out = []
            for r in rows:
                o = orders.get(r["order_id"]) or {}
                its = [i for i in items if i["order_id"] == r["order_id"]]
                promised = r.get("promised_date")
                late = bool(promised and r.get("status") in ("awaiting_supplier", "sent_to_supplier", "shipped") and str(promised) < now.date().isoformat())
                out.append({
                    **r, "order_status": o.get("status"), "shipping_address": o.get("shipping_address"), "note": o.get("note"), "placed_at": o.get("created_at"),
                    "total_amount": o.get("total_amount"), "buyer": buyer_of(o) if o else {}, "late": late,
                    "items": [{**i, "name": (prods.get(i["product_id"]) or {}).get("name"), "image": ((prods.get(i["product_id"]) or {}).get("image_urls") or [None])[0],
                               "supplier": sups.get(i.get("supplier_id"))} for i in its],
                    "cost_total": round(sum(float(i.get("cost_total") or 0) for i in its), 2),
                    "sale_total": round(sum(float(i.get("sale_total") or 0) for i in its), 2),
                })
            return out
        return need_tables(run)

    @api_router.patch("/admin/dropship/orders/{order_id}", dependencies=[Depends(_admin_key)])
    def admin_order_action(order_id: int, body: OrderAction):
        def run():
            guarded_sync()
            row = first(supabase.table("dropship_orders").select("*").eq("order_id", order_id))
            if not row:
                raise HTTPException(status_code=404, detail="This order is not in the dropship queue")
            order = first(supabase.table("shop_orders").select("*").eq("id", order_id)) or {}
            if row.get("status") == "cancelled":
                raise HTTPException(status_code=400, detail="This order was cancelled or refunded")
            now = _iso()
            upd: Dict[str, Any] = {"updated_at": now}
            shop_status = None
            msg = None
            if body.note is not None:
                upd["admin_note"] = body.note.strip() or None
            if body.action == "sent":
                if not body.promised_date:
                    raise HTTPException(status_code=422, detail="Enter the delivery date you promised the buyer")
                try:
                    datetime.strptime(body.promised_date, "%Y-%m-%d")
                except ValueError:
                    raise HTTPException(status_code=422, detail="Use the date format YYYY-MM-DD")
                upd.update({"status": "sent_to_supplier", "sent_at": now, "promised_date": body.promised_date})
                shop_status = "processing"
                msg = ("Order sent to supplier", f"Your order #{order_id} is being prepared. Expected delivery: {body.promised_date}.")
            elif body.action == "shipped":
                if not (body.tracking or body.carrier):
                    raise HTTPException(status_code=422, detail="Add the courier name or a tracking number")
                upd.update({"status": "shipped", "shipped_at": now, "tracking_carrier": (body.carrier or "").strip() or None, "tracking_number": (body.tracking or "").strip() or None})
                if body.promised_date:
                    upd["promised_date"] = body.promised_date
                shop_status = "shipped"
                msg = ("Order shipped", f"Your order #{order_id} is on its way." + (f" Courier: {body.carrier}." if body.carrier else "") + (f" Tracking: {body.tracking}." if body.tracking else ""))
            elif body.action == "delivered":
                dps = supabase.table("dropship_order_items").select("product_id").eq("order_id", order_id).execute().data or []
                pids = sorted({d["product_id"] for d in dps})
                origins = {(r.get("origin") or "local") for r in (supabase.table("dropship_products").select("origin").in_("product_id", pids).execute().data or [])} if pids else {"local"}
                days = max(AUTO_CLOSE_DAYS.get(o, 3) for o in origins)
                upd.update({"status": "delivered", "delivered_at": now, "auto_release_at": _iso(_now() + timedelta(days=days))})
                shop_status = "delivered"
                msg = ("Order delivered", f"Your order #{order_id} was delivered. Please confirm you received it, or report a problem.")
            elif body.action == "problem":
                upd["status"] = "problem"
            elif body.action != "note":
                raise HTTPException(status_code=400, detail="Unknown action")
            supabase.table("dropship_orders").update(upd).eq("order_id", order_id).execute()
            if shop_status and order.get("status") not in DEAD_STATUSES:
                supabase.table("shop_orders").update({"status": shop_status, "updated_at": now}).eq("id", order_id).execute()
            if msg and order:
                tell_buyer(order, msg[0], msg[1], f"dropship-{order_id}-{body.action}")
            return first(supabase.table("dropship_orders").select("*").eq("order_id", order_id))
        return need_tables(run)

    # ---------------------------------------------------------- supplier money
    @api_router.get("/admin/dropship/balances", dependencies=[Depends(_admin_key)])
    def balances():
        def run():
            guarded_sync()
            items = supabase.table("dropship_order_items").select("id, order_id, supplier_id, cost_total, pay_status, supplier_paid_at, supplier_pay_ref").limit(5000).execute().data or []
            sups = supabase.table("dropship_suppliers").select("*").order("name").execute().data or []
            out = []
            ids = {s["id"]: s for s in sups}
            seen = set()
            for sid, s in list(ids.items()) + [(None, {"id": None, "name": "No supplier"})]:
                mine = [i for i in items if i.get("supplier_id") == sid]
                if not mine and sid is None:
                    continue
                def total(state):
                    return round(sum(float(i.get("cost_total") or 0) for i in mine if i["pay_status"] == state), 2)
                out.append({"supplier": s, "held": total("held"), "payable": total("payable"), "paid": total("paid"),
                            "payable_item_ids": [i["id"] for i in mine if i["pay_status"] == "payable"]})
                seen.add(sid)
            return out
        return need_tables(run)

    @api_router.get("/admin/dropship/items", dependencies=[Depends(_admin_key)])
    def list_items(supplier_id: Optional[int] = None, state: Optional[str] = None):
        def run():
            guarded_sync()
            q = supabase.table("dropship_order_items").select("*").order("id", desc=True).limit(500)
            if supplier_id is not None:
                q = q.eq("supplier_id", supplier_id)
            if state:
                q = q.eq("pay_status", state)
            rows = q.execute().data or []
            pids = sorted({r["product_id"] for r in rows})
            prods = {p["id"]: p for p in (supabase.table("products").select("id, name").in_("id", pids).execute().data or [])} if pids else {}
            return [{**r, "name": (prods.get(r["product_id"]) or {}).get("name")} for r in rows]
        return need_tables(run)

    @api_router.post("/admin/dropship/items/pay", dependencies=[Depends(_admin_key)])
    def mark_paid(payload: PayInput):
        def run():
            rows = supabase.table("dropship_order_items").select("id, pay_status").in_("id", payload.item_ids).execute().data or []
            bad = [r["id"] for r in rows if r["pay_status"] != "payable"]
            if bad or len(rows) != len(set(payload.item_ids)):
                raise HTTPException(status_code=400, detail="Only lines that are ready to pay can be marked paid. Refresh and try again.")
            supabase.table("dropship_order_items").update({"pay_status": "paid", "supplier_paid_at": _iso(), "supplier_pay_ref": payload.reference.strip()}).in_("id", payload.item_ids).execute()
            return {"paid": len(rows)}
        return need_tables(run)

    # ------------------------------------------------------------ buyer facing
    @api_router.get("/shop/dropship-info")
    def public_info(ids: str = Query(..., description="comma separated product ids")):
        """Delivery estimate only. No supplier, no cost."""
        try:
            pids = [int(x) for x in ids.split(",") if x.strip()][:60]
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid ids")
        if not pids:
            return {}
        try:
            rows = supabase.table("dropship_products").select("product_id, lead_days_min, lead_days_max, origin").in_("product_id", pids).execute().data or []
        except Exception:  # noqa: BLE001 - migration not run yet: behave as "no dropship products"
            return {}
        return {str(r["product_id"]): {"lead_days_min": r["lead_days_min"], "lead_days_max": r["lead_days_max"], "origin": r["origin"]} for r in rows}

    def timeline(order: dict, row: Optional[dict]) -> dict:
        status = (row or {}).get("status")
        if not row:
            return {"is_dropship": False}
        steps = [
            ("paid", "Payment received", True),
            ("sent_to_supplier", "Order sent to supplier", status in ("sent_to_supplier", "shipped", "delivered")),
            ("shipped", "Shipped", status in ("shipped", "delivered")),
            ("delivered", "Delivered", status == "delivered"),
        ]
        confirmed = bool(row.get("buyer_confirmed_at"))
        return {
            "is_dropship": True, "stage": status, "steps": [{"key": k, "label": l, "done": d} for k, l, d in steps],
            "promised_date": row.get("promised_date"), "tracking_carrier": row.get("tracking_carrier"), "tracking_number": row.get("tracking_number"),
            "delivered_at": row.get("delivered_at"), "buyer_confirmed": confirmed,
            "can_confirm": status in ("shipped", "delivered") and not confirmed and order.get("status") not in DEAD_STATUSES,
            "problem": status == "problem",
        }

    def load_for_buyer(order_id: int, authorization: Optional[str], token: Optional[str]) -> dict:
        order = first(supabase.table("shop_orders").select("*").eq("id", order_id))
        if not order:
            raise HTTPException(status_code=404, detail="Order not found")
        if order.get("customer_auth_id"):
            if _current_auth_id(authorization) != order["customer_auth_id"]:
                raise HTTPException(status_code=403, detail="This is not your order")
        else:
            expected = order.get("access_token") or ""
            if not token or not expected or not hmac.compare_digest(str(token), str(expected)):
                raise HTTPException(status_code=403, detail="Invalid tracking link")
        return order

    @api_router.get("/shop/orders/{order_id}/delivery")
    def buyer_delivery(order_id: int, authorization: Optional[str] = Header(None), t: Optional[str] = None):
        def run():
            order = load_for_buyer(order_id, authorization, t)
            guarded_sync()
            row = first(supabase.table("dropship_orders").select("*").eq("order_id", order_id))
            return timeline(order, row)
        try:
            return need_tables(run)
        except HTTPException as exc:
            if exc.status_code == 503:
                return {"is_dropship": False}
            raise

    @api_router.post("/shop/orders/{order_id}/confirm-received")
    def buyer_confirm(order_id: int, authorization: Optional[str] = Header(None), t: Optional[str] = None):
        def run():
            order = load_for_buyer(order_id, authorization, t)
            guarded_sync()
            row = first(supabase.table("dropship_orders").select("*").eq("order_id", order_id))
            if not row:
                raise HTTPException(status_code=404, detail="Nothing to confirm on this order")
            if row.get("status") not in ("shipped", "delivered"):
                raise HTTPException(status_code=400, detail="This order has not been shipped yet")
            if order.get("status") in DEAD_STATUSES:
                raise HTTPException(status_code=400, detail="This order was cancelled or refunded")
            now = _iso()
            supabase.table("dropship_orders").update({"status": "delivered", "delivered_at": row.get("delivered_at") or now, "buyer_confirmed_at": now, "updated_at": now}).eq("order_id", order_id).execute()
            supabase.table("shop_orders").update({"status": "delivered", "updated_at": now}).eq("id", order_id).execute()
            supabase.table("dropship_order_items").update({"pay_status": "payable"}).eq("order_id", order_id).eq("pay_status", "held").execute()
            return timeline(order, first(supabase.table("dropship_orders").select("*").eq("order_id", order_id)))
        return need_tables(run)
