"""Admin 'Email check': shows whether the server can send email and sends a test, with the provider's own error.

  GET  /admin/email/status         -> which provider is configured and the sender address
  POST /admin/email/test {to}      -> sends a test message and returns the result / the reason it was refused
"""
import os
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, EmailStr

import email_service
from consultation_routes import _admin_key


class EmailTestBody(BaseModel):
    to: EmailStr


def register_email_check_routes(api_router: APIRouter, supabase: Any = None) -> None:
    @api_router.get("/admin/email/status")
    def email_status(_: bool = Depends(_admin_key)):
        provider = "resend" if os.environ.get("RESEND_API_KEY") else ("smtp" if os.environ.get("SMTP_HOST") else "none")
        return {
            "configured": email_service.email_configured(),
            "provider": provider,
            "sender": os.environ.get("EMAIL_FROM") or "iStylist <no-reply@istylist.online> (default: EMAIL_FROM is not set)",
            "sender_is_default": not os.environ.get("EMAIL_FROM"),
        }

    @api_router.post("/admin/email/test")
    def email_test(body: EmailTestBody, _: bool = Depends(_admin_key)):
        ok, why = email_service.send_email_detailed(
            str(body.to), "iStylist email test",
            "<p>This is a test from your iStylist server. If you can read this, guest tickets, group invitations and shop receipts can be emailed.</p>",
            "This is a test from your iStylist server. If you can read this, guest tickets, group invitations and shop receipts can be emailed.",
        )
        return {"ok": ok, "detail": why}
