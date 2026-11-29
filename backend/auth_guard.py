"""Central authorization guard (pure ASGI middleware).

Many older endpoints identify the caller by an `auth_id` sent by the app. This guard makes sure that id
really belongs to the logged-in user (Supabase bearer token), so nobody can act as someone else.

Rules (all under /api):
  * ADMIN_ONLY legacy/dev endpoints need a valid X-ADMIN-KEY (no app screen uses them).
  * Any request carrying `auth_id` (query string or JSON body) must come from that same user.
  * Resource-by-numeric-id endpoints (users/stylists/provider services/availability) must belong to the caller.
  * Reading a user record needs a login; callers other than the owner/admin get a reduced record
    (handled in the endpoint through request.state.auth_uid / request.state.is_admin).
Admins (valid X-ADMIN-KEY) bypass identity checks.

Emergency switch: env AUTH_GUARD_MODE=log makes it only log what it would block.
"""
import asyncio
import hashlib
import hmac
import json
import logging
import os
import re
import time
from typing import Any, Dict, Optional, Tuple
from urllib.parse import parse_qs

import requests

logger = logging.getLogger("auth_guard")

_cache: Dict[str, Tuple[float, str]] = {}
_owner_cache: Dict[Tuple[str, int], Tuple[float, Optional[str]]] = {}

ADMIN_ONLY = [
    ("GET", r"^/api/users/?$"),
    ("*", r"^/api/wallets/?$"),
    ("*", r"^/api/wallets/\d+$"),
    ("POST", r"^/api/wallets/\d+/topup$"),
    ("POST", r"^/api/init-provider-services-table$"),
    ("POST", r"^/api/migrate/.*$"),
    ("POST", r"^/api/wallet/transactions/backfill$"),
]

# (methods, regex, kind): numeric id in group 1 must belong to the caller.
OWNER_BY_USER_ID = [
    ({"PUT", "DELETE"}, r"^/api/users/(\d+)$"),
    ({"PUT", "DELETE"}, r"^/api/stylists/(\d+)$"),
    ({"POST"}, r"^/api/provider-services/toggle/(\d+)$"),
    ({"POST"}, r"^/api/providers/(\d+)/(?:availability|exceptions|rules)$"),
]
OWNER_BY_SERVICE_ID = [({"PUT", "PATCH", "DELETE"}, r"^/api/provider-services/(\d+)$")]
PATH_AUTH_ID = [({"DELETE"}, r"^/api/users/by-auth/([^/]+)$"), ({"GET"}, r"^/api/wallets/by-auth/([^/]+)$")]
LOGIN_REQUIRED_READS = [r"^/api/users/\d+$", r"^/api/users/by-auth/[^/]+$"]


def _mode() -> str:
    return os.environ.get("AUTH_GUARD_MODE", "enforce").strip().lower()


def _is_admin(headers: Dict[bytes, bytes]) -> bool:
    configured = os.environ.get("ADMIN_DASH_KEY", "")
    given = headers.get(b"x-admin-key", b"").decode("utf-8", "ignore")
    return bool(configured and given and hmac.compare_digest(given, configured))


def _verify_token_sync(token: str) -> Optional[str]:
    key = hashlib.sha256(token.encode()).hexdigest()
    now = time.time()
    hit = _cache.get(key)
    if hit and now - hit[0] < 60:
        return hit[1]
    try:
        r = requests.get(
            f"{os.environ['SUPABASE_URL']}/auth/v1/user",
            headers={"Authorization": f"Bearer {token}", "apikey": os.environ["SUPABASE_SERVICE_ROLE_KEY"]},
            timeout=8,
        )
    except requests.RequestException as exc:
        raise RuntimeError("auth service unavailable") from exc
    if r.status_code != 200 or not r.json().get("id"):
        return None
    uid = str(r.json()["id"])
    _cache[key] = (now, uid)
    if len(_cache) > 3000:
        for k in [k for k, v in _cache.items() if now - v[0] > 60]:
            _cache.pop(k, None)
    return uid


