"""Sign-up and resend-code emails sent by OUR mail provider (Resend / SMTP), not by Supabase's built-in mailer.

Why: Supabase's default email sender is heavily rate-limited and often fails with
"Error sending confirmation email" (HTTP 500, unexpected_failure) or silently drops the message.
Here the server asks Supabase for the one-time code (admin generate_link - this sends nothing),
then emails the code through email_service, which is already set up for tickets and receipts.

  POST /auth/signup       {email, password, full_name, phone, role, account_type, username}  -> {ok}
  POST /auth/resend-code  {email}                                                           -> {ok}

The app then confirms the code with supabase.auth.verifyOtp as before.
"""
import logging
import re
import threading
import time
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr, Field

import email_service
from email_templates import esc, layout, _strip

logger = logging.getLogger(__name__)

_COOLDOWN_SECONDS = 45
_last_sent: dict = {}
_lock = threading.Lock()


class SignupBody(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=200)
    full_name: Optional[str] = Field(None, max_length=200)
    phone: Optional[str] = Field(None, max_length=40)
    username: Optional[str] = Field(None, max_length=60)
    role: str = Field("user", pattern="^(user|customer|provider)$")
    account_type: Optional[str] = Field("individual", pattern="^(individual|business|creator|event_planner)$")
    provider_type: Optional[str] = Field(None, pattern="^(creator|event_planner)$")  # mobile sends this separately
    business_name: Optional[str] = Field(None, max_length=200)


class ResendBody(BaseModel):
    email: EmailStr


def _cooldown(email: str) -> None:
    now = time.time()
    with _lock:
        last = _last_sent.get(email, 0)
        if now - last < _COOLDOWN_SECONDS:
            wait = int(_COOLDOWN_SECONDS - (now - last)) + 1
            raise HTTPException(status_code=429, detail=f"Please wait {wait}s before asking for another code.")
        _last_sent[email] = now
        if len(_last_sent) > 5000:  # keep the dict small
            for k in [k for k, v in _last_sent.items() if now - v > 3600]:
                _last_sent.pop(k, None)


def _code_email(name: str, code: str):
    first = (name or "there").split(" ")[0]
    body = (
        f"<p>Hi {esc(first)},</p>"
        "<p>Use this code to confirm your email and finish creating your iStylist account:</p>"
        f"<p style='font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;margin:22px 0;color:#7c3aed'>{esc(code)}</p>"
        "<p>The code expires in one hour. If you didn't create an account, you can ignore this email.</p>"
    )
    html = layout("Confirm your email", body, preheader=f"Your iStylist code is {code}")
    return "Your iStylist confirmation code", html, _strip(html)


def _send_code(email: str, name: str, code: str) -> None:
    if not email_service.email_configured():
        raise HTTPException(status_code=503, detail="Email sending isn't set up on the server yet. Please contact support.")
    subject, html, text = _code_email(name, code)
    ok, why = email_service.send_email_detailed(email, subject, html, text)
    if not ok:
        logger.warning("signup code email to %s failed: %s", email_service._mask(email), why)
        raise HTTPException(status_code=502, detail="We couldn't send your confirmation email. Please try again in a moment.")


def _metadata(b: SignupBody) -> dict:
    at = b.provider_type or b.account_type or "individual"
    meta = {
        "full_name": b.full_name,
        "role": b.role,
        "phone": b.phone,
        # Creators and event planners are provider types, not KYC account types (same rule as the apps).
        "account_type": "individual" if at in ("creator", "event_planner") else at,
    }
    if b.business_name:
        meta["business_name"] = b.business_name.strip()
    if b.username:
        meta["username"] = re.sub(r"^@", "", b.username.strip()).lower()
    if at in ("creator", "event_planner"):
        meta["provider_type"] = at
    return {k: v for k, v in meta.items() if v not in (None, "")}


def _otp_from(res: Any) -> Optional[str]:
    props = getattr(res, "properties", None)
    return getattr(props, "email_otp", None) if props else None


def register_auth_email_routes(api_router: APIRouter, supabase: Any) -> None:
    @api_router.post("/auth/signup")
    def auth_signup(body: SignupBody):
        email = str(body.email).strip().lower()
        meta = _metadata(body)
        try:
            res = supabase.auth.admin.generate_link({
                "type": "signup", "email": email, "password": body.password, "options": {"data": meta},
            })
            code = _otp_from(res)
        except Exception as exc:  # noqa: BLE001
            msg = str(exc)
            if not re.search(r"already|registered|exists", msg, re.I):
                logger.warning("auth signup generate_link failed: %s", msg)
                raise HTTPException(status_code=400, detail="We couldn't create your account. Please check your details and try again.")
            # The address already has an account. If it never confirmed (e.g. an earlier attempt whose
            # email failed), let the person finish: refresh their password/details and send a new code.
            try:
                res = supabase.auth.admin.generate_link({"type": "magiclink", "email": email})
                user = getattr(res, "user", None)
                if user is None or getattr(user, "email_confirmed_at", None):
                    raise HTTPException(status_code=409, detail="This email already has an account. Please sign in instead.")
                supabase.auth.admin.update_user_by_id(user.id, {"password": body.password, "user_metadata": meta})
                code = _otp_from(res)
            except HTTPException:
                raise
            except Exception as exc2:  # noqa: BLE001
                logger.warning("auth signup recovery failed: %s", exc2)
                raise HTTPException(status_code=409, detail="This email already has an account. Please sign in instead.")
        if not code:
            logger.error("generate_link returned no email_otp for %s", email_service._mask(email))
            raise HTTPException(status_code=500, detail="We couldn't create your confirmation code. Please try again.")
        _cooldown(email)
        _send_code(email, body.full_name or "", code)
        return {"ok": True}

    @api_router.post("/auth/resend-code")
    def auth_resend_code(body: ResendBody):
        email = str(body.email).strip().lower()
        try:
            res = supabase.auth.admin.generate_link({"type": "magiclink", "email": email})
        except Exception as exc:  # noqa: BLE001
            logger.info("resend-code lookup failed: %s", exc)
            return {"ok": True}  # don't reveal whether an address has an account
        user = getattr(res, "user", None)
        code = _otp_from(res)
        if not code or user is None or getattr(user, "email_confirmed_at", None):
            return {"ok": True}
        _cooldown(email)
        name = ((getattr(user, "user_metadata", None) or {}).get("full_name")) or ""
        _send_code(email, name, code)
        return {"ok": True}
