"""Safety: SOS button, check-ins, emergency contact, admin alert list, and the automatic safety check for home-service visits.

- SOS: from an active booking, sends the person's location + booking details to the iStylist safety team (email to
  SAFETY_ALERT_EMAILS, shown in Admin > Safety) and to the person's emergency contact by email. It deliberately does NOT
  notify the other party in the booking (that could escalate a dangerous situation).
- Check-in: provider taps "I've arrived" (customer is told) and "I'm safe" during the session.
- Safety check: for home-service bookings, 10 minutes after the start the provider is asked to tap "I'm safe". If there is no
  check-in of any kind 20 minutes later, an alert is raised for the safety team to call them.
"""
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, Header, HTTPException
from pydantic import BaseModel, Field

from email_templates import esc, safety_alert_email

logger = logging.getLogger(__name__)
EMERGENCY_NUMBER = os.environ.get("EMERGENCY_NUMBER", "112")
SAFETY_CHECK_AFTER_MIN = int(os.environ.get("SAFETY_CHECK_AFTER_MIN", "10"))
SAFETY_ESCALATE_AFTER_MIN = int(os.environ.get("SAFETY_ESCALATE_AFTER_MIN", "20"))


class SosIn(BaseModel):
    booking_id: Optional[int] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    message: Optional[str] = Field(None, max_length=500)


class CheckinIn(BaseModel):
    booking_id: int
    kind: str  # arrived | safe | done
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class ContactIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    phone: str = Field(..., min_length=7, max_length=30)
    email: Optional[str] = Field(None, max_length=120)


class ResolveIn(BaseModel):
    note: Optional[str] = Field(None, max_length=500)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _maps(lat, lng) -> str:
    return f"https://www.google.com/maps?q={lat},{lng}" if lat is not None and lng is not None else ""


