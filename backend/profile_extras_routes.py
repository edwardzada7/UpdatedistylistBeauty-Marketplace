"""Provider profile extras: opening times, map location, work photos, and dashboard layout.

- Opening times come from the weekly hours the provider already set (provider_availability).
- The map shows only when the provider allows it (show_location). Default: on for businesses, off for individuals,
  because some individual providers work from home. Home-visit-only providers have no public address.
- Work photos are a small gallery separate from the feed (max MAX_PHOTOS), stored in Supabase storage; we keep the URL.
- Dashboard layout: the provider's own card order and hidden cards, saved so web and mobile match.
"""
import logging
import re
import os
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import Depends, Header, HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
WAT = timezone(timedelta(hours=1))
MAX_PHOTOS = int(os.environ.get("MAX_WORK_PHOTOS", "8"))
DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
CARD_IDS = {"queue", "events", "wallet", "transactions", "services", "availability", "staff", "feed", "promote", "shopphotos", "orders", "growth", "shop", "myevents", "bookings", "stats"}


class PhotoIn(BaseModel):
    url: str = Field(..., min_length=10, max_length=600)
    caption: Optional[str] = Field(None, max_length=140)


class AccountTypeIn(BaseModel):
    account_type: str = Field(..., pattern="^(individual|business|creator|event_planner)$")


class LocationIn(BaseModel):
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    location_address: Optional[str] = Field(None, max_length=300)
    area_id: Optional[int] = None
    country_code: Optional[str] = Field(None, max_length=8)
    region: Optional[str] = Field(None, max_length=80)
    city: Optional[str] = Field(None, max_length=80)


class TravelIn(BaseModel):
    travel_radius_km: Optional[float] = Field(None, ge=0, le=500)
    travel_fee_per_km: Optional[float] = Field(None, ge=0, le=100000)


class ReturnPolicyIn(BaseModel):
    policy: Optional[str] = None
    window_days: Optional[int] = None
    shipping_note: Optional[str] = None


DEFAULT_RETURN_POLICY = (
    "Returns are accepted within 7 days of delivery if the item arrived damaged, faulty or is not what you ordered. "
    "Items must be unused and in their original packaging. Message the seller in the app to start a return. "
    "For health and hygiene reasons, opened beauty products can only be returned if they are faulty."
)
DEFAULT_SHIPPING_NOTE = "Delivery is arranged directly with the seller after you order. Message the seller in the app to confirm delivery area, fee and timing."
DEFAULT_RETURN_DAYS = 7
MAX_POLICY_CHARS = 1500


class PrefsIn(BaseModel):
    show_location: Optional[bool] = None
    dashboard_layout: Optional[dict] = None


def _hhmm(v) -> str:
    return str(v or "")[:5]


