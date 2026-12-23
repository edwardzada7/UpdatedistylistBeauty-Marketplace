"""Custom requests (phase 1).

A customer describes a job and attaches a mood board (photos/videos). Every provider who offers that service sees it in their
inbox, can apply with a price and a message, and the customer can chat with each applicant, then accept one or several.
Booking and payment of an accepted provider still goes through the normal iStylist booking flow (phase 2 will pre-fill it).
Needs migrations/phase95_custom_requests.sql."""
from __future__ import annotations

import logging
import re
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, List, Optional

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger(__name__)

MAX_MEDIA = 10


class MediaItem(BaseModel):
    url: str = Field(..., max_length=600)
    kind: str = Field(default="image")


class RequestBody(BaseModel):
    service_id: str = Field(..., min_length=2, max_length=100)
    service_name: Optional[str] = Field(default=None, max_length=600)
    service_ids: Optional[List[str]] = None  # every service asked for (first = service_id)
    sub_service_ids: Optional[List[str]] = None  # exact picks as 'service_id:sub_service_id'
    category_id: Optional[str] = Field(default=None, max_length=100)
    title: str = Field(..., min_length=3, max_length=90)
    details: Optional[str] = Field(default=None, max_length=2000)
    area_id: Optional[int] = None      # chosen from the service areas list (same list as profiles)
    address: Optional[str] = Field(default=None, max_length=200)  # street address: only the accepted provider sees it
    budget: Optional[float] = Field(default=None, ge=0, le=1_000_000_000)
    needed_by: Optional[str] = None  # YYYY-MM-DD
    needed_time: Optional[str] = None  # HH:MM (24h): the appointment time
    media: List[MediaItem] = Field(default_factory=list)


class ApplyBody(BaseModel):
    price: float = Field(..., gt=0, le=1_000_000_000)
    message: Optional[str] = Field(default=None, max_length=1500)
    media: List[MediaItem] = Field(default_factory=list)


class MessageBody(BaseModel):
    body: str = Field(..., min_length=1, max_length=1000)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


EXPIRY_DAYS = 14   # a request stops taking offers this long after it is posted
EXTEND_DAYS = 7    # "Extend" gives it this much more


def _expired(r: dict) -> bool:
    v = r.get("expires_at")
    if not v:
        return False
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)) < datetime.now(timezone.utc)
    except ValueError:
        return False


def _public(r: dict, show_address: bool = False) -> dict:
    """Providers only see the area. The street address is shown to the customer and to an accepted provider."""
    if show_address or "address" not in r:
        return r
    return {k: v for k, v in r.items() if k != "address"}


def _clean_media(items: List[MediaItem]) -> list:
    out = []
    for m in items[:MAX_MEDIA]:
        if not m.url.startswith("https://"):
            raise HTTPException(status_code=422, detail="Attachments must be uploaded files")
        out.append({"url": m.url, "kind": "video" if m.kind == "video" else "image"})
    return out


