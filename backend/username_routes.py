"""@username: claim, change, check availability and find people by username.

Rules: 3-20 characters, a-z 0-9 _ . (stored lowercase), starts with a letter or number,
no double dots, unique case-insensitively, reserved/brand words blocked, change at most once every 30 days.
Needs migrations/phase69_usernames.sql.
"""
import os
import re
import time
import requests
from datetime import datetime, timezone, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel

from consultation_routes import _admin_key, _current_auth_id

PATTERN = re.compile(r"^[a-z0-9][a-z0-9_.]{2,19}$")
CHANGE_DAYS = 30
RESERVED = {
    # the brand and its channels
    "istylist", "istylistng", "istylistapp", "istylistofficial", "istylistsupport", "istylisthq", "stylist", "istylists",
    # staff, safety and authority
    "admin", "administrator", "root", "sysadmin", "superadmin", "moderator", "mod", "staff", "team", "owner", "founder",
    "ceo", "cto", "coo", "cfo", "management", "manager", "employee", "hr", "legal", "compliance", "police", "security",
    "safety", "trust", "trustandsafety", "abuse", "report", "reports", "dispute", "disputes", "moderation",
    # support and official-sounding
    "support", "help", "helpdesk", "helpcenter", "care", "customercare", "customerservice", "service", "services",
    "official", "verified", "certified", "partner", "partners", "press", "media", "news", "careers", "jobs", "hello",
    "info", "contact", "feedback", "billing", "invoice", "invoices",
    # money
    "payment", "payments", "pay", "wallet", "withdraw", "withdrawal", "refund", "refunds", "escrow", "paystack",
    "flutterwave", "resend", "supabase", "railway", "vercel", "expo", "bank", "finance", "treasury", "commission",
    # product areas and technical names
    "api", "www", "app", "web", "mail", "email", "noreply", "no_reply", "login", "logout", "signin", "signup",
    "register", "auth", "account", "accounts", "settings", "profile", "profiles", "home", "search", "feed", "shop",
    "store", "booking", "bookings", "book", "events", "event", "tickets", "ticket", "groups", "group", "messages",
    "chat", "notifications", "dashboard", "terms", "privacy", "legal", "about", "pricing", "promo", "promotions",
    "creator", "creators", "provider", "providers", "customer", "customers", "client", "clients", "user", "users",
    "null", "undefined", "none", "anonymous", "everyone", "all", "me", "system", "test", "testing", "demo", "bot",
}
GUARDED_WORDS = ("istylist", "paystack", "flutterwave")
GUARDED_EDGES = ("admin", "support", "staff", "official", "moderator", "helpdesk", "customercare")


class UsernameBody(BaseModel):
    username: str


class ReserveBody(BaseModel):
    name: str
    note: Optional[str] = None


class AssignBody(BaseModel):
    email: str
    username: str


class UsernameLoginBody(BaseModel):
    identifier: str
    password: str


def clean(raw: Optional[str]) -> str:
    return (raw or "").strip().lstrip("@").lower()


def problem(name: str, extra: Optional[set] = None) -> Optional[str]:
    if not PATTERN.match(name):
        return "Use 3 to 20 letters, numbers, dots or underscores, starting with a letter or number."
    if ".." in name or name.endswith("."):
        return "Dots cannot be doubled or placed at the end."
    base = re.sub(r"[._]", "", name)
    core = base.rstrip("0123456789") or base  # "support123" is still "support"
    lookalike = core.replace("1", "i").replace("!", "i").replace("0", "o").replace("5", "s")
    hit = (
        name in RESERVED or base in RESERVED or core in RESERVED
        or any(w in base or w in lookalike for w in GUARDED_WORDS)
        or any(core.startswith(w) or core.endswith(w) for w in GUARDED_EDGES)
        or (extra and (name in extra or base in extra or core in extra))
    )
    if hit:
        return "That name is reserved. Please choose another."
    return None


