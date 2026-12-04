"""Provider growth: profile completion, levels (Bronze..Platinum), achievements.

Levels are derived from existing data (bookings, reviews, KYC, profile) and the
resulting level is stored on stylists.growth_level / growth_rank (phase47) so
lists and search can show / sort by it without recomputing.
Thresholds can be tuned with env GROWTH_THRESHOLDS (JSON) without a deploy of code.
"""
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import Header, HTTPException

LEVEL_ORDER = ["none", "bronze", "silver", "gold", "platinum"]

DEFAULT_THRESHOLDS = {
    "bronze":   {"bookings": 5,   "rating": 4.0, "reviews": 1,  "profile": 100, "response": 0,  "max_cancel": 100, "verified": False},
    "silver":   {"bookings": 15,  "rating": 4.5, "reviews": 8,  "profile": 100, "response": 90, "max_cancel": 10,  "verified": False},
    "gold":     {"bookings": 60,  "rating": 4.7, "reviews": 25, "profile": 100, "response": 95, "max_cancel": 5,   "verified": False},
    "platinum": {"bookings": 150, "rating": 4.9, "reviews": 60, "profile": 100, "response": 95, "max_cancel": 3,   "verified": True},
}

LEVEL_INFO = {
    "bronze":   {"name": "Bronze",   "emoji": "🥉", "benefits": ["Listed in search", "Can receive bookings", "Feed and Shop access", "Bronze badge"]},
    "silver":   {"name": "Silver",   "emoji": "🥈", "benefits": ["Higher search ranking", "Silver badge", "Featured in nearby search", "Analytics unlocked"]},
    "gold":     {"name": "Gold",     "emoji": "🥇", "benefits": ["Gold badge", "Priority placement in search", "Higher customer trust"]},
    "platinum": {"name": "Platinum", "emoji": "💎", "benefits": ["Homepage recommendations", "Top Provider label", "Verified premium badge", "Priority support"]},
}

ACHIEVEMENTS = [
    ("first_booking", "🏆", "First Booking", "Complete your first booking"),
    ("earned_100k", "💰", "First ₦100,000 Earned", "Earn ₦100,000 from bookings"),
    ("customers_25", "😊", "25 Happy Customers", "Serve 25 different customers"),
    ("customers_50", "🌟", "50 Happy Customers", "Serve 50 different customers"),
    ("reviews_10", "📝", "10 Reviews", "Collect 10 reviews"),
    ("reviews_50", "📚", "50 Reviews", "Collect 50 reviews"),
    ("reviews_100", "👑", "100 Reviews", "Collect 100 reviews"),
    ("five_star_10", "⭐", "Five-Star Streak", "Get ten 5-star reviews"),
    ("portfolio_10", "📸", "Portfolio Pro", "Share 10 portfolio posts"),
    ("verified", "✅", "Verified Provider", "Get your identity verified"),
]


def _thresholds() -> Dict[str, Dict[str, Any]]:
    t = {k: dict(v) for k, v in DEFAULT_THRESHOLDS.items()}
    raw = os.getenv("GROWTH_THRESHOLDS", "").strip()
    if raw:
        try:
            for lvl, vals in json.loads(raw).items():
                if lvl in t and isinstance(vals, dict):
                    t[lvl].update(vals)
        except Exception:
            logging.warning("[growth] bad GROWTH_THRESHOLDS ignored")
    return t


def _chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


