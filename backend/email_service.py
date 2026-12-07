"""Minimal transactional email sender (guest event tickets).

Configure ONE of:
  - Resend:  RESEND_API_KEY  (+ EMAIL_FROM, e.g. "iStylist <tickets@istylist.online>", on a verified domain)
  - SMTP:    SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASSWORD (+ EMAIL_FROM)
If neither is set, sending is skipped and `email_configured()` is False.
"""
from __future__ import annotations

import logging
import os
import smtplib
from email.message import EmailMessage

import requests

logger = logging.getLogger(__name__)


def email_configured() -> bool:
    return bool(os.environ.get("RESEND_API_KEY") or os.environ.get("SMTP_HOST"))


def _mask(addr: str) -> str:
    """j***@example.com - enough to debug, not enough to leak the address into logs."""
    name, _, domain = (addr or "").partition("@")
    return f"{name[:1]}***@{domain}" if domain else "***"


def send_email(to: str, subject: str, html: str, text: str,
               idempotency_key: str | None = None, reply_to: str | None = None) -> bool:
    """Returns True if the provider accepted the message."""
    return send_email_detailed(to, subject, html, text, idempotency_key, reply_to)[0]


def send_email_detailed(to: str, subject: str, html: str, text: str,
                        idempotency_key: str | None = None, reply_to: str | None = None) -> tuple[bool, str]:
    """Returns (accepted, reason). The reason is the provider's own message when it refuses, so a wrong sender
    domain or key can be seen at once (in the logs and in the admin Email check).

    idempotency_key: Resend ignores a repeat send with the same key (24h), so retries can't double-email.
    """
    if not email_configured():
        return False, "No email service is set up on the server. Add RESEND_API_KEY (and EMAIL_FROM) in Railway."
    sender = os.environ.get("EMAIL_FROM") or "iStylist <no-reply@istylist.online>"
    try:
        api_key = os.environ.get("RESEND_API_KEY")
        if api_key:
            headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
            if idempotency_key:
                headers["Idempotency-Key"] = idempotency_key[:256]
            payload = {"from": sender, "to": [to], "subject": subject, "html": html, "text": text}
            reply = reply_to or os.environ.get("EMAIL_REPLY_TO")
            if reply:
                payload["reply_to"] = reply
            res = requests.post("https://api.resend.com/emails", headers=headers, json=payload, timeout=15)
            if res.status_code >= 300:
                try:
                    why = (res.json() or {}).get("message") or res.text[:200]
                except ValueError:
                    why = res.text[:200]
                logger.warning("Resend rejected email to %s (from %s): %s %s", _mask(to), sender, res.status_code, why)
                return False, f"Resend refused it ({res.status_code}): {why}"
            return True, "Accepted by Resend"
        host = os.environ.get("SMTP_HOST")
        if host:
            msg = EmailMessage()
            msg["From"], msg["To"], msg["Subject"] = sender, to, subject
            msg.set_content(text)
            msg.add_alternative(html, subtype="html")
            with smtplib.SMTP(host, int(os.environ.get("SMTP_PORT", "587")), timeout=15) as smtp:
                smtp.starttls()
                if os.environ.get("SMTP_USER"):
                    smtp.login(os.environ["SMTP_USER"], os.environ.get("SMTP_PASSWORD", ""))
                smtp.send_message(msg)
            return True, "Accepted by the SMTP server"
    except Exception as exc:  # noqa: BLE001 - never break checkout over email
        logger.warning("Email to %s failed: %s", _mask(to), type(exc).__name__)
        return False, f"Sending failed: {type(exc).__name__}"
    return False, "Not sent"