def register_custom_request_routes(api_router: APIRouter, supabase: Any) -> None:
    def me(authorization: Optional[str]) -> dict:
        auth_id = _current_auth_id(authorization)
        rows = supabase.table("users").select("id, auth_id, name, role").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="User not found")
        return rows[0]

    def notify(auth_id: str, title: str, message: str, meta: Optional[dict] = None) -> None:
        def run():
            try:
                from push_and_public import notify_user_sync
                notify_user_sync(auth_id, "custom_request", title, message, meta or {})
            except Exception as exc:  # noqa: BLE001
                logger.warning("custom request notification failed: %s", exc)
        threading.Thread(target=run, daemon=True).start()

    def _server():
        import sys
        srv = sys.modules.get("server") or sys.modules.get("__main__")
        if srv is None or not hasattr(srv, "create_booking"):
            raise HTTPException(status_code=503, detail="Booking service is not ready. Please try again shortly.")
        return srv

    def check_slot(provider_user_id: int, r: dict) -> Optional[str]:
        """The request's date and time must be a free slot in the provider's own availability. Returns a message when it is not."""
        if not (r.get("needed_by") and r.get("needed_time")):
            return None
        try:
            import asyncio
            srv = _server()
            res = asyncio.run(srv._get_available_slots_internal(provider_id=provider_user_id, requested_date=r["needed_by"], service_duration=60, staff_id=None))
            slots = res.get("slots") or []
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            logger.warning("custom request slot check skipped: %s", exc)
            return None
        if str(r["needed_time"])[:5] not in slots:
            return (f"This request is for {r['needed_by']} at {str(r['needed_time'])[:5]}, which is not open in your availability. "
                    "Open that time in your availability first, then send your offer.")
        return None

    def guard(*texts: Optional[str]) -> None:
        from contact_guard import enforce_no_contact_sharing
        for t in texts:
            if t:
                enforce_no_contact_sharing(t)  # same no phone/email/social/link rule as chat

    def has_payout_account(auth_id: str) -> bool:
        try:
            return bool(supabase.table("payout_accounts").select("auth_id").eq("auth_id", auth_id).limit(1).execute().data)
        except Exception as exc:  # noqa: BLE001
            logger.warning("payout account lookup failed: %s", exc)
            return True

    # Provider services live in the `services` table: stylist_id = the provider's users.id, category = "category|service|sub_service",
    # and a name containing "(disabled)" means switched off (see parse_service_record in server.py).
    def _offered(rows: list) -> list:
        out = []
        for r in rows:
            if "(disabled)" in (r.get("name") or ""):
                continue
            parts = (r.get("category") or "").split("|")
            if len(parts) >= 2 and parts[1]:
                out.append((r.get("stylist_id"), parts[1], parts[2] if len(parts) > 2 else ""))
        return out

    def my_service_keys(u: dict) -> set:
        """'service_id:sub_service_id' for every service this provider has switched on."""
        try:
            rows = supabase.table("services").select("stylist_id, category, name").eq("stylist_id", u["id"]).execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("provider service keys lookup failed: %s", exc)
            return set()
        return {f"{svc}:{sub}" for _, svc, sub in _offered(rows) if sub}

    def my_service_ids(u: dict) -> list:
        """Service ids (e.g. 'hair-braiders') this provider has switched on."""
        try:
            rows = supabase.table("services").select("stylist_id, category, name").eq("stylist_id", u["id"]).execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("provider services lookup failed: %s", exc)
            return []
        return sorted({svc for _, svc, _ in _offered(rows)})

    def req_services(r: dict) -> list:
        return list(dict.fromkeys([r.get("service_id")] + list(r.get("service_ids") or [])))

    def offers_request(r: dict, mine_ids: list, mine_keys: Optional[set] = None) -> bool:
        """Strict matching: a request for an exact service ('barbers:haircut') only reaches providers who offer that exact
        service. Anything picked without a sub-service (or old requests) still matches on the parent service."""
        subs = list(r.get("sub_service_ids") or [])
        if not subs:
            return any(x in mine_ids for x in req_services(r) if x)
        if mine_keys is None:
            return any(x in mine_ids for x in req_services(r) if x)
        exact_parents = {k.split(":")[0] for k in subs}
        loose = [x for x in req_services(r) if x and x not in exact_parents]
        return any(k in mine_keys for k in subs) or any(x in mine_ids for x in loose)

    def matching_providers(service_ids: list, exclude: str, sub_keys: Optional[list] = None) -> list:
        try:
            flt = ",".join(f"category.like.*|{x}|*" for x in service_ids if re.fullmatch(r"[A-Za-z0-9_\-]+", x or ""))
            if not flt:
                return []
            rows = supabase.table("services").select("stylist_id, category, name").or_(flt).execute().data or []
            by_prov: dict = {}
            for sid, svc, sub in _offered(rows):
                by_prov.setdefault(sid, []).append((svc, sub))
            probe = {"service_id": service_ids[0], "service_ids": service_ids, "sub_service_ids": sub_keys or []}
            ids = [pid for pid, items in by_prov.items()
                   if offers_request(probe, sorted({a for a, _ in items}), {f"{a}:{b}" for a, b in items if b})]
            if not ids:
                return []
            us = supabase.table("users").select("auth_id").in_("id", ids).execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("provider match failed: %s", exc)
            return []
        return sorted({x["auth_id"] for x in us if x.get("auth_id") and x["auth_id"] != exclude})

    def get_request(rid: int) -> dict:
        rows = supabase.table("custom_requests").select("*").eq("id", rid).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Request not found")
        return rows[0]

    def get_app(aid: int) -> dict:
        rows = supabase.table("custom_request_applications").select("*").eq("id", aid).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Application not found")
        return rows[0]

    def unread_by_app(app_ids: list, me_auth: str) -> dict:
        if not app_ids:
            return {}
        try:
            rows = (supabase.table("custom_request_messages").select("application_id").in_("application_id", app_ids)
                    .is_("read_at", "null").neq("sender_auth_id", me_auth).execute().data or [])
        except Exception:  # noqa: BLE001
            return {}
        out: dict = {}
        for r in rows:
            out[r["application_id"]] = out.get(r["application_id"], 0) + 1
        return out

    # ---------------- customer ----------------
    @api_router.post("/custom-requests", status_code=201)
    def create_request(body: RequestBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        if str(u.get("role") or "").lower() in ("provider", "stylist", "event_planner", "planner", "admin"):
            raise HTTPException(status_code=403, detail="Custom requests are for customers. Providers respond to them from Requests for you.")
        guard(body.title, body.details)
        if not body.area_id:
            raise HTTPException(status_code=422, detail="Choose your area from the list")
        found = supabase.table("service_areas").select("id, name, city").eq("id", body.area_id).limit(1).execute().data or []
        if not found:
            raise HTTPException(status_code=422, detail="Choose your area from the list")
        a_name, a_city = found[0]["name"], found[0].get("city")
        area_label = f"{a_name}, {a_city}" if a_city and a_city.lower() not in a_name.lower() else a_name
        if body.needed_by:
            try:
                datetime.fromisoformat(body.needed_by)
            except ValueError:
                raise HTTPException(status_code=422, detail="Use the date format YYYY-MM-DD")
        if body.needed_time and not re.fullmatch(r"([01]?[0-9]|2[0-3]):[0-5][0-9]", body.needed_time):
            raise HTTPException(status_code=422, detail="Use the time format HH:MM")
        if body.needed_time and not body.needed_by:
            raise HTTPException(status_code=422, detail="Pick a date as well as a time")
        all_ids = list(dict.fromkeys([body.service_id] + [x.strip() for x in (body.service_ids or []) if x and x.strip()]))[:10]
        sub_keys = list(dict.fromkeys([x.strip() for x in (body.sub_service_ids or []) if x and ":" in x and x.split(":")[0].strip() in all_ids]))[:10]
        row = {"customer_auth_id": u["auth_id"], "customer_name": u.get("name"), "category_id": body.category_id, "service_id": body.service_id,
               "service_name": body.service_name, "title": body.title.strip(), "details": (body.details or "").strip() or None,
               "area": area_label, "area_id": body.area_id, "address": (body.address or "").strip() or None, "budget": body.budget, "needed_by": body.needed_by or None,
               **({"needed_time": body.needed_time} if body.needed_time else {}),
               "media": _clean_media(body.media),
               **({"service_ids": all_ids} if len(all_ids) > 1 else {}),
               **({"sub_service_ids": sub_keys} if sub_keys else {}),
               "expires_at": (datetime.now(timezone.utc) + timedelta(days=EXPIRY_DAYS)).isoformat()}
        try:
            res = supabase.table("custom_requests").insert(row).execute()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=503, detail=f"Needs the latest database update (phase95): {exc}")
        created = res.data[0]
        targets = matching_providers(all_ids, u["auth_id"], sub_keys)
        label = body.service_name or "your service"
        for pid in targets:
            notify(pid, f"New request: {created['title'][:60]}", f"A customer needs {label}" + (f" in {created['area']}" if created.get("area") else "") + ". Open it to apply.", {"custom_request_id": created["id"]})
        return {**created, "matched": len(targets)}

    @api_router.get("/custom-requests/mine")
    def my_requests(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        try:
            rows = supabase.table("custom_requests").select("*").eq("customer_auth_id", u["auth_id"]).order("id", desc=True).limit(100).execute().data or []
        except Exception:  # noqa: BLE001  (table not created yet)
            return []
        if not rows:
            return []
        apps = supabase.table("custom_request_applications").select("id, request_id, status").in_("request_id", [r["id"] for r in rows]).neq("status", "withdrawn").execute().data or []
        unread = unread_by_app([a["id"] for a in apps], u["auth_id"])
        out = []
        for r in rows:
            mine = [a for a in apps if a["request_id"] == r["id"]]
            out.append({**r, "expired": _expired(r), "applicant_count": len(mine), "accepted_count": sum(1 for a in mine if a["status"] == "accepted"),
                        "unread": sum(unread.get(a["id"], 0) for a in mine)})
        return out

    @api_router.get("/custom-requests/inbox")
    def inbox(authorization: Optional[str] = Header(None)):
        """Open requests for the services this provider offers."""
        u = me(authorization)
        services = my_service_ids(u)
        payout = has_payout_account(u["auth_id"])
        if not services:
            return {"requests": [], "services": [], "has_payout_account": payout}
        try:
            csv = ",".join(services)
            try:  # also requests that list one of my services among several (needs phase100)
                rows = (supabase.table("custom_requests").select("*").or_(f"service_id.in.({csv}),service_ids.ov.{{{csv}}}").eq("status", "open")
                        .neq("customer_auth_id", u["auth_id"]).order("id", desc=True).limit(100).execute().data or [])
            except Exception:  # noqa: BLE001
                rows = (supabase.table("custom_requests").select("*").in_("service_id", services).eq("status", "open")
                        .neq("customer_auth_id", u["auth_id"]).order("id", desc=True).limit(100).execute().data or [])
            keys = my_service_keys(u)
            rows = [r for r in rows if not _expired(r) and offers_request(r, services, keys)]
        except Exception:  # noqa: BLE001
            return {"requests": [], "services": services, "has_payout_account": payout}
        mine = {}
        if rows:
            for a in supabase.table("custom_request_applications").select("*").eq("provider_auth_id", u["auth_id"]).in_("request_id", [r["id"] for r in rows]).execute().data or []:
                mine[a["request_id"]] = a
        unread = unread_by_app([a["id"] for a in mine.values()], u["auth_id"])
        return {"requests": [{**_public(r), "my_application": ({"id": mine[r["id"]]["id"], "status": mine[r["id"]]["status"], "price": mine[r["id"]]["price"],
                                                       "unread": unread.get(mine[r["id"]]["id"], 0)} if r["id"] in mine else None)} for r in rows],
                "services": services, "has_payout_account": payout}

    @api_router.get("/custom-requests/applied")
    def my_applications(authorization: Optional[str] = Header(None)):
        """Everything this provider applied to (kept even after the request closes)."""
        u = me(authorization)
        try:
            apps = supabase.table("custom_request_applications").select("*").eq("provider_auth_id", u["auth_id"]).order("id", desc=True).limit(100).execute().data or []
        except Exception:  # noqa: BLE001
            return []
        if not apps:
            return []
        reqs = {r["id"]: r for r in supabase.table("custom_requests").select("*").in_("id", list({a["request_id"] for a in apps})).execute().data or []}
        unread = unread_by_app([a["id"] for a in apps], u["auth_id"])
        return [{**a, "request": _public(reqs[a["request_id"]], a["status"] == "accepted"), "unread": unread.get(a["id"], 0)} for a in apps if reqs.get(a["request_id"])]

    @api_router.get("/custom-requests/unread-count")
    def unread_count(authorization: Optional[str] = Header(None)):
        u = me(authorization)
        try:
            mine_reqs = [r["id"] for r in supabase.table("custom_requests").select("id").eq("customer_auth_id", u["auth_id"]).execute().data or []]
            app_ids = [a["id"] for a in supabase.table("custom_request_applications").select("id").eq("provider_auth_id", u["auth_id"]).execute().data or []]
            if mine_reqs:
                app_ids += [a["id"] for a in supabase.table("custom_request_applications").select("id").in_("request_id", mine_reqs).execute().data or []]
        except Exception:  # noqa: BLE001
            return {"count": 0}
        return {"count": sum(unread_by_app(list(set(app_ids)), u["auth_id"]).values())}

    @api_router.get("/custom-requests/{rid}")
    def request_detail(rid: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        r = get_request(rid)
        if r["customer_auth_id"] == u["auth_id"]:
            apps = supabase.table("custom_request_applications").select("*").eq("request_id", rid).neq("status", "withdrawn").order("id").execute().data or []
            unread = unread_by_app([a["id"] for a in apps], u["auth_id"])
            return {"role": "customer", "request": {**r, "expired": _expired(r)}, "applications": [{**a, "unread": unread.get(a["id"], 0)} for a in apps]}
        mine = supabase.table("custom_request_applications").select("*").eq("request_id", rid).eq("provider_auth_id", u["auth_id"]).limit(1).execute().data or []
        offers = offers_request(r, my_service_ids(u), my_service_keys(u))
        if not mine and not offers:
            raise HTTPException(status_code=403, detail="This request is not for your services")
        unread = unread_by_app([a["id"] for a in mine], u["auth_id"])
        return {"role": "provider", "request": {**_public(r, bool(mine) and mine[0]["status"] == "accepted"), "expired": _expired(r)}, "applications": [{**a, "unread": unread.get(a["id"], 0)} for a in mine],
                "can_apply": r["status"] == "open" and not _expired(r) and (not mine or mine[0]["status"] in ("applied", "withdrawn", "declined")) and offers,
                "has_payout_account": has_payout_account(u["auth_id"])}

    def owned(rid: int, u: dict) -> dict:
        r = get_request(rid)
        if r["customer_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        return r

    @api_router.post("/custom-requests/{rid}/close")
    def close_request(rid: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        r = owned(rid, u)
        if r["status"] != "open":
            raise HTTPException(status_code=409, detail="Already closed")
        res = supabase.table("custom_requests").update({"status": "closed", "updated_at": _now()}).eq("id", rid).execute()
        return res.data[0]

    @api_router.post("/custom-requests/{rid}/extend")
    def extend_request(rid: int, authorization: Optional[str] = Header(None)):
        """Reopens a closed or expired request for another week."""
        u = me(authorization)
        r = owned(rid, u)
        if r["status"] == "cancelled":
            raise HTTPException(status_code=409, detail="This request was cancelled")
        res = supabase.table("custom_requests").update({"status": "open", "expires_at": (datetime.now(timezone.utc) + timedelta(days=EXTEND_DAYS)).isoformat(), "updated_at": _now()}).eq("id", rid).execute()
        return res.data[0]

    def decide(rid: int, aid: int, status: str, authorization: Optional[str]) -> dict:
        u = me(authorization)
        r = owned(rid, u)
        a = get_app(aid)
        if a["request_id"] != rid:
            raise HTTPException(status_code=404, detail="Application not found")
        if a["status"] not in ("applied", "declined", "accepted"):
            raise HTTPException(status_code=409, detail="This application can no longer be changed")
        if status == "accepted" and (r["status"] != "open" or _expired(r)):
            raise HTTPException(status_code=409, detail="This request is closed. Extend it first to accept more offers.")
        res = supabase.table("custom_request_applications").update({"status": status, "updated_at": _now()}).eq("id", aid).execute()
        if status == "accepted":
            notify(a["provider_auth_id"], "You were chosen", f"{u.get('name') or 'The customer'} accepted your offer for \"{r['title'][:60]}\". Open it to chat and agree the booking.", {"custom_request_id": rid, "application_id": aid})
        else:
            notify(a["provider_auth_id"], "Offer not taken", f"The customer chose not to go ahead with your offer for \"{r['title'][:60]}\".", {"custom_request_id": rid, "application_id": aid})
        return res.data[0]

    @api_router.post("/custom-requests/{rid}/applications/{aid}/accept")
    def accept_application(rid: int, aid: int, authorization: Optional[str] = Header(None)):
        return decide(rid, aid, "accepted", authorization)

    @api_router.post("/custom-requests/applications/{aid}/book")
    def book_offer(aid: int, authorization: Optional[str] = Header(None)):
        """The customer confirms an accepted offer: it becomes a normal booking (same availability check, payment, reschedule,
        cancel and completion rules as every other booking) for the date and time on the request."""
        u = me(authorization)
        apps = supabase.table("custom_request_applications").select("*").eq("id", aid).limit(1).execute().data or []
        if not apps:
            raise HTTPException(status_code=404, detail="Offer not found")
        a = apps[0]
        r = get_request(a["request_id"])
        if r["customer_auth_id"] != u["auth_id"]:
            raise HTTPException(status_code=403, detail="Not your request")
        if a["status"] != "accepted":
            raise HTTPException(status_code=409, detail="Accept the offer first")
        if a.get("booking_id"):
            return {"booking_id": a["booking_id"]}
        if not (r.get("needed_by") and r.get("needed_time")):
            raise HTTPException(status_code=422, detail="This request has no date and time. Post a new request with the date and time you need.")
        provider_user_id = a.get("provider_user_id")
        if not provider_user_id:
            raise HTTPException(status_code=409, detail="Provider not found")
        problem = check_slot(provider_user_id, r)
        if problem:
            raise HTTPException(status_code=409, detail="That time is no longer open with this provider. Ask them to open it again, or post a new request with another time.")
        srv = _server()
        svc_id = None
        try:
            svc = supabase.table("services").insert({
                "stylist_id": provider_user_id, "category": "custom|custom|custom",
                "name": f"{(r.get('service_name') or r['title'])[:60]} (custom request) (disabled)", "price": float(a["price"]), "duration": 60,
            }).execute().data[0]
            svc_id = svc["id"]
            import asyncio
            booking = asyncio.run(srv.create_booking(srv.BookingCreate(
                provider_id=provider_user_id, customer_auth_id=u["auth_id"], service_ids=[svc_id],
                booking_date=r["needed_by"], booking_time=str(r["needed_time"])[:5], status="pending_payment",
                notes=(r["title"] + (": " + r["details"] if r.get("details") else ""))[:500],
            )))
        except HTTPException:
            if svc_id:
                try:
                    supabase.table("services").delete().eq("id", svc_id).execute()
                except Exception:  # noqa: BLE001
                    pass
            raise
        except Exception as exc:  # noqa: BLE001
            if svc_id:
                try:
                    supabase.table("services").delete().eq("id", svc_id).execute()
                except Exception:  # noqa: BLE001
                    pass
            raise HTTPException(status_code=503, detail=f"Could not create the booking: {exc}")
        bid = booking["id"] if isinstance(booking, dict) else None
        try:
            supabase.table("custom_request_applications").update({"booking_id": bid}).eq("id", aid).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("could not link offer %s to booking %s (run phase102): %s", aid, bid, exc)
        notify(a["provider_auth_id"], "Booking created", f"{u.get('name') or 'The customer'} booked \"{r['title'][:60]}\" for {r['needed_by']} at {str(r['needed_time'])[:5]}. It is in your bookings once paid.", {"custom_request_id": r["id"], "booking_id": bid})
        return {"booking_id": bid}

    @api_router.post("/custom-requests/{rid}/applications/{aid}/decline")
    def decline_application(rid: int, aid: int, authorization: Optional[str] = Header(None)):
        return decide(rid, aid, "declined", authorization)

    # ---------------- provider ----------------
    @api_router.post("/custom-requests/{rid}/apply", status_code=201)
    def apply(rid: int, body: ApplyBody, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        r = get_request(rid)
        if r["customer_auth_id"] == u["auth_id"]:
            raise HTTPException(status_code=403, detail="You cannot apply to your own request")
        if r["status"] != "open" or _expired(r):
            raise HTTPException(status_code=409, detail="This request is closed")
        if not offers_request(r, my_service_ids(u), my_service_keys(u)):
            raise HTTPException(status_code=403, detail="This request is not for your services")
        if not has_payout_account(u["auth_id"]):
            raise HTTPException(status_code=409, detail="Add your payout account details first (Wallet > Payout account), then apply.")
        guard(body.message)
        slot_problem = check_slot(u["id"], r)
        if slot_problem:
            raise HTTPException(status_code=409, detail=slot_problem)
        st = supabase.table("stylists").select("business_name").eq("auth_id", u["auth_id"]).limit(1).execute().data or []
        display = st[0].get("business_name") if st else None
        row = {"request_id": rid, "provider_auth_id": u["auth_id"], "provider_user_id": u["id"], "provider_name": display or u.get("name"),
               "price": body.price, "message": (body.message or "").strip() or None, "media": _clean_media(body.media), "status": "applied", "updated_at": _now()}
        existing = supabase.table("custom_request_applications").select("*").eq("request_id", rid).eq("provider_auth_id", u["auth_id"]).limit(1).execute().data or []
        if existing:
            if existing[0]["status"] == "accepted":
                raise HTTPException(status_code=409, detail="You were already accepted for this request")
            res = supabase.table("custom_request_applications").update(row).eq("id", existing[0]["id"]).execute()
            title = "Offer updated"
        else:
            res = supabase.table("custom_request_applications").insert(row).execute()
            title = "New offer on your request"
        notify(r["customer_auth_id"], title, f"{row['provider_name'] or 'A provider'} offered ₦{body.price:,.0f} for \"{r['title'][:60]}\".", {"custom_request_id": rid, "application_id": res.data[0]["id"]})
        return res.data[0]

    @api_router.post("/custom-requests/{rid}/withdraw")
    def withdraw(rid: int, authorization: Optional[str] = Header(None)):
        u = me(authorization)
        rows = supabase.table("custom_request_applications").select("*").eq("request_id", rid).eq("provider_auth_id", u["auth_id"]).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="You have not applied")
        if rows[0]["status"] == "accepted":
            raise HTTPException(status_code=409, detail="You were accepted. Message the customer to cancel instead.")
        res = supabase.table("custom_request_applications").update({"status": "withdrawn", "updated_at": _now()}).eq("id", rows[0]["id"]).execute()
        return res.data[0]

    # ---------------- chat per application ----------------
    def chat_party(aid: int, authorization: Optional[str]) -> tuple:
        u = me(authorization)
        a = get_app(aid)
        r = get_request(a["request_id"])
        if u["auth_id"] not in (r["customer_auth_id"], a["provider_auth_id"]):
            raise HTTPException(status_code=403, detail="Not your conversation")
        return u, a, r

    @api_router.get("/custom-requests/applications/{aid}/messages")
    def list_messages(aid: int, authorization: Optional[str] = Header(None)):
        u, a, r = chat_party(aid, authorization)
        try:
            rows = supabase.table("custom_request_messages").select("*").eq("application_id", aid).order("id").limit(500).execute().data or []
        except Exception:  # noqa: BLE001
            return {"messages": [], "open": False, "me": u["auth_id"]}
        unread = [m["id"] for m in rows if m["sender_auth_id"] != u["auth_id"] and not m.get("read_at")]
        if unread:
            try:
                supabase.table("custom_request_messages").update({"read_at": _now()}).in_("id", unread).execute()
            except Exception:  # noqa: BLE001
                pass
        return {"messages": rows, "open": a["status"] in ("applied", "accepted") and r["status"] != "cancelled", "me": u["auth_id"]}

    @api_router.post("/custom-requests/applications/{aid}/messages", status_code=201)
    def send_message(aid: int, body: MessageBody, authorization: Optional[str] = Header(None)):
        u, a, r = chat_party(aid, authorization)
        if a["status"] not in ("applied", "accepted"):
            raise HTTPException(status_code=409, detail="This conversation is closed")
        text = body.body.strip()
        if not text:
            raise HTTPException(status_code=422, detail="Write a message first")
        guard(text)
        try:
            res = supabase.table("custom_request_messages").insert({"application_id": aid, "sender_auth_id": u["auth_id"], "body": text, "created_at": _now()}).execute()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=503, detail=f"Needs the latest database update (phase95): {exc}")
        other = a["provider_auth_id"] if u["auth_id"] == r["customer_auth_id"] else r["customer_auth_id"]
        notify(other, f"New message: {r['title'][:50]}", f"{u.get('name') or 'Someone'}: {text[:120]}", {"custom_request_id": r["id"], "application_id": aid, "chat": True})
        return res.data[0]
