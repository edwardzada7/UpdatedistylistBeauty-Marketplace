"""Shop stock tracking.

- Placing an order only checks that enough is in stock (nothing is held for unpaid orders).
- Stock is taken once, when the payment is confirmed.
- It is put back if the order is cancelled or refunded.
A resale listing keeps its own stock (product_listings); a seller's own product uses products.stock.
Needs migrations/phase81_shop_stock.sql.
"""
import logging
from typing import Any, Dict, List, Optional

from fastapi import HTTPException

logger = logging.getLogger("shop_stock")


def _row(supabase: Any, table: str, id_: Any) -> Optional[dict]:
    rows = supabase.table(table).select("*").eq("id", id_).limit(1).execute().data or []
    return rows[0] if rows else None


def check_available(supabase: Any, lines: List[Dict[str, Any]]) -> None:
    """lines: [{product_id, quantity, listing_id?}]. Raises 400 with a friendly message when something is short."""
    need: Dict[Any, int] = {}
    for l in lines:
        key = ("listing", l["listing_id"]) if l.get("listing_id") else ("product", l["product_id"])
        need[key] = need.get(key, 0) + int(l["quantity"])
    for (kind, id_), qty in need.items():
        row = _row(supabase, "product_listings" if kind == "listing" else "products", id_)
        if not row:
            continue
        have = int(row.get("stock") or 0)
        if have < qty:
            name = row.get("name")
            if not name and row.get("product_id"):
                name = (_row(supabase, "products", row["product_id"]) or {}).get("name")
            name = name or "An item"
            raise HTTPException(status_code=400, detail=f"{name} is out of stock" if have <= 0 else f"Only {have} of {name} left in stock")


def _adjust(supabase: Any, table: str, id_: Any, delta: int) -> None:
    for _ in range(4):  # optimistic retry so two orders at once cannot overwrite each other
        row = _row(supabase, table, id_)
        if not row:
            return
        cur = int(row.get("stock") or 0)
        new = max(cur + delta, 0)
        done = supabase.table(table).update({"stock": new}).eq("id", id_).eq("stock", row.get("stock") or 0).execute().data
        if done:
            if cur + delta < 0:
                logger.warning("%s %s oversold by %s", table, id_, -(cur + delta))
            return


def _items(supabase: Any, order_id: int) -> List[dict]:
    try:
        return supabase.table("shop_order_items").select("product_id, quantity, listing_id").eq("order_id", order_id).execute().data or []
    except Exception:  # noqa: BLE001  (listing_id column not added yet)
        return supabase.table("shop_order_items").select("product_id, quantity").eq("order_id", order_id).execute().data or []


def take_stock(supabase: Any, order_id: int) -> None:
    """Call once when an order's payment is confirmed. Safe to call twice."""
    try:
        claimed = supabase.table("shop_orders").update({"stock_taken": True}).eq("id", order_id).eq("stock_taken", False).execute().data
        if not claimed:
            return
        for it in _items(supabase, order_id):
            if it.get("listing_id"):
                _adjust(supabase, "product_listings", it["listing_id"], -int(it["quantity"]))
            else:
                _adjust(supabase, "products", it["product_id"], -int(it["quantity"]))
    except Exception as exc:  # noqa: BLE001
        logger.warning("take_stock skipped for order %s: %s", order_id, exc)


def restore_stock(supabase: Any, order_id: int) -> None:
    """Call when an order is cancelled or refunded. Only puts back what was taken."""
    try:
        claimed = supabase.table("shop_orders").update({"stock_taken": False}).eq("id", order_id).eq("stock_taken", True).execute().data
        if not claimed:
            return
        for it in _items(supabase, order_id):
            if it.get("listing_id"):
                _adjust(supabase, "product_listings", it["listing_id"], int(it["quantity"]))
            else:
                _adjust(supabase, "products", it["product_id"], int(it["quantity"]))
    except Exception as exc:  # noqa: BLE001
        logger.warning("restore_stock skipped for order %s: %s", order_id, exc)