def register_provider_growth_routes(api_router, supabase, current_auth_id, create_notification):
    def load_provider(auth_id: str) -> Optional[Dict[str, Any]]:
        u = supabase.table("users").select("*").eq("auth_id", auth_id).limit(1).execute().data
        if not u:
            return None
        st = supabase.table("stylists").select("*").eq("user_id", u[0]["id"]).limit(1).execute().data
        if not st:
            return None
        return {"user": u[0], "stylist": st[0]}

    def count(table: str, **eq) -> int:
        try:
            q = supabase.table(table).select("id", count="exact")
            for k, v in eq.items():
                q = q.eq(k, v)
            return q.limit(1).execute().count or 0
        except Exception:
            return 0

    def profile_completion(p: Dict[str, Any]) -> Dict[str, Any]:
        u, st = p["user"], p["stylist"]
        auth_id = u.get("auth_id")
        services = []
        try:
            services = [s for s in (supabase.table("services").select("*").eq("stylist_id", u["id"]).execute().data or []) if s.get("is_active", True)]
        except Exception:
            pass
        avail = count("provider_availability", provider_id=auth_id)
        posts = count("provider_posts", provider_auth_id=auth_id, is_active=True)
        kyc_ok = bool(st.get("is_verified"))
        if not kyc_ok:
            try:
                k = supabase.table("kyc_submissions").select("status").eq("user_auth_id", auth_id).limit(1).execute().data or []
                kyc_ok = bool(k) and str(k[0].get("status")).lower() in ("approved", "verified")
            except Exception:
                pass
        items = [
            ("photo", "Add a profile photo", bool(st.get("profile_image_url") or u.get("profile_image_url")), "/profile"),
            ("bio", "Write a bio (at least 20 characters)", len((st.get("bio") or "").strip()) >= 20, "/provider/profile"),
            ("location", "Add your location", bool((st.get("location") or "").strip() or u.get("area_id") or (u.get("location_address") or "").strip()), "/provider/profile"),
            ("phone", "Add your phone number", bool((u.get("phone") or "").strip()), "/profile"),
            ("service", "Add at least one service", len(services) > 0, "/provider/services"),
            ("availability", "Set your working hours", avail > 0, "/provider/availability"),
            ("portfolio", "Share 3 portfolio photos", posts >= 3, "/provider/create-post"),
            ("kyc", "Verify your identity (KYC)", kyc_ok, "/kyc"),
        ]
        done = sum(1 for _, _, ok, _ in items if ok)
        return {
            "percent": round(100 * done / len(items)),
            "items": [{"key": k, "label": l, "done": ok, "path": path} for k, l, ok, path in items],
            "_posts": posts, "_kyc": kyc_ok,
        }

    def stats_for(p: Dict[str, Any], posts: int, kyc_ok: bool, with_earnings: bool) -> Dict[str, Any]:
        auth_id = p["user"]["auth_id"]
        bookings = supabase.table("bookings").select("id,status,canceled_by,customer_auth_id").eq("provider_id", auth_id).execute().data or []
        completed = [b for b in bookings if b.get("status") == "completed"]
        no_resp = sum(1 for b in bookings if b.get("status") == "no_response")
        prov_cancel = sum(1 for b in bookings if b.get("status") == "canceled" and b.get("canceled_by") == "provider")
        considered = sum(1 for b in bookings if b.get("status") in ("completed", "confirmed", "canceled", "declined", "no_response", "no_show", "customer_no_show", "provider_no_show"))
        reviews = []
        try:
            reviews = supabase.table("reviews").select("rating").eq("provider_auth_id", auth_id).execute().data or []
        except Exception:
            pass
        ratings = [float(r["rating"]) for r in reviews if r.get("rating") is not None]
        total_for_rates = len(bookings)
        response = 100.0 if total_for_rates < 5 else round(100 * (1 - no_resp / total_for_rates), 1)
        cancel = 0.0 if considered < 5 else round(100 * prov_cancel / considered, 1)
        out = {
            "completed_bookings": len(completed),
            "rating": round(sum(ratings) / len(ratings), 2) if ratings else 0.0,
            "review_count": len(ratings),
            "five_star_count": sum(1 for r in ratings if r >= 5),
            "response_rate": response,
            "cancellation_rate": cancel,
            "unique_customers": len({b.get("customer_auth_id") for b in completed if b.get("customer_auth_id")}),
            "verified": bool(kyc_ok),
            "portfolio_posts": posts,
            "earnings": None,
        }
        if with_earnings:
            total = 0.0
            ids = [b["id"] for b in completed]
            try:
                for chunk in _chunks(ids, 150):
                    for r in supabase.table("booking_services").select("price").in_("booking_id", chunk).execute().data or []:
                        total += float(r.get("price") or 0)
            except Exception:
                pass
            out["earnings"] = round(total)
        return out

    def level_for(stats: Dict[str, Any], profile_pct: int) -> Dict[str, Any]:
        th = _thresholds()

        def meets(lvl: str) -> bool:
            t = th[lvl]
            return (stats["completed_bookings"] >= t["bookings"] and stats["rating"] >= t["rating"] and stats["review_count"] >= t["reviews"]
                    and profile_pct >= t["profile"] and stats["response_rate"] >= t["response"] and stats["cancellation_rate"] <= t["max_cancel"]
                    and (stats["verified"] or not t["verified"]))

        current = "none"
        for lvl in LEVEL_ORDER[1:]:
            if meets(lvl):
                current = lvl
            else:
                break
        nxt = LEVEL_ORDER[LEVEL_ORDER.index(current) + 1] if current != "platinum" else None
        reqs, progress = [], 100
        if nxt:
            t = th[nxt]

            def frac(cur, tgt):
                return 1.0 if tgt <= 0 else max(0.0, min(1.0, cur / tgt))
            rows = [
                ("bookings", "Completed bookings", stats["completed_bookings"], t["bookings"], frac(stats["completed_bookings"], t["bookings"]), ">="),
                ("rating", "Average rating", stats["rating"], t["rating"], frac(stats["rating"], t["rating"]), ">="),
                ("reviews", "Reviews", stats["review_count"], t["reviews"], frac(stats["review_count"], t["reviews"]), ">="),
                ("profile", "Profile complete (%)", profile_pct, t["profile"], frac(profile_pct, t["profile"]), ">="),
            ]
            if t["response"]:
                rows.append(("response", "Response rate (%)", stats["response_rate"], t["response"], frac(stats["response_rate"], t["response"]), ">="))
            if t["max_cancel"] < 100:
                ok = stats["cancellation_rate"] <= t["max_cancel"]
                rows.append(("cancel", "Cancellation rate (%) at most", stats["cancellation_rate"], t["max_cancel"], 1.0 if ok else 0.5, "<="))
            if t["verified"]:
                rows.append(("verified", "Identity verified", 1 if stats["verified"] else 0, 1, 1.0 if stats["verified"] else 0.0, ">="))
            reqs = [{"key": k, "label": l, "current": c, "target": tg, "met": (c >= tg if op == ">=" else c <= tg), "op": op} for k, l, c, tg, _f, op in rows]
            progress = round(100 * sum(r[4] for r in rows) / len(rows))
        return {"level": current, "next_level": nxt, "progress_pct": progress, "requirements": reqs}

    def achievements_for(stats: Dict[str, Any]) -> List[Dict[str, Any]]:
        earned = stats.get("earnings") or 0
        flags = {
            "first_booking": stats["completed_bookings"] >= 1,
            "earned_100k": earned >= 100000,
            "customers_25": stats["unique_customers"] >= 25,
            "customers_50": stats["unique_customers"] >= 50,
            "reviews_10": stats["review_count"] >= 10,
            "reviews_50": stats["review_count"] >= 50,
            "reviews_100": stats["review_count"] >= 100,
            "five_star_10": stats["five_star_count"] >= 10,
            "portfolio_10": stats["portfolio_posts"] >= 10,
            "verified": stats["verified"],
        }
        return [{"key": k, "emoji": e, "title": t, "hint": h, "earned": bool(flags[k])} for k, e, t, h in ACHIEVEMENTS]

    async def refresh(p: Dict[str, Any], with_earnings: bool = False) -> Dict[str, Any]:
        """Recompute and persist this provider's level. Returns full growth payload."""
        prof = profile_completion(p)
        stats = stats_for(p, prof["_posts"], prof["_kyc"], with_earnings)
        lv = level_for(stats, prof["percent"])
        st = p["stylist"]
        stored = st.get("growth_level") or "none"
        new_level = lv["level"]
        now = datetime.now(timezone.utc)
        grace_until = None
        warning = None
        # Levels can go down, but only after a 7 day warning period.
        if LEVEL_ORDER.index(new_level) < LEVEL_ORDER.index(stored):
            g = st.get("growth_grace_until")
            try:
                g_dt = datetime.fromisoformat(str(g).replace("Z", "+00:00")) if g else None
            except Exception:
                g_dt = None
            if g_dt is None:
                grace_until = now + timedelta(days=7)
                new_effective = stored
                warning = f"Your {LEVEL_INFO[stored]['name']} level is at risk. Improve your numbers within 7 days to keep it."
                try:
                    await create_notification(
                        recipient_auth_id=p["user"]["auth_id"], notification_type="growth_level_risk",
                        title="Your provider level is at risk", message=warning, actor_auth_id=None, metadata={"action": "growth"})
                except Exception:
                    pass
            elif g_dt > now:
                grace_until = g_dt
                new_effective = stored
                warning = f"Your {LEVEL_INFO[stored]['name']} level is at risk. Improve your numbers before {g_dt.strftime('%d %b')} to keep it."
            else:
                new_effective = new_level
        else:
            new_effective = new_level
        if LEVEL_ORDER.index(new_effective) > LEVEL_ORDER.index(stored):
            try:
                await create_notification(
                    recipient_auth_id=p["user"]["auth_id"], notification_type="growth_level_up",
                    title=f"You reached {LEVEL_INFO[new_effective]['name']}!", message="Congratulations! Your new badge is live on your profile.",
                    actor_auth_id=None, metadata={"action": "growth"})
            except Exception:
                pass
        try:
            supabase.table("stylists").update({
                "growth_level": new_effective, "growth_rank": LEVEL_ORDER.index(new_effective),
                "growth_updated_at": now.isoformat(), "growth_grace_until": grace_until.isoformat() if grace_until else None,
            }).eq("id", st["id"]).execute()
        except Exception as exc:
            logging.warning("[growth] not saved (run phase47): %s", exc)
        lv2 = dict(lv)
        lv2["level"] = new_effective
        info = LEVEL_INFO.get(new_effective)
        return {
            "profile": {k: v for k, v in prof.items() if not k.startswith("_")},
            "stats": stats, "growth": lv2, "warning": warning,
            "level_info": ({"key": new_effective, **info} if info else None),
            "next_info": ({"key": lv["next_level"], **LEVEL_INFO[lv["next_level"]]} if lv["next_level"] else None),
            "levels": [{"key": k, **LEVEL_INFO[k], "requirements": _thresholds()[k]} for k in LEVEL_ORDER[1:]],
            "achievements": achievements_for(stats),
        }

    @api_router.get("/provider/growth/me")
    async def my_growth(authorization: Optional[str] = Header(None)):
        auth_id = current_auth_id(authorization)
        p = load_provider(auth_id)
        if not p:
            raise HTTPException(404, "Provider profile not found")
        return await refresh(p, with_earnings=True)

    @api_router.get("/providers/{provider_id}/growth")
    async def public_growth(provider_id: str):
        """Public: level badge + earned achievements (no private numbers). Accepts users.id or auth id."""
        col = "id" if provider_id.isdigit() else "auth_id"
        u = supabase.table("users").select("*").eq(col, provider_id).limit(1).execute().data
        if not u:
            raise HTTPException(404, "Provider not found")
        st = supabase.table("stylists").select("*").eq("user_id", u[0]["id"]).limit(1).execute().data
        if not st:
            return {"level": "none", "level_info": None, "achievements": []}
        p = {"user": u[0], "stylist": st[0]}
        prof = profile_completion(p)
        stats = stats_for(p, prof["_posts"], prof["_kyc"], True)
        lvl = st[0].get("growth_level") or "none"
        return {
            "level": lvl,
            "level_info": ({"key": lvl, **LEVEL_INFO[lvl]} if lvl in LEVEL_INFO else None),
            "achievements": [a for a in achievements_for(stats) if a["earned"]],
        }

    async def refresh_all():
        try:
            sts = supabase.table("stylists").select("user_id").execute().data or []
        except Exception as exc:
            logging.warning("[growth] refresh_all failed: %s", exc)
            return
        for s in sts:
            try:
                u = supabase.table("users").select("auth_id").eq("id", s["user_id"]).limit(1).execute().data
                if not u or not u[0].get("auth_id"):
                    continue
                p = load_provider(u[0]["auth_id"])
                if p:
                    await refresh(p, with_earnings=False)
            except Exception as exc:
                logging.warning("[growth] refresh failed for %s: %s", s.get("user_id"), exc)

    return refresh_all