def register_username_routes(api_router: APIRouter, supabase: Any) -> None:
    def extra_reserved() -> set:
        """Names you add yourself in the reserved_usernames table (phase70); empty if the table is missing."""
        try:
            return {str(r["name"]).lower() for r in supabase.table("reserved_usernames").select("name").execute().data or []}
        except Exception:  # noqa: BLE001
            return set()

    def me_row(auth_id: str) -> dict:
        rows = supabase.table("users").select("id, auth_id, name, username, username_changed_at").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Account not found")
        return rows[0]

    def taken(name: str, except_auth: Optional[str] = None) -> bool:
        rows = supabase.table("users").select("auth_id").eq("username", name).limit(2).execute().data or []
        return any(r.get("auth_id") != except_auth for r in rows)

    def next_change(row: dict) -> Optional[str]:
        raw = row.get("username_changed_at")
        if not raw or not row.get("username"):
            return None
        try:
            at = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        except ValueError:
            return None
        nxt = at + timedelta(days=CHANGE_DAYS)
        return nxt.isoformat() if nxt > datetime.now(timezone.utc) else None

    @api_router.get("/username/me")
    def my_username(authorization: Optional[str] = Header(None)):
        row = me_row(_current_auth_id(authorization))
        return {"username": row.get("username"), "can_change_after": next_change(row)}

    @api_router.get("/username/check")
    def check(name: str = Query(...), authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        n = clean(name)
        why = problem(n, extra_reserved())
        if why:
            return {"available": False, "reason": why}
        if taken(n, uid):
            return {"available": False, "reason": "Already taken."}
        return {"available": True, "reason": None}

    @api_router.post("/username/claim")
    def claim(body: UsernameBody, authorization: Optional[str] = Header(None)):
        uid = _current_auth_id(authorization)
        row = me_row(uid)
        n = clean(body.username)
        why = problem(n, extra_reserved())
        if why:
            raise HTTPException(status_code=400, detail=why)
        if row.get("username") == n:
            return {"username": n}
        wait = next_change(row)
        if wait:
            raise HTTPException(status_code=429, detail=f"You can change your username again after {wait[:10]}.")
        if taken(n, uid):
            raise HTTPException(status_code=409, detail="That username is already taken.")
        try:
            supabase.table("users").update({"username": n, "username_changed_at": datetime.now(timezone.utc).isoformat()}).eq("auth_id", uid).execute()
        except Exception as exc:  # noqa: BLE001
            msg = str(exc).lower()
            if "duplicate" in msg or "unique" in msg:
                raise HTTPException(status_code=409, detail="That username is already taken.")
            raise HTTPException(status_code=500, detail="Could not save (has the phase69 SQL been run?)")
        return {"username": n}

    @api_router.get("/username/search")
    def search(q: str = Query(..., min_length=1), authorization: Optional[str] = Header(None)):
        _current_auth_id(authorization)
        term = clean(q)
        if len(term) < 2:
            return {"results": []}
        rows = supabase.table("users").select("auth_id, name, username, role, profile_image_url").ilike("username", term.replace("_", "\\_") + "%").limit(15).execute().data or []
        return {"results": [{"auth_id": r["auth_id"], "name": r.get("name"), "username": r.get("username"), "role": r.get("role"), "profile_image_url": r.get("profile_image_url")} for r in rows if r.get("username")]}


    @api_router.get("/username/of/{auth_id}")
    def username_of(auth_id: str):
        """Public: just the @username of an account (shown on profiles)."""
        rows = supabase.table("users").select("username").eq("auth_id", auth_id).limit(1).execute().data or []
        return {"username": rows[0].get("username") if rows else None}

    @api_router.get("/username/available")
    def available(name: str = Query(...)):
        """Public (used on the sign-up form before an account exists)."""
        n = clean(name)
        why = problem(n, extra_reserved())
        if why:
            return {"available": False, "reason": why}
        if taken(n):
            return {"available": False, "reason": "Already taken."}
        return {"available": True, "reason": None}

    attempts: dict = {}

    @api_router.post("/username/login")
    def login_with_username(body: UsernameLoginBody):
        """Sign in with @username + password. Returns the Supabase session; always the same error on failure."""
        n = clean(body.identifier)
        key = n
        now = time.time()
        recent = [t for t in attempts.get(key, []) if now - t < 300]
        if len(recent) >= 8:
            raise HTTPException(status_code=429, detail="Too many attempts. Please wait a few minutes.")
        attempts[key] = recent + [now]
        bad = HTTPException(status_code=401, detail="Invalid username or password")
        if not PATTERN.match(n):
            raise bad
        rows = supabase.table("users").select("email").eq("username", n).limit(1).execute().data or []
        if not rows or not rows[0].get("email"):
            raise bad
        try:
            r = requests.post(
                f"{os.environ['SUPABASE_URL']}/auth/v1/token?grant_type=password",
                headers={"apikey": os.environ["SUPABASE_SERVICE_ROLE_KEY"], "Content-Type": "application/json"},
                json={"email": rows[0]["email"], "password": body.password},
                timeout=10,
            )
        except requests.RequestException:
            raise HTTPException(status_code=502, detail="Sign-in service unavailable")
        if r.status_code != 200:
            raise bad
        d = r.json()
        return {"access_token": d.get("access_token"), "refresh_token": d.get("refresh_token")}


    # ---- Admin: protect names and hand an official name to an account ----
    @api_router.get("/admin/username/reserved")
    def admin_reserved(_: None = Depends(_admin_key)):
        try:
            rows = supabase.table("reserved_usernames").select("name, note, created_at").order("name").execute().data or []
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=500, detail="Run phase70_reserved_usernames.sql first")
        return {"reserved": rows, "built_in_count": len(RESERVED)}

    @api_router.post("/admin/username/reserve")
    def admin_reserve(body: ReserveBody, _: None = Depends(_admin_key)):
        n = clean(body.name)
        if not re.match(r"^[a-z0-9][a-z0-9_.]{1,29}$", n):
            raise HTTPException(status_code=400, detail="Use letters, numbers, dots or underscores")
        try:
            supabase.table("reserved_usernames").upsert({"name": n, "note": (body.note or "")[:120] or None}).execute()
        except Exception:  # noqa: BLE001
            raise HTTPException(status_code=500, detail="Run phase70_reserved_usernames.sql first")
        owner = supabase.table("users").select("email").eq("username", n).limit(1).execute().data or []
        return {"ok": True, "name": n, "already_used_by": (owner[0].get("email") if owner else None)}

    @api_router.delete("/admin/username/reserve/{name}")
    def admin_unreserve(name: str, _: None = Depends(_admin_key)):
        supabase.table("reserved_usernames").delete().eq("name", clean(name)).execute()
        return {"ok": True}

    @api_router.post("/admin/username/assign")
    def admin_assign(body: AssignBody, _: None = Depends(_admin_key)):
        """Give a username (even a reserved one) to an account, e.g. the official support account."""
        n = clean(body.username)
        if not PATTERN.match(n) or ".." in n:
            raise HTTPException(status_code=400, detail="Invalid username format")
        users = supabase.table("users").select("auth_id, email").ilike("email", body.email.strip()).limit(1).execute().data or []
        if not users:
            raise HTTPException(status_code=404, detail="No account with that email")
        if taken(n, users[0]["auth_id"]):
            raise HTTPException(status_code=409, detail="That username is already used by someone else")
        supabase.table("users").update({"username": n, "username_changed_at": datetime.now(timezone.utc).isoformat()}).eq("auth_id", users[0]["auth_id"]).execute()
        return {"ok": True, "username": n}
