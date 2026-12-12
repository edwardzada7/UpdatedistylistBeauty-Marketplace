"""Flat-rate travel destinations (e.g. Lagos 800, Abuja 1500) a provider offers for home/travel bookings.
Needs migrations/phase86_travel_rates.sql."""
import logging
from typing import Any, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger("travel_rates")
MAX_RATES = 30


class RateBody(BaseModel):
    destination: str = Field(..., min_length=2, max_length=60)
    fee: float = Field(..., ge=0, le=1_000_000)
    active: Optional[bool] = True


def lookup_rate(supabase: Any, provider_user_id: int, rate_id: int) -> Optional[dict]:
    """The active rate for this provider, or None. Used when a booking is created."""
    try:
        rows = (supabase.table("provider_travel_rates").select("*").eq("id", rate_id)
                .eq("provider_user_id", provider_user_id).eq("active", True).limit(1).execute().data or [])
        return rows[0] if rows else None
    except Exception as e:  # noqa: BLE001
        logger.warning("travel rate lookup failed: %s", e)
        return None


def register_travel_rate_routes(api_router: APIRouter, supabase: Any) -> None:
    def me(authorization: Optional[str]) -> dict:
        auth_id = _current_auth_id(authorization)
        if not auth_id:
            raise HTTPException(status_code=401, detail="Please sign in")
        rows = supabase.table("users").select("id, role").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="User not found")
        return rows[0]

    def clean(r: dict) -> dict:
        return {"id": r["id"], "destination": r.get("destination"), "fee": float(r.get("fee") or 0),
                "active": bool(r.get("active", True))}

    @api_router.get("/providers/{user_id}/travel-rates")
    def public_rates(user_id: int):
        try:
            rows = (supabase.table("provider_travel_rates").select("*").eq("provider_user_id", user_id)
                    .eq("active", True).order("destination").execute().data or [])
        except Exception:  # noqa: BLE001  (table not created yet)
            return []
        return [clean(r) for r in rows]

    @api_router.get("/travel-rates/mine")
    def my_rates(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        try:
            rows = (supabase.table("provider_travel_rates").select("*").eq("provider_user_id", u["id"])
                    .order("destination").execute().data or [])
        except Exception:  # noqa: BLE001
            return []
        return [clean(r) for r in rows]

    @api_router.post("/travel-rates")
    def add_rate(body: RateBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        name = body.destination.strip()
        if len(name) < 2:
            raise HTTPException(status_code=400, detail="Enter a destination")
        existing = supabase.table("provider_travel_rates").select("id, destination").eq("provider_user_id", u["id"]).execute().data or []
        if len(existing) >= MAX_RATES:
            raise HTTPException(status_code=400, detail=f"You can add up to {MAX_RATES} destinations")
        if any((e.get("destination") or "").strip().lower() == name.lower() for e in existing):
            raise HTTPException(status_code=409, detail=f"{name} is already in your list. Edit it instead.")
        res = supabase.table("provider_travel_rates").insert(
            {"provider_user_id": u["id"], "destination": name, "fee": body.fee, "active": body.active is not False}).execute()
        return clean(res.data[0])

    @api_router.put("/travel-rates/{rate_id}")
    def edit_rate(rate_id: int, body: RateBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        res = (supabase.table("provider_travel_rates")
               .update({"destination": body.destination.strip(), "fee": body.fee, "active": body.active is not False})
               .eq("id", rate_id).eq("provider_user_id", u["id"]).execute())
        if not res.data:
            raise HTTPException(status_code=404, detail="Destination not found")
        return clean(res.data[0])

    @api_router.delete("/travel-rates/{rate_id}")
    def delete_rate(rate_id: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        supabase.table("provider_travel_rates").delete().eq("id", rate_id).eq("provider_user_id", u["id"]).execute()
        return {"ok": True}