def make_guard(supabase):
    def owner_sync(kind: str, num: int) -> Optional[str]:
        ck = (kind, num)
        hit = _owner_cache.get(ck)
        if hit and time.time() - hit[0] < 30:
            return hit[1]
        auth_id = None
        try:
            if kind == "service":
                s = supabase.table("services").select("stylist_id").eq("id", num).limit(1).execute().data or []
                if not s:
                    return None
                num = s[0]["stylist_id"]
            u = supabase.table("users").select("auth_id").eq("id", num).limit(1).execute().data or []
            auth_id = u[0]["auth_id"] if u else None
        except Exception as exc:  # noqa: BLE001
            logger.warning("owner lookup failed: %s", exc)
            raise
        _owner_cache[ck] = (time.time(), auth_id)
        return auth_id

    class AuthGuardMiddleware:
        def __init__(self, app):
            self.app = app

        async def _deny(self, send, status: int, detail: str):
            payload = json.dumps({"detail": detail}).encode()
            await send({"type": "http.response.start", "status": status,
                        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode())]})
            await send({"type": "http.response.body", "body": payload})

        async def __call__(self, scope, receive, send):
            if scope["type"] != "http" or scope.get("method") == "OPTIONS":
                return await self.app(scope, receive, send)
            path = scope.get("path", "")
            if not path.startswith("/api/") or path.startswith("/api/webhooks/"):
                return await self.app(scope, receive, send)
            method = scope.get("method", "GET")
            headers = {k.lower(): v for k, v in scope.get("headers", [])}
            qs = parse_qs(scope.get("query_string", b"").decode("utf-8", "ignore"))
            enforce = _mode() != "log"

            scope.setdefault("state", {})
            admin = _is_admin(headers)
            scope["state"]["is_admin"] = admin

            # --- admin-only legacy endpoints
            for m, rx in ADMIN_ONLY:
                if (m == "*" or m == method) and re.match(rx, path):
                    if admin:
                        return await self.app(scope, receive, send)
                    logger.warning("[guard] admin-only %s %s blocked", method, path)
                    if enforce:
                        return await self._deny(send, 401, "Invalid admin credentials")
                    return await self.app(scope, receive, send)

            if admin:
                return await self.app(scope, receive, send)

            # --- work out what this request claims
            claimed_auth: Optional[str] = (qs.get("auth_id") or [None])[0]
            owner_user_ids = []
            owner_service_id = None
            for methods, rx in OWNER_BY_USER_ID:
                mt = re.match(rx, path)
                if method in methods and mt:
                    owner_user_ids.append(int(mt.group(1)))
            for methods, rx in OWNER_BY_SERVICE_ID:
                mt = re.match(rx, path)
                if method in methods and mt:
                    owner_service_id = int(mt.group(1))
            for methods, rx in PATH_AUTH_ID:
                mt = re.match(rx, path)
                if method in methods and mt:
                    claimed_auth = claimed_auth or mt.group(1)
            if method == "POST" and path.rstrip("/") == "/api/providers/register":
                try:
                    owner_user_ids.append(int((qs.get("user_id") or [""])[0]))
                except ValueError:
                    pass
            login_only_read = method == "GET" and any(re.match(rx, path) for rx in LOGIN_REQUIRED_READS)

            # JSON body ids (buffer + replay)
            body_bytes = b""
            replay_receive = receive
            body_json: Any = None
            if method in ("POST", "PUT", "PATCH", "DELETE") and b"json" in headers.get(b"content-type", b"").lower():
                chunks, more = [], True
                while more:
                    message = await receive()
                    if message["type"] != "http.request":
                        return await self.app(scope, receive, send)
                    chunks.append(message.get("body", b""))
                    more = message.get("more_body", False)
                body_bytes = b"".join(chunks)
                sent = {"done": False}

                async def replay():
                    if not sent["done"]:
                        sent["done"] = True
                        return {"type": "http.request", "body": body_bytes, "more_body": False}
                    return await receive()
                replay_receive = replay
                try:
                    body_json = json.loads(body_bytes) if body_bytes else None
                except Exception:
                    body_json = None
            optional_token = False
            if isinstance(body_json, dict):
                if claimed_auth is None and isinstance(body_json.get("auth_id"), str):
                    claimed_auth = body_json["auth_id"]
                if method == "POST" and path.rstrip("/") == "/api/bookings":
                    if isinstance(body_json.get("customer_auth_id"), str):
                        claimed_auth = claimed_auth or body_json["customer_auth_id"]
                    elif isinstance(body_json.get("customer_id"), int):
                        owner_user_ids.append(body_json["customer_id"])
                if method == "POST" and path.rstrip("/") == "/api/provider-services" and isinstance(body_json.get("provider_id"), int):
                    owner_user_ids.append(body_json["provider_id"])
                if method == "POST" and path.rstrip("/") == "/api/stylists" and isinstance(body_json.get("user_id"), int):
                    owner_user_ids.append(body_json["user_id"])
                if method == "POST" and path.rstrip("/") == "/api/users":
                    # sign-up can happen before a session exists; if a token is sent it must match
                    optional_token = True

            needs_identity = bool(claimed_auth or owner_user_ids or owner_service_id or login_only_read)
            if not needs_identity:
                return await self.app(scope, replay_receive, send)

            auth_hdr = headers.get(b"authorization", b"").decode("utf-8", "ignore")
            token = auth_hdr[7:].strip() if auth_hdr.lower().startswith("bearer ") else ""
            uid: Optional[str] = None
            if token:
                try:
                    uid = await asyncio.to_thread(_verify_token_sync, token)
                except Exception as exc:  # noqa: BLE001
                    logger.error("[guard] token check failed: %s", exc)
                    if enforce:
                        return await self._deny(send, 503, "Authentication service unavailable. Please try again.")
                    return await self.app(scope, replay_receive, send)
            if not uid and optional_token and not token:
                return await self.app(scope, replay_receive, send)
            if not uid:
                logger.warning("[guard] no valid login for %s %s", method, path)
                if enforce:
                    return await self._deny(send, 401, "Please sign in again.")
                return await self.app(scope, replay_receive, send)

            scope["state"]["auth_uid"] = uid
            ok = True
            if claimed_auth and claimed_auth != uid:
                ok = False
            if ok and (owner_user_ids or owner_service_id):
                try:
                    for n in owner_user_ids:
                        if await asyncio.to_thread(owner_sync, "user", n) != uid:
                            ok = False
                            break
                    if ok and owner_service_id:
                        if await asyncio.to_thread(owner_sync, "service", owner_service_id) != uid:
                            ok = False
                except Exception:
                    if enforce:
                        return await self._deny(send, 503, "Please try again.")
            if not ok:
                logger.warning("[guard] identity mismatch for %s %s (uid=%s)", method, path, uid)
                if enforce:
                    return await self._deny(send, 403, "You don't have permission to do that.")
            return await self.app(scope, replay_receive, send)

    return AuthGuardMiddleware
