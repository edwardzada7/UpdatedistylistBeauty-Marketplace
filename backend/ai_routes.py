"""AI helpers: service description writer, smart search, support helper.

Calls OpenAI (Chat Completions) or Anthropic directly with httpx (no extra package).
Env: OPENAI_API_KEY (preferred; or ANTHROPIC_API_KEY), AI_PROVIDER (optional: openai | anthropic),
AI_MODEL (default gpt-6-luna for OpenAI, claude-haiku-5-5 for Anthropic),
AI_HOURLY_LIMIT_USER (default 30), AI_HOURLY_LIMIT_GUEST (default 12).
"""
import json
import logging
import os
import re
import time
from collections import defaultdict
from typing import Any, Dict, List, Optional

import httpx
from fastapi import Header, HTTPException, Request
from pydantic import BaseModel, Field

API_URL = "https://api.anthropic.com/v1/messages"
_hits: Dict[str, List[float]] = defaultdict(list)

CONTACT_RE = re.compile(r"(\+?\d[\d\s\-]{7,}\d)|([\w.\-]+@[\w\-]+\.\w+)|(wa\.me|whatsapp|telegram|instagram\.com|@\w{3,})", re.I)


def _limit(key: str, per_hour: int):
    now = time.time()
    arr = [t for t in _hits[key] if now - t < 3600]
    if len(arr) >= per_hour:
        raise HTTPException(429, "You've used the AI helper a lot in the last hour. Please try again a bit later.")
    arr.append(now)
    _hits[key] = arr
    if len(_hits) > 5000:
        for k in [k for k, v in _hits.items() if not v or now - v[-1] > 3600]:
            _hits.pop(k, None)


def _provider() -> str:
    """OpenAI when OPENAI_API_KEY is set (unless AI_PROVIDER says otherwise); Anthropic as the fallback."""
    forced = os.getenv("AI_PROVIDER", "").strip().lower()
    if forced in ("openai", "anthropic"):
        return forced
    return "openai" if os.getenv("OPENAI_API_KEY", "").strip() else "anthropic"


def _clean_key(name: str) -> str:
    return os.getenv(name, "").strip().strip('"').strip("'")


async def _post(url: str, headers: Dict[str, str], body: Dict[str, Any]):
    try:
        async with httpx.AsyncClient(timeout=30) as c:
            return await c.post(url, json=body, headers=headers)
    except Exception as e:
        logging.warning("[ai] request failed: %s", type(e).__name__)
        raise HTTPException(502, "The AI helper is unavailable right now. Please try again.")


async def _ask_openai(system: str, messages: List[Dict[str, str]], max_tokens: int) -> str:
    key = _clean_key("OPENAI_API_KEY")
    if not key:
        raise HTTPException(503, "The AI helper isn't switched on yet.")
    # AI_MODEL first, then known-good fallbacks if a name is not found on this account
    models = [m for m in [os.getenv("AI_MODEL", "gpt-6-luna").strip(), "gpt-6-luna", "gpt-6.1-terra"] if m]
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    r = None
    for model in dict.fromkeys(models):
        body: Dict[str, Any] = {
            "model": model,
            "messages": [{"role": "system", "content": system}] + messages,
            # reasoning models spend part of this budget thinking, so leave headroom
            "max_completion_tokens": max(max_tokens * 4, 800),
            "reasoning_effort": "low",
        }
        r = await _post("https://api.openai.com/v1/chat/completions", headers, body)
        if r.status_code == 400 and "reasoning_effort" in r.text:
            body.pop("reasoning_effort", None)  # this model does not take that setting
            r = await _post("https://api.openai.com/v1/chat/completions", headers, body)
        if r.status_code != 404:
            break
    if r.status_code != 200:
        logging.warning("[ai] openai error %s: %s", r.status_code, r.text[:300])
        reason = r.text.lower()
        if r.status_code in (401, 403):
            raise HTTPException(502, "The AI helper's API key was rejected. Check OPENAI_API_KEY on Railway.")
        if "insufficient_quota" in reason or "billing" in reason or r.status_code == 402:
            raise HTTPException(502, "The AI helper's OpenAI account has no credit. Add credit in the OpenAI dashboard.")
        if r.status_code in (429, 503):
            raise HTTPException(502, "The AI helper is busy. Please try again in a moment.")
        raise HTTPException(502, "The AI helper is unavailable right now. Please try again.")
    choices = r.json().get("choices") or []
    return ((choices[0].get("message") or {}).get("content") or "").strip() if choices else ""


