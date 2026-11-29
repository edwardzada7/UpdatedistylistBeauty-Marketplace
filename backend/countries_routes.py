"""Countries / markets.

Each country has a currency, gateway, emergency number and timezone. Presets live in code;
admins turn a country ON/OFF (and tweak the emergency number) from Admin -> Countries, stored in
app_settings key 'countries'. Only Nigeria is on by default.

A country can only be switched on once its payments are ready (payments_ready). That flag is set in
code, per currency, only after the payment flow for that currency has been built and tested, so nobody
can be charged in the wrong currency by flipping a switch.
"""
import logging
import os
from typing import Any, Dict, List, Optional

from fastapi import Depends, Header, HTTPException
from pydantic import BaseModel

DEFAULT_COUNTRY = "NG"

PRESETS: Dict[str, Dict[str, Any]] = {
    "NG": {"name": "Nigeria", "flag": "🇳🇬", "currency": "NGN", "symbol": "₦", "dial_code": "+234", "emergency_number": "112", "timezone": "Africa/Lagos", "gateway": "paystack", "payments_ready": True},
    "GH": {"name": "Ghana", "flag": "🇬🇭", "currency": "GHS", "symbol": "GH₵", "dial_code": "+233", "emergency_number": "112", "timezone": "Africa/Accra", "gateway": "paystack", "payments_ready": False},
    "KE": {"name": "Kenya", "flag": "🇰🇪", "currency": "KES", "symbol": "KSh", "dial_code": "+254", "emergency_number": "999", "timezone": "Africa/Nairobi", "gateway": "paystack", "payments_ready": False},
    "ZA": {"name": "South Africa", "flag": "🇿🇦", "currency": "ZAR", "symbol": "R", "dial_code": "+27", "emergency_number": "112", "timezone": "Africa/Johannesburg", "gateway": "paystack", "payments_ready": False},
    "GB": {"name": "United Kingdom", "flag": "🇬🇧", "currency": "GBP", "symbol": "£", "dial_code": "+44", "emergency_number": "999", "timezone": "Europe/London", "gateway": "stripe", "payments_ready": False},
    "US": {"name": "United States", "flag": "🇺🇸", "currency": "USD", "symbol": "$", "dial_code": "+1", "emergency_number": "911", "timezone": "America/New_York", "gateway": "stripe", "payments_ready": False},
    "CA": {"name": "Canada", "flag": "🇨🇦", "currency": "CAD", "symbol": "CA$", "dial_code": "+1", "emergency_number": "911", "timezone": "America/Toronto", "gateway": "stripe", "payments_ready": False},
    "DE": {"name": "Germany", "flag": "🇩🇪", "currency": "EUR", "symbol": "€", "dial_code": "+49", "emergency_number": "112", "timezone": "Europe/Berlin", "gateway": "stripe", "payments_ready": False},
    "FR": {"name": "France", "flag": "🇫🇷", "currency": "EUR", "symbol": "€", "dial_code": "+33", "emergency_number": "112", "timezone": "Europe/Paris", "gateway": "stripe", "payments_ready": False},
}

SETTINGS_KEY = "countries"


def load_overrides(supabase) -> Dict[str, Dict[str, Any]]:
    try:
        r = supabase.table("app_settings").select("value").eq("key", SETTINGS_KEY).limit(1).execute().data or []
        if r and isinstance(r[0].get("value"), dict):
            return r[0]["value"]
    except Exception as exc:  # noqa: BLE001
        logging.warning("[countries] load failed: %s", exc)
    return {}


def merged(code: str, ov: Dict[str, Any]) -> Dict[str, Any]:
    p = dict(PRESETS[code])
    o = ov.get(code) or {}
    p["code"] = code
    p["enabled"] = bool(o.get("enabled", code == DEFAULT_COUNTRY))
    if o.get("emergency_number"):
        p["emergency_number"] = str(o["emergency_number"])[:10]
    return p


def all_countries(supabase) -> List[Dict[str, Any]]:
    ov = load_overrides(supabase)
    return [merged(c, ov) for c in PRESETS]


