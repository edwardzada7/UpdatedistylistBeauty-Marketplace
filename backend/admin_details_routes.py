"""Admin 'full details' lookups so moderators can decide with the facts in front of them.

Read-only. Everything is best effort: a missing table or row just leaves that section out.
  GET /admin/reports/{id}/details          -> the reported thing (post, provider, product, shop owner, event, ...) + reporter
  GET /admin/support/tickets/{id}/details  -> the writer's account + the shop order / booking the ticket is about
  GET /admin/pending-summary               -> counts of everything waiting on the admin (dashboard card)
"""
import logging
import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException

from consultation_routes import _admin_key

logger = logging.getLogger(__name__)

USER_FIELDS = "id, auth_id, name, email, phone, role, city, country, location_address, created_at"


def register_admin_detail_routes(api_router: APIRouter, supabase: Any) -> None:
    def one(table: str, col: str, val: Any, cols: str = "*") -> Optional[Dict[str, Any]]:
        try:
            rows = supabase.table(table).select(cols).eq(col, val).limit(1).execute().data or []
            return rows[0] if rows else None
        except Exception as exc:  # noqa: BLE001
            logger.info("admin details: %s lookup skipped: %s", table, exc)
            return None

    def many(table: str, col: str, val: Any, cols: str = "*", limit: int = 20) -> List[Dict[str, Any]]:
        try:
            return supabase.table(table).select(cols).eq(col, val).limit(limit).execute().data or []
        except Exception as exc:  # noqa: BLE001
            logger.info("admin details: %s list skipped: %s", table, exc)
            return []

    def person(auth_id: Any = None, user_id: Any = None, email: Any = None) -> Optional[Dict[str, Any]]:
        u = one("users", "auth_id", str(auth_id), USER_FIELDS) if auth_id else None
        if not u and user_id:
            u = one("users", "id", user_id, USER_FIELDS)
        if not u and email:
            u = one("users", "email", str(email).strip().lower(), USER_FIELDS) or one("users", "email", str(email).strip(), USER_FIELDS)
        if not u:
            return None
        out = dict(u)
        sty = one("stylists", "user_id", u["id"], "business_name, provider_type, location, phone")
        if sty:
            out["business_name"] = sty.get("business_name")
            out["provider_type"] = sty.get("provider_type")
        return out

    def listing_counts(auth_id: Any) -> Dict[str, int]:
        counts: Dict[str, int] = {}
        for label, table, col in (("posts", "provider_posts", "provider_auth_id"), ("products", "products", "stylist_auth_id")):
            try:
                r = supabase.table(table).select("id", count="exact").eq(col, str(auth_id)).limit(1).execute()
                counts[label] = r.count or 0
            except Exception:  # noqa: BLE001
                pass
        try:
            r = supabase.table("reports").select("id", count="exact").eq("target_id", str(auth_id)).limit(1).execute()
            counts["reports_against"] = r.count or 0
        except Exception:  # noqa: BLE001
            pass
        return counts

    def target_details(target_type: str, target_id: str) -> Dict[str, Any]:
        t, tid = target_type, str(target_id)
        out: Dict[str, Any] = {"type": t, "id": tid, "found": False}
        if t == "post":
            post = one("provider_posts", "id", tid)
            if post:
                out.update(found=True, post=post, images=_post_images(post), author=person(post.get("provider_auth_id"), post.get("provider_id")))
        elif t in ("provider", "customer"):
            who = person(tid) or (person(None, tid) if tid.isdigit() else None)
            if who:
                out.update(found=True, person=who, stats=listing_counts(who.get("auth_id")))
        elif t == "review":
            rv = one("reviews", "id", tid)
            if rv:
                out.update(found=True, review=rv, author=person(rv.get("customer_auth_id") or rv.get("reviewer_auth_id")), about=person(rv.get("provider_auth_id")))
        elif t == "event":
            ev = one("events", "id", tid)
            if ev:
                out.update(found=True, event=ev, organizer=person(ev.get("organizer_auth_id")) if ev.get("organizer_type") != "admin" else None)
        elif t == "product":
            pr = one("products", "id", tid)
            if pr:
                owner = person(pr.get("stylist_auth_id")) if pr.get("stylist_auth_id") else None
                out.update(found=True, product=pr, owner=owner, owner_stats=listing_counts(pr.get("stylist_auth_id")) if owner else None)
        elif t == "shop":
            who = person(tid)
            if who:
                prods = many("products", "stylist_auth_id", tid, "id, name, price, is_active", 12)
                out.update(found=True, person=who, products=prods, stats=listing_counts(tid))
        elif t == "chat":
            ch = one("chats", "id", tid)
            if ch:
                out.update(found=True, chat=ch)
        return out

    def _post_images(post: Dict[str, Any]) -> List[str]:
        imgs: List[str] = []
        for key in ("image_urls", "images", "media_urls"):
            v = post.get(key)
            if isinstance(v, list):
                imgs += [x if isinstance(x, str) else (x or {}).get("url") for x in v]
        if post.get("image_url"):
            imgs.insert(0, post["image_url"])
        seen, out = set(), []
        for u in imgs:
            if u and u not in seen:
                seen.add(u)
                out.append(u)
        return out

    @api_router.get("/admin/reports/{report_id}/details", dependencies=[Depends(_admin_key)])
    def report_details(report_id: int):
        rep = one("reports", "id", report_id)
        if not rep:
            raise HTTPException(status_code=404, detail="Report not found")
        return {
            "report": rep,
            "reporter": person(rep.get("reporter_auth_id")),
            "target": target_details(rep.get("target_type") or "", rep.get("target_id") or ""),
            "other_reports_on_target": [
                {"id": r["id"], "reason": r.get("reason"), "status": r.get("status"), "created_at": r.get("created_at")}
                for r in many("reports", "target_id", str(rep.get("target_id")), "id, reason, status, created_at", 20) if r["id"] != report_id
            ],
        }

    @api_router.get("/admin/support/tickets/{ticket_id}/details", dependencies=[Depends(_admin_key)])
    def ticket_details(ticket_id: int):
        t = one("support_tickets", "id", ticket_id)
        if not t:
            raise HTTPException(status_code=404, detail="Ticket not found")
        text = f"{t.get('subject') or ''}\n{t.get('message') or ''}"
        related: Dict[str, Any] = {}
        m = re.search(r"shop order\s*#?(\d+)", text, re.I)
        if m:
            order = one("shop_orders", "id", int(m.group(1)))
            if order:
                items = many("shop_order_items", "order_id", order["id"], "*", 30)
                names = {}
                try:
                    ids = [i["product_id"] for i in items if i.get("product_id")]
                    if ids:
                        for p in supabase.table("products").select("id, name, stylist_auth_id").in_("id", ids).execute().data or []:
                            names[p["id"]] = p
                except Exception:  # noqa: BLE001
                    pass
                for i in items:
                    p = names.get(i.get("product_id")) or {}
                    i["product_name"] = p.get("name")
                    i["seller"] = (person(p.get("stylist_auth_id")) or {}).get("name") if p.get("stylist_auth_id") else "iStylist Official"
                related["shop_order"] = {"order": order, "items": items, "buyer": person(order.get("customer_auth_id"))}
        m = re.search(r"booking\s*#?(\d+)", text, re.I)
        if m:
            b = one("bookings", "id", int(m.group(1)))
            if b:
                # A booking may store people as auth ids or as numeric user ids; try every form we know
                cust = person(b.get("customer_auth_id"), b.get("customer_id"))
                pv = b.get("provider_auth_id") or b.get("provider_id")
                prov = person(b.get("provider_auth_id"), b.get("provider_id") if isinstance(b.get("provider_id"), int) else None)
                if not prov and pv and not isinstance(pv, int):
                    prov = person(pv)
                if not prov and b.get("stylist_id"):
                    sty = one("stylists", "id", b.get("stylist_id"), "user_id")
                    prov = person(None, sty.get("user_id")) if sty else None
                related["booking"] = {"booking": b, "customer": cust, "provider": prov}
        writer = person(t.get("user_auth_id"), None, t.get("email"))
        if not writer:  # not signed in or account gone: still show who wrote it
            writer = {"name": t.get("name"), "email": t.get("email"), "note": "Not matched to an account"}
        earlier = []
        if t.get("user_auth_id"):
            earlier = [x for x in many("support_tickets", "user_auth_id", t["user_auth_id"], "id, subject, status, created_at", 20) if x["id"] != ticket_id]
        return {"ticket": t, "writer": writer, "earlier_tickets": earlier, "related": related}

    @api_router.get("/admin/pending-summary", dependencies=[Depends(_admin_key)])
    def pending_summary():
        def count(table: str, col: str, val: Any) -> int:
            try:
                r = supabase.table(table).select("id", count="exact").eq(col, val).limit(1).execute()
                return int(r.count or 0)
            except Exception:  # noqa: BLE001
                return 0

        def count_in(table: str, col: str, vals: List[str]) -> int:
            try:
                r = supabase.table(table).select("id", count="exact").in_(col, vals).limit(1).execute()
                return int(r.count or 0)
            except Exception:  # noqa: BLE001
                return 0

        items = [
            {"key": "tickets", "label": "Open support tickets", "count": count_in("support_tickets", "status", ["open", "in_progress"]), "path": "/admin/support"},
            {"key": "reports", "label": "Reports to review", "count": count_in("reports", "status", ["pending", "under_review"]), "path": "/admin/reports"},
            {"key": "kyc", "label": "KYC to review", "count": count("kyc_submissions", "status", "pending"), "path": "/admin/kyc"},
            {"key": "withdrawals", "label": "Withdrawals to pay", "count": count("withdrawal_requests", "status", "pending"), "path": "/admin/withdrawals"},
            {"key": "shop_refunds", "label": "Shop refunds escalated", "count": _escalated_refunds(), "path": "/admin/shop-moderation"},
            {"key": "payouts", "label": "Shop payouts held", "count": count("shop_payouts", "status", "held"), "path": "/admin/shop-payouts"},
        ]
        return {"items": items, "total": sum(i["count"] for i in items)}

    def _escalated_refunds() -> int:
        try:
            r = supabase.table("shop_orders").select("id", count="exact").not_.is_("refund_escalated_at", "null").neq("status", "refunded").limit(1).execute()
            return int(r.count or 0)
        except Exception:  # noqa: BLE001
            return 0
