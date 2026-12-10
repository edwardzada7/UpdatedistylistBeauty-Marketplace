"""Account deletion rules.

A person can only delete their account once nothing is owed to or by them: no open bookings, no money in the
wallet, no shop orders still on their way, no events with sold tickets. Unpaid bookings are cancelled for them.
When the account is deleted its services, shop products, events and posts are taken off the platform.
Every query is best-effort so one missing table never blocks the check.
"""
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Header, HTTPException

from consultation_routes import _current_auth_id

logger = logging.getLogger("account_deletion")

OPEN_BOOKING = ["pending", "confirmed", "accepted", "in_progress", "awaiting_confirmation", "disputed"]
OPEN_ORDER = ["confirmed", "processing", "shipped", "refund_requested"]


def _rows(q) -> List[dict]:
    try:
        return q.execute().data or []
    except Exception as exc:  # noqa: BLE001
        logger.warning("delete-check query skipped: %s", exc)
        return []


def deletion_blockers(supabase: Any, auth_id: str) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []

    def add(key: str, label: str, count: int, hint: str) -> None:
        if count > 0:
            out.append({"key": key, "label": label, "count": count, "hint": hint})

    mine = len(_rows(supabase.table("bookings").select("id").eq("customer_auth_id", auth_id).in_("status", OPEN_BOOKING)))
    add("bookings_customer", "Bookings you made that are still open", mine, "Finish or cancel them in My Bookings.")
    theirs = len(_rows(supabase.table("bookings").select("id").eq("provider_id", auth_id).in_("status", OPEN_BOOKING)))
    add("bookings_provider", "Client bookings still open", theirs, "Complete them, or decline/cancel them in Bookings.")

    wallet = _rows(supabase.table("wallets").select("balance").eq("user_auth_id", auth_id).limit(1))
    bal = float((wallet[0].get("balance") if wallet else 0) or 0)
    if bal > 0:
        out.append({"key": "wallet", "label": f"Wallet balance of ₦{bal:,.0f}", "count": 1, "hint": "Withdraw it from your Wallet first."})
    add("withdrawals", "Withdrawals still being processed", len(_rows(supabase.table("withdrawal_requests").select("id").eq("provider_auth_id", auth_id).eq("status", "pending"))), "Wait until they are paid out.")

    add("orders_buyer", "Shop orders that have not been delivered", len(_rows(supabase.table("shop_orders").select("id").eq("customer_auth_id", auth_id).in_("status", OPEN_ORDER))), "Wait for delivery, or cancel/refund them.")
    products = [p["id"] for p in _rows(supabase.table("products").select("id").eq("stylist_auth_id", auth_id))]
    if products:
        order_ids = {i["order_id"] for i in _rows(supabase.table("shop_order_items").select("order_id").in_("product_id", products))}
        if order_ids:
            add("orders_seller", "Shop orders you still need to deliver", len(_rows(supabase.table("shop_orders").select("id").in_("id", list(order_ids)).in_("status", OPEN_ORDER))), "Deliver them, or cancel and refund them.")

    now = datetime.now(timezone.utc).isoformat()
    evs = _rows(supabase.table("events").select("id").eq("organizer_auth_id", auth_id).eq("status", "published").gte("starts_at", now))
    if evs:
        paid = _rows(supabase.table("event_orders").select("id").in_("event_id", [e["id"] for e in evs]).eq("status", "paid"))
        add("events", "Upcoming events with tickets sold", len({o["id"] for o in paid}), "Hold the event, or cancel it so buyers are refunded.")
    return out


def cleanup_after_delete(supabase: Any, auth_id: str, user_id: Optional[int]) -> None:
    """Take everything the person offered off the platform. Bookings, wallet and audit history stay."""
    def run(label: str, fn) -> None:
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            logger.warning("delete cleanup '%s' skipped: %s", label, exc)

    run("unpaid bookings", lambda: supabase.table("bookings").update({"status": "canceled"}).eq("customer_auth_id", auth_id).eq("status", "pending_payment").execute())
    run("unpaid bookings (provider)", lambda: supabase.table("bookings").update({"status": "canceled"}).eq("provider_id", auth_id).eq("status", "pending_payment").execute())
    stylist_ids: List[int] = [s["id"] for s in _rows(supabase.table("stylists").select("id").eq("user_id", user_id))] if user_id else []
    for sid in stylist_ids:
        run("services", lambda sid=sid: supabase.table("services").delete().eq("stylist_id", sid).execute())
    run("packages", lambda: supabase.table("service_bundles").delete().eq("provider_id", user_id).execute())
    run("products", lambda: supabase.table("products").delete().eq("stylist_auth_id", auth_id).execute())
    run("events", lambda: supabase.table("events").update({"status": "canceled"}).eq("organizer_auth_id", auth_id).in_("status", ["published", "pending", "draft"]).execute())
    run("posts", lambda: supabase.table("provider_posts").delete().eq("provider_auth_id", auth_id).execute())
    try:
        from server import _TTL_STORE  # noqa: WPS433  (so listings drop them now, not in 30 seconds)
        _TTL_STORE.clear()
    except Exception:  # noqa: BLE001
        pass


def blocked_error(blockers: List[Dict[str, Any]]) -> HTTPException:
    return HTTPException(status_code=409, detail={
        "error": "delete_blocked",
        "message": "Finish these first, then you can delete your account.",
        "blockers": blockers,
    })


def register_deletion_routes(api_router: APIRouter, supabase: Any) -> None:
    @api_router.get("/me/delete-check")
    def delete_check(authorization: Optional[str] = Header(None)):
        auth_id = _current_auth_id(authorization)
        if not auth_id:
            raise HTTPException(status_code=401, detail="Please sign in")
        b = deletion_blockers(supabase, auth_id)
        return {"can_delete": not b, "blockers": b}