def register_profile_extras_routes(api_router, supabase, admin_dep, current_auth_id):
    storage_prefix = os.environ.get("SUPABASE_URL", "").rstrip("/") + "/storage/v1/object/public/"

    def first(q):
        r = q.limit(1).execute().data
        return r[0] if r else None

    def heal(auth_id: str) -> bool:
        """Provider rows made by the web sign up have no auth_id yet. Fill it in so every auth_id lookup works."""
        try:
            if first(supabase.table("stylists").select("id").eq("auth_id", auth_id)):
                return True
            u = first(supabase.table("users").select("id").eq("auth_id", auth_id))
            if not u:
                return False
            row = first(supabase.table("stylists").select("id").eq("user_id", u["id"]))
            if not row:
                return False
            supabase.table("stylists").update({"auth_id": auth_id}).eq("id", row["id"]).execute()
            return True
        except Exception as e:  # noqa: BLE001
            logger.warning("[extras] could not link provider row to auth_id: %s", e)
            return False

    def is_provider(auth_id: str) -> bool:
        return heal(auth_id)

    def hours_for(auth_id: str):
        try:
            rows = supabase.table("provider_availability").select("day_of_week,is_active,start_time,end_time").eq("provider_id", auth_id).execute().data or []
        except Exception:  # noqa: BLE001
            return [], None
        by_day = {r["day_of_week"]: r for r in rows}
        out = []
        for d in [1, 2, 3, 4, 5, 6, 0]:  # Monday first
            r = by_day.get(d)
            on = bool(r and r.get("is_active") and r.get("start_time") and r.get("end_time"))
            out.append({"day": d, "name": DAY_NAMES[d], "open": on, "start": _hhmm(r.get("start_time")) if on else None, "end": _hhmm(r.get("end_time")) if on else None})
        now = datetime.now(WAT)
        today = by_day.get((now.weekday() + 1) % 7)
        open_now = None
        if rows:
            open_now = bool(today and today.get("is_active") and _hhmm(today.get("start_time")) <= now.strftime("%H:%M") < _hhmm(today.get("end_time")))
        return out, open_now

    @api_router.get("/providers/{auth_id}/extras")
    def extras(auth_id: str):
        """Public: opening times, work photos and (if allowed) map location for a provider profile."""
        hours, open_now = hours_for(auth_id)
        photos = []
        try:
            photos = [{"id": p["id"], "url": p["url"], "caption": p.get("caption")} for p in
                      (supabase.table("provider_work_photos").select("id,url,caption").eq("auth_id", auth_id).order("position").order("id").execute().data or [])]
        except Exception:  # noqa: BLE001
            pass
        location = None
        try:
            st = first(supabase.table("stylists").select("provider_type,location_address,latitude,longitude,business_name,user_id").eq("auth_id", auth_id))
            if st:
                prefs = first(supabase.table("provider_prefs").select("show_location").eq("auth_id", auth_id)) or {}
                u = first(supabase.table("users").select("account_type,latitude,longitude").eq("auth_id", auth_id)) or {}
                is_business = st.get("provider_type") == "business" or u.get("account_type") == "business"
                show = prefs.get("show_location")
                if show is None:
                    show = is_business
                lat = u.get("latitude") if u.get("latitude") is not None else st.get("latitude")
                lng = u.get("longitude") if u.get("longitude") is not None else st.get("longitude")
                if show and lat is not None and lng is not None:
                    location = {"latitude": float(lat), "longitude": float(lng), "address": st.get("location_address"), "name": st.get("business_name")}
        except Exception as e:  # noqa: BLE001
            logger.warning("[extras] location lookup failed: %s", e)
        return {"hours": hours, "open_now": open_now, "work_photos": photos, "location": location, "max_photos": MAX_PHOTOS}

    @api_router.get("/me/account-type")
    def get_account_type(authorization: Optional[str] = Header(None)):
        """Individual or business. A provider counts as business if either record says so."""
        uid = current_auth_id(authorization)
        heal(uid)
        u = first(supabase.table("users").select("account_type").eq("auth_id", uid)) or {}
        st = first(supabase.table("stylists").select("provider_type").eq("auth_id", uid)) or {}
        biz = u.get("account_type") == "business" or st.get("provider_type") == "business"
        # account_type drives KYC (individual/business); provider_type adds the Content Creator label.
        return {"account_type": "business" if biz else "individual", "provider_type": st.get("provider_type") if st.get("provider_type") in ("creator", "event_planner") else ("business" if biz else "individual")}

    @api_router.put("/me/account-type")
    def set_account_type(body: AccountTypeIn, authorization: Optional[str] = Header(None)):
        """Keeps users.account_type and stylists.provider_type in step."""
        uid = current_auth_id(authorization)
        heal(uid)
        current = first(supabase.table("stylists").select("id,provider_type").eq("auth_id", uid)) or {}
        now_type = current.get("provider_type") or "individual"
        if body.account_type != now_type:
            # The type is chosen at sign up and cannot be switched. The only change allowed is the sign-up step itself:
            # a brand-new, still-"individual" account being marked as a Content Creator, before it has any bookings.
            new_account = False
            if now_type == "individual" and body.account_type in ("creator", "event_planner"):
                try:
                    new_account = not (supabase.table("bookings").select("id").eq("provider_id", uid).limit(1).execute().data or [])
                except Exception:  # noqa: BLE001
                    new_account = False
            if not new_account:
                raise HTTPException(status_code=409, detail="Your account type was set when you signed up and cannot be changed.")
        # A Content Creator is a provider type; their KYC and users.account_type stay "individual".
        supabase.table("users").update({"account_type": "individual" if body.account_type in ("creator", "event_planner") else body.account_type}).eq("auth_id", uid).execute()
        try:
            supabase.table("stylists").update({"provider_type": body.account_type}).eq("auth_id", uid).execute()
        except Exception as e:  # noqa: BLE001
            logger.warning("[account-type] stylists update failed: %s", e)
        return {"account_type": body.account_type}

    @api_router.put("/me/location")
    def set_location(body: LocationIn, authorization: Optional[str] = Header(None)):
        """Saves the person's own location/area (customers and providers) without needing direct table access."""
        uid = current_auth_id(authorization)
        data = body.dict(exclude_unset=True)
        if not data:
            return {"ok": True}
        # Save the whole set; if one column is unhappy, keep saving the rest so a person is never stuck.
        skipped = []
        try:
            supabase.table("users").update(data).eq("auth_id", uid).execute()
        except Exception as e:  # noqa: BLE001
            logger.warning("[location] bulk users update failed: %s", e)
            saved = 0
            last = str(e)
            for k, v in data.items():
                try:
                    supabase.table("users").update({k: v}).eq("auth_id", uid).execute()
                    saved += 1
                except Exception as e2:  # noqa: BLE001
                    skipped.append(k)
                    last = str(e2)
                    logger.warning("[location] users.%s failed: %s", k, e2)
            if not saved:
                raise HTTPException(status_code=500, detail=f"Could not save location: {last[:200]}")
        if is_provider(uid):
            st = {k: v for k, v in data.items() if k in ("latitude", "longitude", "location_address")}
            if st:
                try:
                    supabase.table("stylists").update(st).eq("auth_id", uid).execute()
                except Exception as e:  # noqa: BLE001
                    logger.warning("[location] stylists update failed: %s", e)
        return {"ok": True, "skipped": skipped}

    @api_router.get("/me/travel-range")
    def get_travel(authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        st = first(supabase.table("stylists").select("travel_radius_km,travel_fee_per_km").eq("auth_id", uid)) or {}
        return {"travel_radius_km": st.get("travel_radius_km"), "travel_fee_per_km": st.get("travel_fee_per_km")}

    @api_router.put("/me/travel-range")
    def set_travel(body: TravelIn, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        if not is_provider(uid):
            raise HTTPException(status_code=403, detail="Only providers can set a home service range")
        supabase.table("stylists").update(body.dict(exclude_unset=True)).eq("auth_id", uid).execute()
        return {"ok": True}

    def policy_for(auth_id: str) -> dict:
        row = {}
        try:
            row = first(supabase.table("provider_prefs").select("return_policy,return_window_days,shipping_note").eq("auth_id", auth_id)) or {}
        except Exception:  # noqa: BLE001 - column not added yet: try without the newest column
            try:
                row = first(supabase.table("provider_prefs").select("return_policy,return_window_days").eq("auth_id", auth_id)) or {}
            except Exception:  # noqa: BLE001
                row = {}
        ship = (row.get("shipping_note") or "").strip()
        text = (row.get("return_policy") or "").strip()
        days = row.get("return_window_days")
        custom = bool(text) or days is not None
        if days is None:
            days = DEFAULT_RETURN_DAYS
        if not text:
            text = DEFAULT_RETURN_POLICY if days > 0 else "This seller does not accept returns, except for items that arrive damaged or wrong."
        return {"policy": text, "window_days": days, "is_default": not custom,
                "shipping_note": ship or DEFAULT_SHIPPING_NOTE, "shipping_is_default": not ship}

    @api_router.get("/providers/{auth_id}/return-policy")
    def public_return_policy(auth_id: str):
        """Public: the seller's shop return policy (or the platform default)."""
        return policy_for(auth_id)

    @api_router.get("/me/return-policy")
    def my_return_policy(authorization: Optional[str] = Header(None)):
        return policy_for(current_auth_id(authorization))

    @api_router.put("/me/return-policy")
    def set_return_policy(body: ReturnPolicyIn, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        if not is_provider(uid):
            raise HTTPException(status_code=403, detail="Only providers can set a shop return policy")
        row = {"auth_id": uid, "updated_at": datetime.now(timezone.utc).isoformat()}
        data = body.dict(exclude_unset=True)
        if "policy" in data:
            text = (data["policy"] or "").strip()
            if len(text) > MAX_POLICY_CHARS:
                raise HTTPException(status_code=400, detail=f"Keep your return policy under {MAX_POLICY_CHARS} characters")
            row["return_policy"] = text or None
        if "shipping_note" in data:
            note = (data["shipping_note"] or "").strip()
            if len(note) > MAX_POLICY_CHARS:
                raise HTTPException(status_code=400, detail=f"Keep your shipping note under {MAX_POLICY_CHARS} characters")
            row["shipping_note"] = note or None
        if "window_days" in data:
            d = data["window_days"]
            if d is not None and not (0 <= d <= 30):
                raise HTTPException(status_code=400, detail="Return window must be between 0 and 30 days")
            row["return_window_days"] = d
        try:
            supabase.table("provider_prefs").upsert(row, on_conflict="auth_id").execute()
        except Exception as e:  # noqa: BLE001
            logger.warning("[return-policy] save failed: %s", e)
            raise HTTPException(status_code=503, detail="Could not save yet. Please try again shortly.") from e
        return {"ok": True, **policy_for(uid)}

    @api_router.get("/provider/prefs")
    def get_prefs(authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        row = first(supabase.table("provider_prefs").select("show_location,dashboard_layout").eq("auth_id", uid)) or {}
        # top-level order/hidden = the website's layout; "app" = the phone app's own layout (the two have different cards)
        return {"show_location": row.get("show_location"), "dashboard_layout": row.get("dashboard_layout") or {"order": [], "hidden": []}}

    @api_router.put("/provider/prefs")
    def put_prefs(body: PrefsIn, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        row = {"auth_id": uid, "updated_at": datetime.now(timezone.utc).isoformat()}
        data = body.dict(exclude_unset=True)
        if "show_location" in data:
            row["show_location"] = data["show_location"]
        if "dashboard_layout" in data:
            lay = data["dashboard_layout"] or {}
            ok = lambda c: isinstance(c, str) and re.fullmatch(r"[a-z0-9_\-]{1,32}", c) is not None  # noqa: E731
            order = list(dict.fromkeys(c for c in (lay.get("order") or []) if ok(c)))[:40]
            hidden = list(dict.fromkeys(c for c in (lay.get("hidden") or []) if ok(c)))[:40]
            existing = (first(supabase.table("provider_prefs").select("dashboard_layout").eq("auth_id", uid)) or {}).get("dashboard_layout") or {}
            if lay.get("platform") == "app":
                new_layout = {**existing, "app": {"order": order, "hidden": hidden}}
            else:
                new_layout = {**existing, "order": order, "hidden": hidden}
            row["dashboard_layout"] = new_layout
        try:
            supabase.table("provider_prefs").upsert(row, on_conflict="auth_id").execute()
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=503, detail="Could not save yet. Please try again shortly.") from e
        return {"ok": True, **{k: row.get(k) for k in ("show_location", "dashboard_layout") if k in row}}

    @api_router.post("/provider/work-photos")
    def add_photo(body: PhotoIn, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        if not is_provider(uid):
            raise HTTPException(status_code=403, detail="Only providers can add work photos")
        if not body.url.startswith(storage_prefix) or "/" + uid + "/" not in body.url:
            raise HTTPException(status_code=400, detail="Upload the photo through the app first")
        count = len(supabase.table("provider_work_photos").select("id").eq("auth_id", uid).execute().data or [])
        if count >= MAX_PHOTOS:
            raise HTTPException(status_code=409, detail=f"You can show up to {MAX_PHOTOS} photos. Remove one to add another.")
        row = supabase.table("provider_work_photos").insert({"auth_id": uid, "url": body.url, "caption": (body.caption or "").strip() or None, "position": count}).execute().data[0]
        return {"id": row["id"], "url": row["url"], "caption": row.get("caption")}

    @api_router.delete("/provider/work-photos/{photo_id}")
    def delete_photo(photo_id: int, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        supabase.table("provider_work_photos").delete().eq("id", photo_id).eq("auth_id", uid).execute()
        return {"ok": True}

    @api_router.delete("/admin/work-photos/{photo_id}", dependencies=[Depends(admin_dep)])
    def admin_delete_photo(photo_id: int):
        supabase.table("provider_work_photos").delete().eq("id", photo_id).execute()
        return {"ok": True}

    return None