async def _ask_anthropic(system: str, messages: List[Dict[str, str]], max_tokens: int) -> str:
    key = _clean_key("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(503, "The AI helper isn't switched on yet.")
    models = [m for m in [os.getenv("AI_MODEL", "claude-haiku-5-5"), "claude-haiku-4-5"] if m]
    r = None
    for model in dict.fromkeys(models):  # configured model first, then a known-good fallback if it is not found
        body = {"model": model, "max_tokens": max_tokens, "system": system, "messages": messages}
        r = await _post(API_URL, {"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"}, body)
        if r.status_code != 404:
            break
    if r.status_code != 200:
        logging.warning("[ai] api error %s: %s", r.status_code, r.text[:300])
        reason = r.text.lower()
        if r.status_code in (401, 403):
            raise HTTPException(502, "The AI helper's API key was rejected. Check ANTHROPIC_API_KEY on Railway.")
        if "credit balance" in reason or r.status_code == 402:
            raise HTTPException(502, "The AI helper's Anthropic account has no credit. Add credit in the Anthropic console.")
        if r.status_code == 429 or r.status_code == 529:
            raise HTTPException(502, "The AI helper is busy. Please try again in a moment.")
        raise HTTPException(502, "The AI helper is unavailable right now. Please try again.")
    parts = r.json().get("content") or []
    return "".join(p.get("text", "") for p in parts if p.get("type") == "text").strip()


async def _ask(system: str, messages: List[Dict[str, str]], max_tokens: int = 400) -> str:
    if _provider() == "openai":
        return await _ask_openai(system, messages, max_tokens)
    return await _ask_anthropic(system, messages, max_tokens)


def _json_of(text: str) -> Dict[str, Any]:
    m = re.search(r"\{.*\}", text, re.S)
    try:
        return json.loads(m.group(0)) if m else {}
    except Exception:
        return {}


class DescribeIn(BaseModel):
    service_name: str = Field(..., max_length=120)
    category: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=300)
    duration_minutes: Optional[int] = None
    existing: Optional[str] = Field(None, max_length=600)


class SearchIn(BaseModel):
    query: str = Field(..., min_length=2, max_length=200)


class ChatMsg(BaseModel):
    role: str
    content: str = Field(..., max_length=1200)


class SupportIn(BaseModel):
    messages: List[ChatMsg] = Field(..., min_length=1, max_length=12)


SUPPORT_FACTS = """iStylist is a Nigerian beauty marketplace (web + mobile) connecting customers with stylists, barbers, makeup artists and other beauty providers. Amounts are in naira (₦).
Facts you may rely on:
- Customers book a provider's service, pay through the app (Paystack), and the provider is paid after the service is completed. Wallet top-ups use Flutterwave.
- iStylist takes a 7% commission on bookings. Withdrawals from the wallet have a flat ₦100 fee.
- Rescheduling a booking is allowed up to 30 minutes before the start time, and the other side has to accept it.
- Shop orders: sellers are paid to their wallet about 48 hours after an order is delivered.
- Event tickets are bought in the app and scanned at the door.
- Providers can be Individual (solo) or Business (can add staff and workspace photos).
- Safety: on an active booking there is an SOS button and check-in; users can set an emergency contact under Profile > Safety.
- Phone numbers and outside payment links are not allowed in chats; payment must stay in the app so both sides are protected.
- Users can contact support by submitting a ticket at /support. Refund decisions, disputes, account bans and payment problems are handled by the support team, not by you."""


# Places the helper may point people to. The apps turn each key into a real screen; the model can only
# choose from this list, so it can never invent a link.
AI_LINKS: Dict[str, str] = {
    "guide:book": "How to book a service",
    "guide:wallet": "Wallet and payments guide",
    "guide:reschedule": "Change or cancel a booking",
    "guide:group": "How group booking works",
    "guide:shop-order": "Shop orders and refunds",
    "guide:events": "Buying event tickets",
    "guide:safety": "Staying safe",
    "guide:setup": "Get your profile ready",
    "guide:requests": "Handling booking requests",
    "guide:payouts": "How you get paid",
    "guide:staff": "Adding staff",
    "guide:shop": "How your shop works",
    "guide:shop-refund": "Refund requests from buyers",
    "guide:creator-start": "Set up as a Content Creator",
    "guide:creator-project": "How a content project works",
    "guide:provider-events": "Using Events as a provider",
    "find": "Find providers",
    "bookings": "My bookings",
    "wallet": "Open my wallet",
    "events": "Browse events",
    "shop": "Open the shop",
    "group_new": "Start a group booking",
    "groups": "My group bookings",
    "messages": "My messages",
    "profile": "My profile and @username",
    "support": "Contact support",
}
AI_LINKS_TEXT = "\n".join(f"- {k}: {v}" for k, v in AI_LINKS.items())

