"""Saved payout account (bank) for providers/sellers.

- Bank list comes from Paystack (cached 12h); the account holder name is looked up from the bank
  through Paystack, never typed by the user, so wrong/typo'd accounts are caught before any payout.
- One account per user. Changing it notifies the user (account-takeover warning).
- All endpoints require the bearer token; lookups are rate limited.
"""
import logging
import os
import re
import time
from datetime import datetime, timezone
from collections import defaultdict
from typing import Any, Dict, List, Optional

import requests
from fastapi import Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field

_banks_cache: Dict[str, Any] = {"at": 0.0, "rows": []}
_hits: Dict[str, List[float]] = defaultdict(list)


def _limit(key: str, per_hour: int):
    now = time.time()
    arr = [t for t in _hits[key] if now - t < 3600]
    if len(arr) >= per_hour:
        raise HTTPException(429, "Too many attempts. Please try again later.")
    arr.append(now)
    _hits[key] = arr


def _lazy_admin_key(admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY")) -> None:
    from consultation_routes import _admin_key  # imported late to avoid a circular import
    _admin_key(admin_key)


def _tokens(name: str) -> set:
    return {t for t in re.split(r"[^a-z]+", (name or "").lower()) if len(t) > 1}


def names_match(a: str, b: str) -> bool:
    """True if at least two name parts (or all of the shorter name) overlap, in any order."""
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return False
    common = len(ta & tb)
    return common >= min(2, len(ta), len(tb))


class ResolveIn(BaseModel):
    bank_code: str = Field(..., min_length=2, max_length=10)
    account_number: str = Field(..., min_length=10, max_length=10)


class SaveIn(ResolveIn):
    pass


def register_payout_routes(api_router, supabase, current_auth_id, create_notification):
    def secret() -> str:
        k = os.environ.get("PAYSTACK_SECRET_KEY", "").strip()
        if not k:
            raise HTTPException(503, "Bank verification isn't available right now.")
        return k

    def banks() -> List[Dict[str, str]]:
        if _banks_cache["rows"] and time.time() - _banks_cache["at"] < 12 * 3600:
            return _banks_cache["rows"]
        try:
            r = requests.get("https://api.paystack.co/bank", params={"country": "nigeria", "perPage": 200, "use_cursor": "false"},
                             headers={"Authorization": f"Bearer {secret()}"}, timeout=20)
            data = r.json().get("data") or []
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            logging.warning("[payout] bank list failed: %s", exc)
            if _banks_cache["rows"]:
                return _banks_cache["rows"]
            raise HTTPException(503, "Couldn't load banks. Please try again.")
        rows = sorted(({"code": str(b["code"]), "name": b["name"]} for b in data if b.get("code") and b.get("name") and b.get("active", True)), key=lambda x: x["name"])
        if rows:
            _banks_cache.update(at=time.time(), rows=rows)
        return rows

    def lookup(bank_code: str, account_number: str) -> str:
        if not account_number.isdigit() or len(account_number) != 10:
            raise HTTPException(400, "Account number must be 10 digits")
        if bank_code not in {b["code"] for b in banks()}:
            raise HTTPException(400, "Unknown bank")
        try:
            r = requests.get("https://api.paystack.co/bank/resolve", params={"account_number": account_number, "bank_code": bank_code},
                             headers={"Authorization": f"Bearer {secret()}"}, timeout=20)
            body = r.json()
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            logging.warning("[payout] resolve failed: %s", exc)
            raise HTTPException(502, "Couldn't verify the account right now. Please try again.")
        name = (body.get("data") or {}).get("account_name")
        if r.status_code != 200 or not body.get("status") or not name:
            raise HTTPException(400, "We couldn't find that account. Check the bank and number.")
        return str(name)

    def kyc_name(auth_id: str) -> Optional[str]:
        try:
            k = supabase.table("kyc_submissions").select("full_name").eq("user_auth_id", auth_id).limit(1).execute().data or []
            return k[0].get("full_name") if k else None
        except Exception:
            return None

    @api_router.get("/payout/banks")
    def list_banks(authorization: Optional[str] = Header(None)):
        current_auth_id(authorization)
        return {"banks": banks()}

    @api_router.post("/payout/resolve")
    def resolve(body: ResolveIn, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        _limit("resolve:" + auth_id, 15)
        name = lookup(body.bank_code, body.account_number)
        kn = kyc_name(auth_id)
        return {"account_name": name, "name_match": names_match(name, kn) if kn else None}

    @api_router.get("/admin/payout-accounts")
    def admin_payout_accounts(q: Optional[str] = Query(None), mismatch: bool = Query(False), limit: int = Query(500, le=2000),
                              _=Depends(_lazy_admin_key)):
        """Every saved payout account with the owner's name, role and KYC status (admin only)."""
        rows = supabase.table("payout_accounts").select("*").limit(limit).execute().data or []
        ids = [r["auth_id"] for r in rows if r.get("auth_id")]
        users, kyc = {}, {}
        if ids:
            try:
                users = {u["auth_id"]: u for u in (supabase.table("users").select("auth_id, name, email, role").in_("auth_id", ids).execute().data or [])}
            except Exception:  # noqa: BLE001
                users = {}
            try:
                kyc = {k["user_auth_id"]: k["status"] for k in (supabase.table("kyc_submissions").select("user_auth_id, status").in_("user_auth_id", ids).execute().data or [])}
            except Exception:  # noqa: BLE001
                kyc = {}
        out = []
        for r in rows:
            u = users.get(r.get("auth_id")) or {}
            out.append({
                "auth_id": r.get("auth_id"), "name": u.get("name"), "email": u.get("email"), "role": u.get("role"),
                "bank_name": r.get("bank_name"), "account_number": r.get("account_number"), "account_name": r.get("account_name"),
                "name_match": r.get("name_match"), "kyc_status": kyc.get(r.get("auth_id"), "none"), "updated_at": r.get("updated_at"),
            })
        if mismatch:
            out = [o for o in out if o["name_match"] is False]
        if q:
            n = q.strip().lower()
            out = [o for o in out if n in " ".join(str(o.get(k) or "") for k in ("name", "email", "bank_name", "account_number", "account_name")).lower()]
        out.sort(key=lambda o: (o["name"] or "").lower())
        return out

    @api_router.get("/payout/account")
    def get_account(authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        rows = supabase.table("payout_accounts").select("*").eq("auth_id", auth_id).limit(1).execute().data or []
        return {"account": rows[0] if rows else None}

    @api_router.put("/payout/account")
    async def save_account(body: SaveIn, authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        _limit("save:" + auth_id, 10)
        name = lookup(body.bank_code, body.account_number)
        bank_name = next((b["name"] for b in banks() if b["code"] == body.bank_code), body.bank_code)
        kn = kyc_name(auth_id)
        match = names_match(name, kn) if kn else None
        existing = supabase.table("payout_accounts").select("auth_id").eq("auth_id", auth_id).limit(1).execute().data or []
        row = {"auth_id": auth_id, "country_code": "NG", "method": "bank", "bank_code": body.bank_code, "bank_name": bank_name,
               "account_number": body.account_number, "account_name": name, "name_match": match, "updated_at": datetime.now(timezone.utc).isoformat()}
        if existing:
            supabase.table("payout_accounts").update({k: v for k, v in row.items() if k != "auth_id"}).eq("auth_id", auth_id).execute()
            try:
                await create_notification(
                    recipient_auth_id=auth_id, notification_type="payout_account_changed", title="Payout account changed",
                    message=f"Your payout account was changed to {bank_name} ending {body.account_number[-4:]}. If this wasn't you, contact support right away.",
                    actor_auth_id=None, metadata={"action": "wallet"})
            except Exception:
                pass
        else:
            supabase.table("payout_accounts").insert({k: v for k, v in row.items() if k != "updated_at"}).execute()
        return {"account": row, "name_match": match}
