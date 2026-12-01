"""Provider profile extras: opening times, map location, work photos, and dashboard layout.

- Opening times come from the weekly hours the provider already set (provider_availability).
- The map shows only when the provider allows it (show_location). Default: on for businesses, off for individuals,
  because some individual providers work from home. Home-visit-only providers have no public address.
- Work photos are a small gallery separate from the feed (max MAX_PHOTOS), stored in Supabase storage; we keep the URL.
- Dashboard layout: the provider's own card order and hidden cards, saved so web and mobile match.
"""
import logging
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
    account_type: str = Field(..., pattern="^(individual|business)$")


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

    def is_provider(auth_id: str) -> bool:
        return bool(first(supabase.table("stylists").select("id").eq("auth_id", auth_id)))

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
        u = first(supabase.table("users").select("account_type").eq("auth_id", uid)) or {}
        st = first(supabase.table("stylists").select("provider_type").eq("auth_id", uid)) or {}
        biz = u.get("account_type") == "business" or st.get("provider_type") == "business"
        return {"account_type": "business" if biz else "individual"}

    @api_router.put("/me/account-type")
    def set_account_type(body: AccountTypeIn, authorization: Optional[str] = Header(None)):
        """Keeps users.account_type and stylists.provider_type in step."""
        uid = current_auth_id(authorization)
        supabase.table("users").update({"account_type": body.account_type}).eq("auth_id", uid).execute()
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

    @api_router.get("/provider/prefs")
    def get_prefs(authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        row = first(supabase.table("provider_prefs").select("show_location,dashboard_layout").eq("auth_id", uid)) or {}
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
            order = [c for c in (lay.get("order") or []) if c in CARD_IDS]
            hidden = [c for c in (lay.get("hidden") or []) if c in CARD_IDS]
            row["dashboard_layout"] = {"order": list(dict.fromkeys(order)), "hidden": list(dict.fromkeys(hidden))}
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