def country_of_auth(supabase, auth_id: str) -> Dict[str, Any]:
    """The country config for a user (Nigeria if unknown or not found)."""
    code = DEFAULT_COUNTRY
    try:
        u = supabase.table("users").select("country_code").eq("auth_id", auth_id).limit(1).execute().data or []
        if u and (u[0].get("country_code") or "").upper() in PRESETS:
            code = u[0]["country_code"].upper()
    except Exception:
        pass
    return merged(code, load_overrides(supabase))


def emergency_number_for(supabase, auth_id: str) -> str:
    env = os.environ.get("EMERGENCY_NUMBER")
    if env:
        return env
    return country_of_auth(supabase, auth_id)["emergency_number"]


class CountryUpdate(BaseModel):
    enabled: Optional[bool] = None
    emergency_number: Optional[str] = None


class MyCountry(BaseModel):
    country_code: str


def register_countries_routes(api_router, supabase, admin_dep, current_auth_id):
    def public(c: Dict[str, Any]) -> Dict[str, Any]:
        return {k: c[k] for k in ("code", "name", "flag", "currency", "symbol", "dial_code", "emergency_number", "timezone")}

    @api_router.get("/countries")
    def list_countries():
        enabled = [public(c) for c in all_countries(supabase) if c["enabled"]]
        return {"default_country": DEFAULT_COUNTRY, "countries": enabled}

    @api_router.get("/admin/countries", dependencies=[Depends(admin_dep)])
    def admin_list():
        out = []
        for c in all_countries(supabase):
            row = {k: c[k] for k in ("code", "name", "flag", "currency", "symbol", "dial_code", "emergency_number", "timezone", "gateway", "payments_ready", "enabled")}
            if c["gateway"] == "stripe":
                row["gateway_configured"] = bool(os.environ.get("STRIPE_SECRET_KEY"))
            out.append(row)
        return {"countries": out}

    @api_router.put("/admin/countries/{code}", dependencies=[Depends(admin_dep)])
    def admin_update(code: str, body: CountryUpdate):
        code = code.upper()
        if code not in PRESETS:
            raise HTTPException(404, "Unknown country")
        ov = load_overrides(supabase)
        cur = dict(ov.get(code) or {})
        if body.enabled is not None:
            if body.enabled and not PRESETS[code]["payments_ready"]:
                raise HTTPException(400, f"Payments for {PRESETS[code]['name']} ({PRESETS[code]['currency']}) aren't set up yet, so it can't be switched on. This is a safety check so nobody is charged in the wrong currency.")
            if not body.enabled and code == DEFAULT_COUNTRY:
                raise HTTPException(400, "Nigeria is the default market and can't be switched off.")
            cur["enabled"] = bool(body.enabled)
        if body.emergency_number is not None:
            num = body.emergency_number.strip()
            if num and (not num.isdigit() or len(num) > 6):
                raise HTTPException(400, "Emergency number must be digits only")
            cur["emergency_number"] = num
        ov[code] = cur
        exists = supabase.table("app_settings").select("key").eq("key", SETTINGS_KEY).limit(1).execute().data
        if exists:
            supabase.table("app_settings").update({"value": ov}).eq("key", SETTINGS_KEY).execute()
        else:
            supabase.table("app_settings").insert({"key": SETTINGS_KEY, "value": ov}).execute()
        return merged(code, ov)

    @api_router.get("/users/me/country")
    def my_country(authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        return public(country_of_auth(supabase, auth_id))

    @api_router.put("/users/me/country")
    def set_my_country(body: MyCountry, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        code = body.country_code.upper()
        if code not in PRESETS or not merged(code, load_overrides(supabase))["enabled"]:
            raise HTTPException(400, "That country isn't available yet")
        cur = country_of_auth(supabase, auth_id)["code"]
        if cur != code:
            busy = supabase.table("bookings").select("id").or_(f"provider_id.eq.{auth_id},customer_auth_id.eq.{auth_id}").in_("status", ["pending", "confirmed", "pending_payment"]).limit(1).execute().data
            if busy:
                raise HTTPException(400, "Finish or cancel your active bookings before changing country.")
        supabase.table("users").update({"country_code": code, "currency": PRESETS[code]["currency"]}).eq("auth_id", auth_id).execute()
        return public(merged(code, load_overrides(supabase)))
