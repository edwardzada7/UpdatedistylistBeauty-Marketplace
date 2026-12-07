"""@username: claim, change, check availability and find people by username.

Rules: 3-20 characters, a-z 0-9 _ . (stored lowercase), starts with a letter or number,
no double dots, unique case-insensitively, reserved/brand words blocked, change at most once every 30 days.
Needs migrations/phase69_usernames.sql.
"""
import re
from datetime import datetime, timezone, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel

from consultation_routes import _current_auth_id

PATTERN = re.compile(r"^[a-z0-9][a-z0-9_.]{2,19}$")
CHANGE_DAYS = 30
RESERVED = {
    "istylist", "admin", "administrator", "support", "help", "staff", "team", "official", "moderator", "mod",
    "security", "billing", "payments", "paystack", "flutterwave", "root", "system", "service", "info", "contact",
    "noreply", "no_reply", "api", "www", "null", "undefined", "owner", "ceo", "verified", "istylistng",
}


class UsernameBody(BaseModel):
    username: str


def clean(raw: Optional[str]) -> str:
    return (raw or "").strip().lstrip("@").lower()


def problem(name: str) -> Optional[str]:
    if not PATTERN.match(name):
        return "Use 3 to 20 letters, numbers, dots or underscores, starting with a letter or number."
    if ".." in name or name.endswith("."):
        return "Dots cannot be doubled or placed at the end."
    base = name.replace(".", "").replace("_", "")
    if name in RESERVED or base in RESERVED or "istylist" in base:
        return "That name is reserved. Please choose another."
    return None


def register_username_routes(api_router: APIRouter, supabase: Any) -> None:
    def me_row(auth_id: str) -> dict:
        rows = supabase.table("users").select("id, auth_id, name, username, username_changed_at").eq("auth_id", auth_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Account not found")
        return rows[0]

    def taken(name: str, except_auth: Optional[str] = None) -> bool:
        rows = supabase.table("users").select("auth_id").ilike("username", name).limit(2).execute().data or []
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
        why = problem(n)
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
        why = problem(n)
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
        rows = supabase.table("users").select("auth_id, name, username, role, profile_image_url").ilike("username", f"{term}%").limit(15).execute().data or []
        return {"results": [{"auth_id": r["auth_id"], "name": r.get("name"), "username": r.get("username"), "role": r.get("role"), "profile_image_url": r.get("profile_image_url")} for r in rows if r.get("username")]}