def register_safety_routes(api_router, supabase, admin_dep, current_auth_id, create_notification, send_email):
    def em_for(auth_id: str) -> str:
        """Local emergency number for the user's country (env EMERGENCY_NUMBER still overrides)."""
        try:
            from countries_routes import emergency_number_for
            return emergency_number_for(supabase, auth_id)
        except Exception:
            return EMERGENCY_NUMBER

    def first(q):
        r = q.limit(1).execute().data
        return r[0] if r else None

    def booking_for(booking_id: int, auth_id: str):
        b = first(supabase.table("bookings").select("*").eq("id", booking_id))
        if not b or auth_id not in (b.get("customer_auth_id"), b.get("provider_id")):
            raise HTTPException(status_code=404, detail="Booking not found")
        return b

    def user_of(auth_id):
        return first(supabase.table("users").select("name,phone,email").eq("auth_id", auth_id)) or {}

    def send_alert_emails(subject: str, lines: list, extra_to: Optional[str] = None):
        recipients = [e.strip() for e in (os.environ.get("SAFETY_ALERT_EMAILS") or "").split(",") if e.strip()]
        if extra_to:
            recipients.append(extra_to)
        subject, html, text = safety_alert_email(subject, lines)
        for to in recipients:
            try:
                send_email(to, subject, html, text)
            except Exception as exc:  # noqa: BLE001
                logger.warning("safety email failed: %s", type(exc).__name__)

    def describe(alert: dict, b: Optional[dict], u: dict) -> list:
        lines = [f"<b>{'SOS' if alert['kind'] == 'sos' else 'Missed safety check'}</b> from {esc(u.get('name') or 'a user')} ({esc(alert.get('role') or 'user')})",
                 f"Phone: {esc(u.get('phone') or 'not on file')}",
                 f"Email: {esc(u.get('email') or 'not on file')}"]
        if alert.get("message"):
            lines.append(f"Message: {esc(alert['message'])}")
        if alert.get("latitude") is not None:
            lines.append(f"Location{' (last known, from an earlier check-in)' if alert.get('_last_known') else ''}: {_maps(alert['latitude'], alert['longitude'])}")
        else:
            lines.append("Location: not available (location sharing was off)")
        if b:
            other = b.get("customer_auth_id") if alert.get("role") == "provider" else b.get("provider_id")
            if other:
                o = user_of(other)
                lines.append(f"Other person in the booking: {esc(o.get('name') or 'unknown')}, {esc(o.get('phone') or 'no phone on file')}")
            lines.append(f"Booking #{b['id']} on {esc(b.get('booking_date'))} at {esc(str(b.get('booking_time'))[:5])}"
                         + (f", address: {esc(b.get('customer_address'))}" if b.get("customer_address") else ""))
        lines.append(f"Time: {esc(_now().isoformat())}")
        return lines

    @api_router.post("/safety/sos")
    def sos(payload: SosIn, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        b = booking_for(payload.booking_id, auth_id) if payload.booking_id else None
        role = None
        if b:
            role = "provider" if b.get("provider_id") == auth_id else "customer"
        lat, lng, last_known = payload.latitude, payload.longitude, False
        if lat is None or lng is None:
            # No GPS right now: use the last place this person checked in from
            try:
                prev = first(supabase.table("booking_checkins").select("latitude,longitude").eq("user_auth_id", auth_id)
                             .not_.is_("latitude", "null").order("created_at", desc=True).limit(1))
                if prev and prev.get("latitude") is not None:
                    lat, lng, last_known = prev["latitude"], prev["longitude"], True
            except Exception as exc:  # noqa: BLE001
                logger.warning("last-known location lookup failed: %s", exc)
        row = {"kind": "sos", "booking_id": payload.booking_id, "user_auth_id": auth_id, "role": role,
               "latitude": lat, "longitude": lng, "message": (payload.message or "").strip() or None}
        try:
            alert = supabase.table("safety_alerts").insert(row).execute().data[0]
        except Exception as exc:  # noqa: BLE001
            logger.error("SOS insert failed: %s", exc)
            raise HTTPException(status_code=503, detail=f"Could not record the alert. Please call {em_for(auth_id)} now.") from exc
        u = user_of(auth_id)
        contact = first(supabase.table("emergency_contacts").select("*").eq("auth_id", auth_id)) or {}
        lines = describe({**alert, "_last_known": last_known}, b, u)
        send_alert_emails(f"SOS ALERT: {u.get('name') or 'iStylist user'}", lines, contact.get("email") or None)
        return {"ok": True, "alert_id": alert["id"], "emergency_number": em_for(auth_id),
                "contact_notified": bool(contact.get("email")), "has_contact": bool(contact.get("phone") or contact.get("email")),
                "contact_phone": contact.get("phone")}

    @api_router.post("/safety/checkin")
    async def checkin(payload: CheckinIn, authorization: Optional[str] = Header(None)):
        if payload.kind not in ("arrived", "safe", "done"):
            raise HTTPException(status_code=422, detail="Invalid check-in")
        auth_id = current_auth_id(authorization)
        b = booking_for(payload.booking_id, auth_id)
        role = "provider" if b.get("provider_id") == auth_id else "customer"
        supabase.table("booking_checkins").insert({
            "booking_id": b["id"], "user_auth_id": auth_id, "role": role, "kind": payload.kind,
            "latitude": payload.latitude, "longitude": payload.longitude}).execute()
        if role == "provider" and payload.kind == "arrived" and b.get("customer_auth_id"):
            await create_notification(
                recipient_auth_id=b["customer_auth_id"], notification_type="provider_arrived", title="Your provider has arrived",
                message="Your provider has checked in at your appointment.", metadata={"booking_id": b["id"]})
        return {"ok": True}

    @api_router.get("/safety/booking/{booking_id}")
    def booking_state(booking_id: int, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        b = booking_for(booking_id, auth_id)
        rows = supabase.table("booking_checkins").select("kind,role,created_at").eq("booking_id", b["id"]).order("created_at", desc=True).limit(20).execute().data or []
        contact = first(supabase.table("emergency_contacts").select("name,phone,email").eq("auth_id", auth_id)) or {}
        return {"checkins": rows, "has_contact": bool(contact.get("phone") or contact.get("email")), "emergency_number": em_for(auth_id),
                "home_service": (b.get("service_mode") or "in_store") != "in_store"}

    @api_router.get("/safety/emergency-contact")
    def get_contact(authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        return {"contact": first(supabase.table("emergency_contacts").select("name,phone,email").eq("auth_id", auth_id)), "emergency_number": em_for(auth_id)}

    @api_router.put("/safety/emergency-contact")
    def put_contact(payload: ContactIn, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        row = {"auth_id": auth_id, "name": payload.name.strip(), "phone": payload.phone.strip(),
               "email": (payload.email or "").strip() or None, "updated_at": _now().isoformat()}
        supabase.table("emergency_contacts").upsert(row).execute()
        return {"contact": {k: row[k] for k in ("name", "phone", "email")}}

    @api_router.get("/admin/safety-alerts", dependencies=[Depends(admin_dep)])
    def admin_alerts(status: str = "open"):
        q = supabase.table("safety_alerts").select("*").order("created_at", desc=True).limit(200)
        if status in ("open", "resolved"):
            q = q.eq("status", status)
        rows = q.execute().data or []
        out = []
        for a in rows:
            u = user_of(a["user_auth_id"])
            b = first(supabase.table("bookings").select("id,booking_date,booking_time,customer_address,service_mode").eq("id", a["booking_id"])) if a.get("booking_id") else None
            c = first(supabase.table("emergency_contacts").select("name,phone,email").eq("auth_id", a["user_auth_id"]))
            out.append({**a, "user": u, "booking": b, "emergency_contact": c, "map_url": _maps(a.get("latitude"), a.get("longitude"))})
        return {"alerts": out}

    @api_router.post("/admin/safety-alerts/{alert_id}/resolve", dependencies=[Depends(admin_dep)])
    def admin_resolve(alert_id: int, payload: ResolveIn):
        supabase.table("safety_alerts").update({"status": "resolved", "resolved_note": payload.note, "resolved_at": _now().isoformat()}).eq("id", alert_id).execute()
        return {"status": "resolved"}

    async def run_safety_checks() -> None:
        """Called every minute by the scheduler (home-service sessions only)."""
        from booking_lifecycle import appointment_start, _now_lagos  # local import: avoids a startup cycle
        try:
            bookings = supabase.table("bookings").select("*").eq("status", "confirmed").neq("service_mode", "in_store").execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.warning("safety check fetch failed: %s", exc)
            return
        now = _now_lagos()
        for b in bookings:
            try:
                start = appointment_start(b)
                prov = b.get("provider_id")
                if not start or not prov:
                    continue
                mins = (now - start).total_seconds() / 60.0
                if mins < SAFETY_CHECK_AFTER_MIN or mins > 180:
                    continue
                ci = supabase.table("booking_checkins").select("kind,role").eq("booking_id", b["id"]).eq("role", "provider").execute().data or []
                sos = supabase.table("safety_alerts").select("id,kind").eq("booking_id", b["id"]).execute().data or []
                if ci or any(a["kind"] == "sos" for a in sos):
                    continue  # provider already checked in, or raised SOS
                if not any(a["kind"] == "checkin_missed" for a in sos):
                    from booking_reminders import _existing_reminder
                    if not _existing_reminder(supabase, "safety_check", prov, b["id"]):
                        await create_notification(
                            recipient_auth_id=prov, notification_type="safety_check", title="Safety check: are you OK?",
                            message="Your home-service session has started. Please open the booking and tap \"I'm safe\". If we don't hear from you, our safety team will call you.",
                            metadata={"booking_id": b["id"], "action": "safety_checkin"})
                    if mins >= SAFETY_ESCALATE_AFTER_MIN:
                        alert = supabase.table("safety_alerts").insert({
                            "kind": "checkin_missed", "booking_id": b["id"], "user_auth_id": prov, "role": "provider",
                            "message": f"No safety check-in {int(mins)} minutes after the home-service session started."}).execute().data[0]
                        u = user_of(prov)
                        contact = first(supabase.table("emergency_contacts").select("email").eq("auth_id", prov)) or {}
                        send_alert_emails(f"Missed safety check: {u.get('name') or 'provider'}", describe(alert, b, u), None)
            except Exception as exc:  # noqa: BLE001
                logger.warning("safety check error on booking %s: %s", b.get("id"), exc)

    return run_safety_checks