ANSWER_RULES = (
    "Always point the person to the right place in the app. Reply with ONLY a JSON object: "
    '{"reply": "<short friendly answer>", "links": ["<key>", ...], "ticket": true|false}. '
    "links: 1 to 3 keys chosen ONLY from the list below, most useful first (a how-to guide plus the screen where they can do it). "
    'Set "ticket" to true only when you could not answer, or it needs the support team. Never invent a key.\n'
    "Available links:\n" + AI_LINKS_TEXT
)


def _answer_payload(text: str) -> Dict[str, Any]:
    """Turn the model output into {reply, links:[{key,label}], suggest_ticket}; plain text still works."""
    out = _json_of(text)
    reply = str(out.get("reply") or "").strip() if out else text.strip()
    keys = [k for k in (out.get("links") or []) if isinstance(k, str) and k in AI_LINKS] if out else []
    seen, links = set(), []
    for k in keys:
        if k not in seen:
            seen.add(k)
            links.append({"key": k, "label": AI_LINKS[k]})
    ticket = bool(out.get("ticket")) if out else False
    if "[TICKET]" in reply:
        reply, ticket = reply.replace("[TICKET]", "").strip(), True
    if ticket and not any(l["key"] == "support" for l in links):
        links.append({"key": "support", "label": AI_LINKS["support"]})
    return {"reply": reply[:600], "links": links[:3], "suggest_ticket": ticket}


