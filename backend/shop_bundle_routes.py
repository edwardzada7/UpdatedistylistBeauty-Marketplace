"""Shop bundles: a seller sells several of their own products together at one price (never above the sum).

Checkout sends {bundle_id, quantity}; the server rebuilds the price: the bundle price is spread over the
products so the order keeps one line per product and refunds stay per item. Needs phase80_shop_bundles.sql.
"""
import logging
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger("shop_bundles")
MAX_BUNDLES = 20


class BundleLine(BaseModel):
    bundle_id: int
    quantity: int = Field(1, ge=1, le=20)


class ShopBundleBody(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    description: Optional[str] = Field(None, max_length=300)
    product_ids: List[int] = Field(..., min_length=2, max_length=12)
    price: float = Field(..., gt=0)
    active: bool = True


def _seller_of(raw: dict) -> Any:
    return raw.get("stylist_auth_id") or raw.get("seller_auth_id") or raw.get("provider_auth_id")


def make_helpers(supabase: Any, parse_product: Callable[[dict], dict]):
    def load_products(ids: List[int]) -> Dict[int, dict]:
        rows = supabase.table("products").select("*").in_("id", ids).execute().data or []
        return {int(r["id"]): parse_product(r) for r in rows}

    def decorate(b: dict) -> dict:
        ids = [int(x) for x in b.get("product_ids") or []]
        prods = load_products(ids) if ids else {}
        full = sum(prods[i]["price"] for i in ids if i in prods)
        ok = len(prods) == len(ids) and all(p.get("is_active") for p in prods.values()) and float(b["price"]) <= full + 0.001
        return {
            **b,
            "products": [{"id": i, "name": prods[i]["name"], "price": prods[i]["price"], "image": (prods[i]["image_urls"] or [None])[0],
                          "images": (prods[i]["image_urls"] or [])[:4], "description": prods[i].get("description")} for i in ids if i in prods],
            "full_price": full,
            "saving": max(full - float(b["price"]), 0),
            "available": bool(ok and b.get("active", True)),
        }

    def expand(lines: List[BundleLine], seller_must_differ: Optional[str] = None) -> List[dict]:
        """Order lines for the given bundles, with the bundle price spread over the products."""
        out: List[dict] = []
        for line in lines:
            rows = supabase.table("shop_bundles").select("*").eq("id", line.bundle_id).limit(1).execute().data or []
            if not rows:
                raise HTTPException(status_code=404, detail="A bundle in your cart no longer exists")
            d = decorate(rows[0])
            if not d["available"]:
                raise HTTPException(status_code=400, detail=f"The bundle '{d['name']}' is no longer available")
            if seller_must_differ and str(rows[0]["seller_auth_id"]) == str(seller_must_differ):
                raise HTTPException(status_code=400, detail="You cannot buy your own bundle")
            prods = d["products"]
            full = sum(p["price"] for p in prods)
            target = min(float(d["price"]), full)
            running = 0.0
            for idx, p in enumerate(prods):
                unit = round(target - running, 2) if idx == len(prods) - 1 else round(p["price"] * target / full, 2)
                running += unit
                out.append({"product_id": p["id"], "quantity": line.quantity, "unit_price": unit,
                            "total_price": round(unit * line.quantity, 2), "bundle_id": line.bundle_id})
        return out

    return decorate, expand


def register_shop_bundle_routes(api_router: APIRouter, supabase: Any, parse_product: Callable[[dict], dict]) -> Callable:
    decorate, expand = make_helpers(supabase, parse_product)

    def me(authorization: Optional[str]) -> str:
        auth_id = _current_auth_id(authorization)
        if not auth_id:
            raise HTTPException(status_code=401, detail="Please sign in")
        return auth_id

    def check(body: ShopBundleBody, auth_id: str) -> None:
        ids = list(dict.fromkeys(body.product_ids))
        if len(ids) < 2:
            raise HTTPException(status_code=400, detail="Pick at least two different products")
        rows = supabase.table("products").select("*").in_("id", ids).execute().data or []
        if len(rows) != len(ids):
            raise HTTPException(status_code=400, detail="One of those products was not found")
        if any(str(_seller_of(r)) != str(auth_id) for r in rows):
            raise HTTPException(status_code=403, detail="You can only bundle your own products")
        full = sum(parse_product(r)["price"] for r in rows)
        if body.price > full:
            raise HTTPException(status_code=400, detail=f"The bundle price cannot be more than the products added up (₦{full:,.0f})")

    def row_of(body: ShopBundleBody, auth_id: Optional[str] = None) -> dict:
        r = {"name": body.name.strip(), "description": (body.description or "").strip() or None,
             "product_ids": list(dict.fromkeys(body.product_ids)), "price": body.price, "active": body.active}
        if auth_id:
            r["seller_auth_id"] = auth_id
        return r

    @api_router.get("/shop/bundles")
    def public_bundles(seller_auth_id: Optional[str] = None, limit: int = 30):
        try:
            q = supabase.table("shop_bundles").select("*").eq("active", True)
            if seller_auth_id:
                q = q.eq("seller_auth_id", seller_auth_id)
            rows = q.order("id", desc=True).limit(min(max(limit, 1), 60)).execute().data or []
        except Exception as exc:  # noqa: BLE001  (table not created yet)
            logger.warning("shop_bundles unavailable: %s", exc)
            return []
        return [d for d in (decorate(b) for b in rows) if d["available"]]

    @api_router.get("/me/shop-bundles")
    def my_bundles(authorization: Optional[str] = Header(None)):
        auth_id = me(authorization)
        try:
            rows = supabase.table("shop_bundles").select("*").eq("seller_auth_id", auth_id).order("id").execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("shop_bundles unavailable: %s", exc)
            return []
        return [decorate(b) for b in rows]

    @api_router.post("/me/shop-bundles", status_code=201)
    def create_bundle(body: ShopBundleBody, authorization: Optional[str] = Header(None)):
        auth_id = me(authorization)
        check(body, auth_id)
        if len(supabase.table("shop_bundles").select("id").eq("seller_auth_id", auth_id).execute().data or []) >= MAX_BUNDLES:
            raise HTTPException(status_code=400, detail=f"You can have at most {MAX_BUNDLES} bundles")
        return decorate(supabase.table("shop_bundles").insert(row_of(body, auth_id)).execute().data[0])

    @api_router.put("/me/shop-bundles/{bundle_id}")
    def update_bundle(bundle_id: int, body: ShopBundleBody, authorization: Optional[str] = Header(None)):
        auth_id = me(authorization)
        if not (supabase.table("shop_bundles").select("id").eq("id", bundle_id).eq("seller_auth_id", auth_id).execute().data):
            raise HTTPException(status_code=404, detail="Bundle not found")
        check(body, auth_id)
        return decorate(supabase.table("shop_bundles").update(row_of(body)).eq("id", bundle_id).execute().data[0])

    @api_router.delete("/me/shop-bundles/{bundle_id}")
    def delete_bundle(bundle_id: int, authorization: Optional[str] = Header(None)):
        auth_id = me(authorization)
        supabase.table("shop_bundles").delete().eq("id", bundle_id).eq("seller_auth_id", auth_id).execute()
        return {"status": "success"}

    return expand
