"""Online status: online (active now), away (app open but idle/in background), offline.

- The app sends a heartbeat about every minute while open (state = active | away).
- Status is worked out from the last heartbeat: online if seen in the last ONLINE_SECONDS and active, away if idle or seen
  within AWAY_SECONDS, else offline.
- Each person can switch their status off. When it is off they show no status to anyone, and we don't store their activity.
- Lookups are for a list of ids and return nothing for people who switched it off.
"""
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from fastapi import Header, HTTPException, Query
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
ONLINE_SECONDS = int(os.environ.get("PRESENCE_ONLINE_SECONDS", "150"))
AWAY_SECONDS = int(os.environ.get("PRESENCE_AWAY_SECONDS", "900"))


class BeatIn(BaseModel):
    state: str = Field("active", pattern="^(active|away)$")


class SettingIn(BaseModel):
    show_status: bool


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse(v) -> Optional[datetime]:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except Exception:  # noqa: BLE001
        return None


def status_of(row: Dict) -> str:
    seen = _parse(row.get("last_seen"))
    if not seen:
        return "offline"
    age = (_now() - seen).total_seconds()
    if age <= ONLINE_SECONDS:
        return "online" if row.get("state") == "active" else "away"
    if age <= AWAY_SECONDS:
        return "away"
    return "offline"


def register_presence_routes(api_router, supabase, raw_auth_id):
    # Heartbeats and lookups are frequent, so remember a verified token for 2 minutes instead of asking Supabase every time
    token_cache: Dict[str, tuple] = {}

    def current_auth_id(authorization: Optional[str]) -> str:
        tok = (authorization or "")[7:].strip()
        hit = token_cache.get(tok)
        if tok and hit and hit[1] > time.time():
            return hit[0]
        uid = raw_auth_id(authorization)
        if tok:
            if len(token_cache) > 5000:
                token_cache.clear()
            token_cache[tok] = (uid, time.time() + 120)
        return uid

    last_write: Dict[str, float] = {}
    hidden_cache: Dict[str, bool] = {}

    @api_router.post("/presence/heartbeat")
    def heartbeat(body: BeatIn, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        # skip rapid repeats (several tabs / quick state flips) to keep database writes low
        key = f"{uid}:{body.state}"
        if time.time() - last_write.get(key, 0) < 40:
            return {"ok": True}
        last_write[key] = time.time()
        if len(last_write) > 5000:
            last_write.clear()
        try:
            if hidden_cache.get(uid):
                return {"ok": True, "show_status": False}
            ex = supabase.table("user_presence").select("show_status").eq("auth_id", uid).limit(1).execute().data or []
            if ex and ex[0].get("show_status") is False:
                hidden_cache[uid] = True
                return {"ok": True, "show_status": False}
            supabase.table("user_presence").upsert({"auth_id": uid, "state": body.state, "last_seen": _now().isoformat()}, on_conflict="auth_id").execute()
        except Exception as e:  # noqa: BLE001
            logger.warning("[presence] heartbeat skipped: %s", e)
        return {"ok": True}

    @api_router.get("/presence/settings")
    def get_settings(authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        try:
            r = supabase.table("user_presence").select("show_status").eq("auth_id", uid).limit(1).execute().data or []
        except Exception:  # noqa: BLE001
            r = []
        return {"show_status": (r[0].get("show_status") is not False) if r else True}

    @api_router.put("/presence/settings")
    def put_settings(body: SettingIn, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        row = {"auth_id": uid, "show_status": body.show_status}
        if not body.show_status:
            row.update({"state": "away", "last_seen": (_now() - timedelta(days=365)).isoformat()})  # forget recent activity
        else:
            row.update({"state": "active", "last_seen": _now().isoformat()})
        try:
            supabase.table("user_presence").upsert(row, on_conflict="auth_id").execute()
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=503, detail="Could not save this setting yet. Please try again shortly.") from e
        hidden_cache[uid] = not body.show_status
        last_write.pop(f"{uid}:active", None)
        last_write.pop(f"{uid}:away", None)
        return {"show_status": body.show_status}

    @api_router.get("/presence")
    def lookup(ids: str = Query("", max_length=4000), authorization: Optional[str] = Header(None)):
        current_auth_id(authorization)  # signed-in people only
        wanted = list(dict.fromkeys(i.strip() for i in ids.split(",") if i.strip()))[:100]
        if not wanted:
            return {"statuses": {}}
        try:
            rows = supabase.table("user_presence").select("auth_id,state,last_seen,show_status").in_("auth_id", wanted).execute().data or []
        except Exception:  # noqa: BLE001
            return {"statuses": {}}
        out: Dict[str, str] = {}
        for r in rows:
            if r.get("show_status") is False:
                continue
            out[r["auth_id"]] = status_of(r)
        for i in wanted:
            if i not in out and not any(r["auth_id"] == i and r.get("show_status") is False for r in rows):
                out[i] = "offline"
        return {"statuses": out}

    # "is typing": kept in memory only (nothing is stored), and not recorded for people who switched their status off
    typing_at: Dict[str, float] = {}
    TYPING_SECONDS = 6

    class TypingIn(BaseModel):
        to: str = Field(..., min_length=3, max_length=80)

    @api_router.post("/presence/typing")
    def typing_signal(body: TypingIn, authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        if hidden_cache.get(uid):
            return {"ok": True}
        if len(typing_at) > 5000:
            now = time.time()
            for k in [k for k, v in typing_at.items() if now - v > TYPING_SECONDS]:
                typing_at.pop(k, None)
        typing_at[f"{uid}>{body.to}"] = time.time()
        return {"ok": True}

    @api_router.get("/presence/typing")
    def typing_lookup(from_id: str = Query(..., max_length=80), authorization: Optional[str] = Header(None)):
        uid = current_auth_id(authorization)
        at = typing_at.get(f"{from_id}>{uid}", 0)
        return {"typing": (time.time() - at) <= TYPING_SECONDS}

    return None
