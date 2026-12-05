"""Branded HTML + plain-text emails for the messages iStylist sends from the server.

Every value inserted into HTML goes through esc(). Links are built from our own base URL plus tokens we generated.
Only guest tickets, guest shop orders, event cancellations and safety alerts are emailed; signed-in users get in-app
and push notifications instead.
"""
from __future__ import annotations

import html as _html
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Iterable, List, Optional, Tuple

BRAND_PURPLE = "#7c3aed"
BRAND_PINK = "#ec4899"
BRAND_SKY = "#1dbafd"
DEFAULT_LOGO = "https://app.istylist.online/brand/istylist-logo.png"
_LAGOS = timezone(timedelta(hours=1))


def esc(value) -> str:
    """HTML-escape any value (None becomes an empty string)."""
    return _html.escape("" if value is None else str(value), quote=True)


def public_app_url() -> str:
    return (os.environ.get("PUBLIC_APP_URL") or "https://app.istylist.online").rstrip("/")


def logo_url() -> str:
    return os.environ.get("EMAIL_LOGO_URL") or DEFAULT_LOGO


def format_when(dt: Optional[datetime], tz_name: Optional[str] = None) -> str:
    """Event / booking time in the place's own time zone (Nigeria time unless a zone is given)."""
    if dt is None:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    tz, label = _LAGOS, "WAT"
    if tz_name:
        try:
            from zoneinfo import ZoneInfo
            tz = ZoneInfo(tz_name)
            label = ""
        except Exception:  # noqa: BLE001 - unknown zone: fall back to Nigeria time
            tz, label = _LAGOS, "WAT"
    local = dt.astimezone(tz)
    label = label or (local.tzname() or "")
    return f"{local.strftime('%A %d %B %Y, %I:%M %p')} {label}".strip()


def _button(url: str, label: str) -> str:
    return (
        f"<table role='presentation' cellpadding='0' cellspacing='0' style='margin:24px 0'><tr>"
        f"<td style='background:{BRAND_PURPLE};border-radius:10px'>"
        f"<a href='{esc(url)}' style='display:inline-block;padding:14px 26px;color:#ffffff;font-weight:700;"
        f"font-size:15px;text-decoration:none;font-family:Arial,Helvetica,sans-serif'>{esc(label)}</a></td></tr></table>"
    )


def layout(title: str, body_html: str, preheader: str = "", footer: str = "") -> str:
    """Branded shell: logo, gradient bar, content card, footer. `body_html` must already be safe HTML."""
    return (
        "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        f"<title>{esc(title)}</title></head>"
        "<body style='margin:0;padding:0;background:#f5f3ff'>"
        f"<div style='display:none;max-height:0;overflow:hidden;opacity:0'>{esc(preheader)}</div>"
        "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='background:#f5f3ff;padding:24px 12px'><tr><td align='center'>"
        "<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2937'>"
        f"<tr><td style='height:5px;background:{BRAND_PURPLE};background-image:linear-gradient(90deg,{BRAND_PINK},{BRAND_PURPLE},{BRAND_SKY})'></td></tr>"
        f"<tr><td align='center' style='padding:28px 24px 8px'><img src='{esc(logo_url())}' width='72' height='72' alt='iStylist' style='display:block;border:0'></td></tr>"
        f"<tr><td style='padding:8px 28px 28px;font-size:15px;line-height:1.55'><h1 style='font-size:22px;margin:8px 0 14px;color:#111827'>{esc(title)}</h1>{body_html}</td></tr>"
        f"<tr><td style='padding:16px 28px 24px;background:#faf5ff;color:#6b7280;font-size:12px;line-height:1.5'>{footer or 'You are receiving this because of activity on iStylist.'}"
        f"<br>iStylist · <a href='{esc(public_app_url())}' style='color:{BRAND_PURPLE}'>app.istylist.online</a></td></tr>"
        "</table></td></tr></table></body></html>"
    )


def _strip(html_text: str) -> str:
    t = re.sub(r"<br\s*/?>", "\n", html_text)
    t = re.sub(r"</(p|li|h1|tr)>", "\n", t)
    t = re.sub(r"<[^>]+>", "", t)
    return _html.unescape(re.sub(r"\n{3,}", "\n\n", t)).strip()


# ---------------------------------------------------------------- event tickets (guest)

