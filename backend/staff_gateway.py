"""Admin staff roles.

The owner keeps using the admin key. Staff sign in with their normal iStylist email + password and
receive a short-lived staff token that the admin screens send in the same X-ADMIN-KEY header.
This middleware checks the token, checks the staff member's role against the request path, writes an audit
row for every change they make, and then swaps in the real admin key so existing admin endpoints work unchanged.

Roles: finance, support, verification, content (owner = the admin key itself).
Needs migrations/phase72_admin_staff.sql.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import time
from typing import Any, Dict, Optional

import requests
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

logger = logging.getLogger("staff_gateway")

TOKEN_PREFIX = "stf."
TOKEN_HOURS = 12
ROLES = ("finance", "support", "verification", "content")
ROLE_LABEL = {"owner": "Owner", "finance": "Finance", "support": "Support", "verification": "Verification", "content": "Content / Marketing"}

# Paths are matched after "/api/admin/". Anything not listed is refused for staff (owner only).
_COMMON = [("GET", r"^(stats|pending-summary|me|metrics)$")]
PERMS: Dict[str, list] = {
    "finance": _COMMON + [
        ("*", r"^(earnings|platform-earnings|event-payouts|shop-payouts|withdrawals|recent-payments|wallet/recalculate)(/.*)?$"),
        ("*", r"^(settings/financial|referrals/.*|promo/.*)$"),
        ("GET", r"^recent-bookings$"),
    ],
    "support": _COMMON + [
        ("GET", r"^(users|providers)(/.*)?$"),
        ("GET", r"^(recent-bookings|reported-no-shows)$"),
        ("*", r"^(no-show/.*|reports(/.*)?|support/.*|consultations(/.*)?|safety-alerts(/.*)?|copyright/.*)$"),
        ("*", r"^[^/]+/[^/]+/moderation$"),
    ],
    "verification": _COMMON + [
        ("*", r"^(certifications(/.*)?|kyc(/.*)?)$"),
        ("GET", r"^(providers|users)(/.*)?$"),
        ("GET", r"^work-photos/.*$"),
    ],
    "content": _COMMON + [
        ("*", r"^(ads(/.*)?|backgrounds(/.*)?|username/.*|legal/.*|themes(/.*)?|broadcasts?(/.*)?|feed-posts(/.*)?|official/.*|shop-services(/.*)?)$"),
        ("*", r"^(events(/.*)?|events-review|events-settings|event-promo-tiers)$"),
        ("*", r"^(countries(/.*)?|locations/.*|email/.*)$"),
    ],
}


def _secret() -> bytes:
    return os.environ.get("ADMIN_DASH_KEY", "").encode()


def make_token(staff_id: int) -> str:
    body = base64.urlsafe_b64encode(json.dumps({"s": staff_id, "e": int(time.time()) + TOKEN_HOURS * 3600}).encode()).decode().rstrip("=")
    sig = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()
    return f"{TOKEN_PREFIX}{body}.{sig}"


def read_token(token: str) -> Optional[int]:
    try:
        body, sig = token[len(TOKEN_PREFIX):].rsplit(".", 1)
        good = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()
        if not _secret() or not hmac.compare_digest(sig, good):
            return None
        data = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        return int(data["s"]) if data["e"] > time.time() else None
    except Exception:  # noqa: BLE001
        return None


def allowed(role: str, method: str, path: str) -> bool:
    if not path.startswith("/api/admin/"):
        return False
    rest = path[len("/api/admin/"):].strip("/")
    for m, rx in PERMS.get(role, []):
        if (m == "*" or m == method) and re.match(rx, rest):
            return True
    return False


def make_gateway(supabase):
    cache: Dict[int, tuple] = {}

    def staff_row(staff_id: int) -> Optional[dict]:
        hit = cache.get(staff_id)
        if hit and time.time() - hit[0] < 30:
            return hit[1]
        rows = supabase.table("admin_staff").select("id, email, name, role, active").eq("id", staff_id).limit(1).execute().data or []
        row = rows[0] if rows else None
        cache[staff_id] = (time.time(), row)
        return row

    def write_audit(actor: str, role: str, staff_id: Optional[int], method: str, path: str, status: int) -> None:
        try:
            supabase.table("admin_audit").insert({"actor": actor, "role": role, "staff_id": staff_id, "method": method, "path": path[:300], "status": status}).execute()
        except Exception as exc:  # noqa: BLE001
            logger.warning("audit not saved: %s", exc)

    class StaffGateway:
        def __init__(self, app):
            self.app = app

        async def _deny(self, send, status: int, detail: str):
            payload = json.dumps({"detail": detail}).encode()
            await send({"type": "http.response.start", "status": status, "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode())]})
            await send({"type": "http.response.body", "body": payload})

        async def __call__(self, scope, receive, send):
            if scope["type"] != "http" or scope.get("method") == "OPTIONS" or not scope.get("path", "").startswith("/api/"):
                return await self.app(scope, receive, send)
            method, path = scope.get("method", "GET"), scope["path"]
            hdrs = [(k, v) for k, v in scope.get("headers", []) if k.lower() != b"x-staff-role"]  # never trust a client-sent role
            scope = dict(scope)
            scope["headers"] = hdrs
            given = next((v.decode("utf-8", "ignore") for k, v in hdrs if k.lower() == b"x-admin-key"), "")
            actor, role, staff_id = None, None, None

            if given.startswith(TOKEN_PREFIX):
                sid = read_token(given)
                row = None
                if sid is not None:
                    try:
                        row = await asyncio.to_thread(staff_row, sid)
                    except Exception as exc:  # noqa: BLE001
                        logger.warning("staff lookup failed: %s", exc)
                if not row or not row.get("active"):
                    return await self._deny(send, 401, "Staff session expired or access removed. Please sign in again.")
                if not allowed(row["role"], method, path):
                    return await self._deny(send, 403, f"Your role ({ROLE_LABEL.get(row['role'], row['role'])}) can't do this.")
                actor, role, staff_id = row.get("email") or f"staff-{sid}", row["role"], sid
                real = os.environ.get("ADMIN_DASH_KEY", "").encode()
                scope["headers"] = [(k, v) for k, v in hdrs if k.lower() != b"x-admin-key"] + [(b"x-admin-key", real), (b"x-staff-role", role.encode())]
            elif given and _secret() and hmac.compare_digest(given.encode(), _secret()):
                actor, role = "owner", "owner"
                scope["headers"] = hdrs + [(b"x-staff-role", b"owner")]

            if actor and method != "GET":
                status_box = {"s": 0}

                async def spy(message):
                    if message["type"] == "http.response.start":
                        status_box["s"] = message["status"]
                    await send(message)
                try:
                    await self.app(scope, receive, spy)
                finally:
                    asyncio.get_running_loop().run_in_executor(None, write_audit, actor, role, staff_id, method, path, status_box["s"])
                return
            return await self.app(scope, receive, send)

    return StaffGateway


class StaffLoginBody(BaseModel):
    email: str
    password: str


class StaffAddBody(BaseModel):
    email: str
    role: str


class StaffEditBody(BaseModel):
    role: Optional[str] = None
    active: Optional[bool] = None


def register_staff_routes(api_router: APIRouter, supabase: Any, admin_key_dep) -> None:
    attempts: Dict[str, list] = {}

    @api_router.post("/admin/staff/login")
    def staff_login(body: StaffLoginBody):
        email = body.email.strip().lower()
        now = time.time()
        recent = [t for t in attempts.get(email, []) if now - t < 300]
        if len(recent) >= 8:
            raise HTTPException(status_code=429, detail="Too many attempts. Please wait a few minutes.")
        attempts[email] = recent + [now]
        bad = HTTPException(status_code=401, detail="Invalid email or password, or this account is not staff")
        try:
            r = requests.post(
                f"{os.environ['SUPABASE_URL']}/auth/v1/token?grant_type=password",
                headers={"apikey": os.environ["SUPABASE_SERVICE_ROLE_KEY"], "Content-Type": "application/json"},
                json={"email": email, "password": body.password}, timeout=10,
            )
        except requests.RequestException:
            raise HTTPException(status_code=502, detail="Sign-in service unavailable")
        if r.status_code != 200:
            raise bad
        auth_id = (r.json().get("user") or {}).get("id")
        rows = supabase.table("admin_staff").select("id, name, email, role, active").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows or not rows[0].get("active"):
            raise bad
        s = rows[0]
        return {"token": make_token(s["id"]), "role": s["role"], "name": s.get("name") or s.get("email"), "hours": TOKEN_HOURS}

    @api_router.get("/admin/me")
    def admin_me():
        return {"ok": True}

    @api_router.get("/admin/staff")
    def staff_list(_: None = Depends(admin_key_dep)):
        try:
            rows = supabase.table("admin_staff").select("*").order("id").execute().data or []
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=500, detail="Run phase72_admin_staff.sql first")
        return {"staff": rows, "roles": list(ROLES)}

    @api_router.post("/admin/staff")
    def staff_add(body: StaffAddBody, _: None = Depends(admin_key_dep)):
        if body.role not in ROLES:
            raise HTTPException(status_code=400, detail="Unknown role")
        email = body.email.strip().lower()
        users = supabase.table("users").select("auth_id, name, email").ilike("email", email).limit(1).execute().data or []
        if not users:
            raise HTTPException(status_code=404, detail="No iStylist account with that email. Ask them to sign up in the app first.")
        u = users[0]
        res = supabase.table("admin_staff").upsert({"auth_id": u["auth_id"], "email": u.get("email") or email, "name": u.get("name"), "role": body.role, "active": True}, on_conflict="auth_id").execute()
        return {"staff": (res.data or [None])[0]}

    @api_router.put("/admin/staff/{staff_id}")
    def staff_edit(staff_id: int, body: StaffEditBody, _: None = Depends(admin_key_dep)):
        data: dict = {}
        if body.role is not None:
            if body.role not in ROLES:
                raise HTTPException(status_code=400, detail="Unknown role")
            data["role"] = body.role
        if body.active is not None:
            data["active"] = body.active
        if not data:
            raise HTTPException(status_code=400, detail="Nothing to change")
        res = supabase.table("admin_staff").update(data).eq("id", staff_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Staff member not found")
        return {"staff": res.data[0]}

    @api_router.get("/admin/audit")
    def audit(limit: int = Query(100, le=500), _: None = Depends(admin_key_dep)):
        rows = supabase.table("admin_audit").select("*").order("id", desc=True).limit(limit).execute().data or []
        return {"entries": rows}