def register_ai_routes(api_router, supabase, current_auth_id):
    from service_catalog import SERVICE_CATALOG

    cat_lines = []
    valid_cats, valid_svcs = set(), {}
    for cid, cat in SERVICE_CATALOG.items():
        valid_cats.add(cid)
        svcs = []
        for sid, svc in cat.get("services", {}).items():
            valid_svcs[sid] = cid
            subs = ", ".join(s["name"] for s in svc.get("sub_services", [])[:8])
            svcs.append(f"{sid} ({svc['name']}: {subs})")
        cat_lines.append(f"- category {cid}: " + "; ".join(svcs))
    catalog_text = "\n".join(cat_lines)

    def who(request: Request, authorization: Optional[str], need_auth: bool):
        if authorization:
            try:
                return "u:" + current_auth_id(authorization), True
            except HTTPException:
                if need_auth:
                    raise
        elif need_auth:
            raise HTTPException(401, "Please sign in")
        ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "x")).split(",")[0].strip()
        return "ip:" + ip, False

    def lim(is_user: bool) -> int:
        return int(os.getenv("AI_HOURLY_LIMIT_USER", "30")) if is_user else int(os.getenv("AI_HOURLY_LIMIT_GUEST", "12"))

    @api_router.post("/ai/describe-service")
    async def ai_describe_service(body: DescribeIn, request: Request, authorization: Optional[str] = Header(None)):
        key, is_user = who(request, authorization, True)
        _limit("describe:" + key, lim(is_user))
        system = ("You write short service descriptions for beauty providers on a Nigerian marketplace. "
                  "Write 1-2 friendly, specific sentences (max 280 characters) saying what the client gets. "
                  "Plain text only, no emojis, no hashtags, no prices, no phone numbers, emails or social handles, and no promises you can't know (like guarantees). "
                  "Use only what the provider told you; do not invent products or brands. Reply with the description only.")
        details = f"Service: {body.service_name}\n"
        if body.category: details += f"Category: {body.category}\n"
        if body.duration_minutes: details += f"Duration: about {body.duration_minutes} minutes\n"
        if body.notes: details += f"Provider's notes: {body.notes}\n"
        if body.existing: details += f"Their current draft (improve it): {body.existing}\n"
        text = await _ask(system, [{"role": "user", "content": details}], 200)
        text = text.strip().strip('"')[:300]
        if CONTACT_RE.search(text):
            raise HTTPException(422, "Couldn't write a safe description. Please try again.")
        return {"description": text}

    @api_router.post("/ai/search")
    async def ai_search(body: SearchIn, request: Request, authorization: Optional[str] = Header(None)):
        key, is_user = who(request, authorization, False)
        _limit("search:" + key, lim(is_user))
        system = ("You turn a customer's request into filters for a beauty provider search. Reply with ONLY a JSON object with keys: "
                  "category_id (string or null), service_id (string or null), location (a Nigerian area/city/neighbourhood word or null), "
                  "max_price (integer naira or null), provider_type ('individual','business' or null), sort ('price-low','price-high','premium' or null), "
                  "summary (one short friendly sentence describing what you searched for), "
                  "intent ('search' when they want to find a provider or service; 'help' when they ask HOW to do something, what to do next or where to start (like 'what should I do now?'), about fees, payments, bookings, the app, or anything that is not a search for a provider). "
                  "Only use category_id and service_id values from this list, never invent ids:\n" + catalog_text)
        out = _json_of(await _ask(system, [{"role": "user", "content": body.query}], 250))
        if out.get("intent") == "help":
            ans = await _help_answer([{"role": "user", "content": body.query}], authorization)
            return {"intent": "help", **ans}
        try:
            supabase.table("search_events").insert({}).execute()
        except Exception:  # noqa: BLE001
            pass
        cat = out.get("category_id") if out.get("category_id") in valid_cats else None
        svc = out.get("service_id") if out.get("service_id") in valid_svcs else None
        if svc and not cat:
            cat = valid_svcs[svc]
        if svc and cat and valid_svcs[svc] != cat:
            svc = None
        mp = out.get("max_price")
        mp = int(mp) if isinstance(mp, (int, float)) and 0 < mp < 10_000_000 else None
        loc = out.get("location") if isinstance(out.get("location"), str) else None
        return {
            "intent": "search",
            "category_id": cat, "service_id": svc,
            "location": (loc or "")[:60] or None, "max_price": mp,
            "provider_type": out.get("provider_type") if out.get("provider_type") in ("individual", "business") else None,
            "sort": out.get("sort") if out.get("sort") in ("price-low", "price-high", "premium") else None,
            "summary": str(out.get("summary") or "")[:160],
        }

    def _context(authorization: Optional[str]) -> str:
        """A few facts about the signed-in person, so 'what should I do now?' gets a real, personal answer."""
        if not authorization:
            return "The person is not signed in: suggest creating an account, then browsing providers or the shop."
        try:
            aid = current_auth_id(authorization)
            u = (supabase.table("users").select("role,name").eq("auth_id", aid).limit(1).execute().data or [{}])[0]
            role = "provider" if u.get("role") == "stylist" else "customer"
            lines = [f"Role: {role}."]
            if role == "provider":
                pend = supabase.table("bookings").select("id").eq("provider_id", aid).eq("status", "pending").limit(20).execute().data or []
                conf = supabase.table("bookings").select("id").eq("provider_id", aid).eq("status", "confirmed").limit(20).execute().data or []
                lines.append(f"Booking requests waiting for them to accept: {len(pend)}. Confirmed upcoming bookings: {len(conf)}.")
            else:
                pend = supabase.table("bookings").select("id").eq("customer_auth_id", aid).eq("status", "pending").limit(20).execute().data or []
                conf = supabase.table("bookings").select("id").eq("customer_auth_id", aid).eq("status", "confirmed").limit(20).execute().data or []
                lines.append(f"Their bookings waiting for the provider to accept: {len(pend)}. Confirmed upcoming bookings: {len(conf)}.")
            return " ".join(lines)
        except Exception:  # noqa: BLE001
            return "Nothing is known about this person yet."

    async def _help_answer(msgs: List[Dict[str, str]], authorization: Optional[str] = None) -> Dict[str, Any]:
        system = ("You are iStylist's helper inside the app. Answer briefly (under 100 words), warmly and plainly. "
                  "Use ONLY the facts below. If the answer is not covered, or it's about a refund, dispute, missing money, a ban, or anything needing account access, "
                  "do not guess: say the support team will help and set ticket to true. "
                  "When someone asks what to do next, where to start, or 'what should I do now?', do NOT send them to support: give 2 to 3 concrete next steps "
                  "that fit their situation below (for a new customer: find a provider and book; with a pending booking: wait for the provider or message them; "
                  "with confirmed bookings: be ready on the day, use check-in; for a provider: accept waiting requests first, then keep services, hours and photos up to date, "
                  "then post to the feed), and link to the screens where they can do it. "
                  "Never ask for passwords, card numbers or OTP codes. If someone says they are in danger, tell them to call 112 and use the SOS button on their booking.\n\n"
                  + SUPPORT_FACTS + "\n\nAbout this person: " + _context(authorization) + "\n\n" + ANSWER_RULES)
        return _answer_payload(await _ask(system, msgs, 400))

    @api_router.post("/ai/support")
    async def ai_support(body: SupportIn, request: Request, authorization: Optional[str] = Header(None)):
        key, is_user = who(request, authorization, False)
        _limit("support:" + key, lim(is_user))
        msgs = [{"role": "assistant" if m.role == "assistant" else "user", "content": m.content} for m in body.messages]
        while msgs and msgs[0]["role"] != "user":
            msgs.pop(0)
        if not msgs:
            raise HTTPException(400, "Ask a question first")
        return await _help_answer(msgs, authorization)