def guest_tickets_email(order: dict, event: dict, tickets: List[dict], link: str, when: str) -> Tuple[str, str, str]:
    pins = "".join(
        f"<li style='margin:4px 0'>Ticket {i + 1}: <b style='letter-spacing:3px;font-size:16px'>{esc(t.get('pin'))}</b></li>"
        for i, t in enumerate(tickets)
    )
    body = (
        f"<p>Hi {esc(order.get('guest_name') or 'there')},</p>"
        f"<p><b>{esc(event.get('title'))}</b><br>{esc(when)}<br>{esc(event.get('venue'))}</p>"
        + _button(link, "Open my tickets (QR codes)")
        + "<p>Show the QR code at the door. If scanning fails, give them the PIN for that ticket:</p>"
        f"<ul style='padding-left:18px'>{pins}</ul>"
        "<p style='color:#6b7280;font-size:13px'>Each ticket works once, so please don't share the link or the PINs. "
        "Create a free iStylist account with this email address to keep your tickets in the app.</p>"
    )
    html = layout("Your tickets are ready", body, preheader=f"Tickets for {event.get('title') or 'your event'}",
                  footer="Keep this email: the button above is your private link to your tickets.")
    text = (
        f"Your tickets for {event.get('title')} ({when}) are ready.\nOpen them (QR codes): {link}\n"
        + "\n".join(f"Ticket {i + 1} PIN: {t.get('pin')}" for i, t in enumerate(tickets))
        + "\nEach ticket works once. Don't share the link or PINs."
    )
    return f"Your tickets: {event.get('title')}", html, text


def event_canceled_email(event: dict, when: str) -> Tuple[str, str, str]:
    body = (
        f"<p><b>{esc(event.get('title'))}</b> ({esc(when)}) has been canceled.</p>"
        "<p>Any ticket payment will be refunded. We will contact you if we need more details.</p>"
    )
    html = layout("Event canceled", body, preheader=f"{event.get('title') or 'Your event'} has been canceled")
    text = f"{event.get('title')} ({when}) has been canceled. Any ticket payment will be refunded."
    return f"Event canceled: {event.get('title')}", html, text


# ---------------------------------------------------------------- shop orders (guest)

def guest_order_email(subject: str, headline: str, message: str, link: str) -> Tuple[str, str, str]:
    body = (
        f"<p>{esc(message)}</p>" + _button(link, "View your order")
        + "<p style='color:#6b7280;font-size:13px'>This link is private and is the only way to track your order without an account.</p>"
    )
    html = layout(headline, body, preheader=message, footer="Keep this email so you can track your order.")
    return subject, html, f"{headline}\n{message}\nView your order: {link}"


# ---------------------------------------------------------------- safety alerts (team + emergency contact)

_MAPS = re.compile(r"(https://www\.google\.com/maps\?q=[0-9.,\-]+)")


def safety_alert_email(subject: str, lines: Iterable[str]) -> Tuple[str, str, str]:
    """`lines` are already HTML-safe (describe() escapes every user value); map links become clickable."""
    link_tpl = '<a href="\\1" style="color:#7c3aed">\\1</a>'
    items = "".join("<p style='margin:8px 0'>" + _MAPS.sub(link_tpl, ln) + "</p>" for ln in lines)
    html = layout("Safety alert", items, preheader=subject,
                  footer="This alert was sent by iStylist's safety system. If someone is in danger, call the local emergency number now.")
    return subject, html, _strip("\n".join(lines))


# ---------------------------------------------------------------- group booking invitation

def group_invite_email(organiser: str, group_title: str, member: str, lines: Iterable[str], link: str) -> Tuple[str, str, str]:
    items = "".join(f"<li>{esc(x)}</li>" for x in lines)
    body = (
        f"<p>Hi {esc(member)}, {esc(organiser)} has booked you into <b>{esc(group_title)}</b> on iStylist.</p>"
        f"<ul>{items}</ul>"
        + _button(link, "View details and respond")
        + "<p style='color:#6b7280;font-size:13px'>You can accept or decline, and you can sign up for a free account or continue as a guest. "
          "This link is private to you and expires after 7 days or when the session starts.</p>"
    )
    subj = f"{organiser} invited you to {group_title}"
    html = layout("You're invited", body, preheader=f"{organiser} booked you into {group_title}", footer="You received this because someone entered your email for a group booking.")
    text = f"{organiser} booked you into {group_title}.\n" + "\n".join(lines) + f"\nView details and respond: {link}"
    return subj, html, text
