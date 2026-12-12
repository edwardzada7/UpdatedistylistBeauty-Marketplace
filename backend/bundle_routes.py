"""Service packages (bundles): a provider sells several of their services together at one price.

The price can never be above the sum of the services, so a bundle is always a discount.
Needs migrations/phase78_service_bundles.sql.
"""
import logging
from typing import Any, List, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger("bundles")
MAX_BUNDLES = 20


class BundleBody(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    description: Optional[str] = Field(None, max_length=300)
    service_ids: List[int] = Field(..., min_length=2, max_length=12)
    price: float = Field(..., gt=0)
    active: bool = True


def bundle_totals(supabase: Any, service_ids: List[int]) -> dict:
    rows = supabase.table("services").select("*").in_("id", service_ids).execute().data or []
    return {
        "rows": rows,
        "sum": sum(float(r.get("price") or 0) for r in rows),
        "minutes": sum(int(r.get("duration") or 60) for r in rows),
    }


def register_bundle_routes(api_router: APIRouter, supabase: Any, parse_service: Optional[Any] = None) -> None:
    def me(authorization: Optional[str]) -> dict:
        auth_id = _current_auth_id(authorization)
        if not auth_id:
            raise HTTPException(status_code=401, detail="Please sign in")
        rows = supabase.table("users").select("id, role").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="User not found")
        return rows[0]

    def decorate(b: dict) -> dict:
        t = bundle_totals(supabase, b.get("service_ids") or [])
        price = float(b.get("price") or 0)
        def detail(r: dict) -> dict:
            """Everything a customer needs to see for one included service (services have no photo field)."""
            base = {"id": r["id"], "name": r.get("name"), "price": float(r.get("price") or 0),
                    "duration_minutes": r.get("duration") or 60}
            try:
                p = parse_service(r) if parse_service else None
            except Exception:  # noqa: BLE001
                p = None
            if p:
                base.update({"name": p.get("sub_service_name") or base["name"], "description": p.get("description"),
                             "in_store": p.get("in_store"), "home_service": p.get("home_service"),
                             "travel_service": p.get("travel_service")})
            return base
        return {**b, "services": [detail(r) for r in t["rows"]],
                "full_price": t["sum"], "saving": max(t["sum"] - price, 0), "minutes": t["minutes"]}

    def check(body: BundleBody, provider_id: int) -> None:
        ids = list(dict.fromkeys(body.service_ids))
        if len(ids) < 2:
            raise HTTPException(status_code=400, detail="Pick at least two different services")
        t = bundle_totals(supabase, ids)
        if len(t["rows"]) != len(ids):
            raise HTTPException(status_code=400, detail="One of those services was not found")
        st = supabase.table("stylists").select("id").eq("user_id", provider_id).limit(1).execute().data or []
        mine = {provider_id} | ({st[0]["id"]} if st else set())
        if any(r.get("stylist_id") not in mine for r in t["rows"]):
            raise HTTPException(status_code=403, detail="You can only bundle your own services")
        if body.price > t["sum"]:
            raise HTTPException(status_code=400, detail=f"The package price cannot be more than the services added up (₦{t['sum']:,.0f})")

    @api_router.get("/providers/{provider_id}/bundles")
    def public_bundles(provider_id: int):
        try:
            rows = supabase.table("service_bundles").select("*").eq("provider_id", provider_id).eq("active", True).order("id").execute().data or []
        except Exception as exc:  # noqa: BLE001  (table not created yet)
            logger.warning("service_bundles unavailable: %s", exc)
            return []
        return [decorate(b) for b in rows]

    @api_router.get("/me/bundles")
    def my_bundles(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        try:
            rows = supabase.table("service_bundles").select("*").eq("provider_id", u["id"]).order("id").execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("service_bundles unavailable: %s", exc)
            return []
        return [decorate(b) for b in rows]

    @api_router.post("/me/bundles", status_code=201)
    def create_bundle(body: BundleBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        check(body, u["id"])
        if len(supabase.table("service_bundles").select("id").eq("provider_id", u["id"]).execute().data or []) >= MAX_BUNDLES:
            raise HTTPException(status_code=400, detail=f"You can have at most {MAX_BUNDLES} packages")
        row = {"provider_id": u["id"], "name": body.name.strip(), "description": (body.description or "").strip() or None,
               "service_ids": list(dict.fromkeys(body.service_ids)), "price": body.price, "active": body.active}
        return decorate(supabase.table("service_bundles").insert(row).execute().data[0])

    @api_router.put("/me/bundles/{bundle_id}")
    def update_bundle(bundle_id: int, body: BundleBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        if not (supabase.table("service_bundles").select("id").eq("id", bundle_id).eq("provider_id", u["id"]).execute().data):
            raise HTTPException(status_code=404, detail="Package not found")
        check(body, u["id"])
        row = {"name": body.name.strip(), "description": (body.description or "").strip() or None,
               "service_ids": list(dict.fromkeys(body.service_ids)), "price": body.price, "active": body.active}
        return decorate(supabase.table("service_bundles").update(row).eq("id", bundle_id).execute().data[0])

    @api_router.delete("/me/bundles/{bundle_id}")
    def delete_bundle(bundle_id: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        supabase.table("service_bundles").delete().eq("id", bundle_id).eq("provider_id", u["id"]).execute()
        return {"status": "success"}
