import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import api from "@/services/api";

// Delivery, refund and returns rules shown at checkout, only when the cart holds items iStylist ships itself.
export default function DropshipReturnsNotice({ productIds }) {
  const [info, setInfo] = useState({});
  const key = (productIds || []).join(",");
  useEffect(() => {
    let alive = true;
    if (!key) return undefined;
    api.get(`/shop/dropship-info?ids=${key}`).then((r) => { if (alive) setInfo(r.data || {}); }).catch(() => {});
    return () => { alive = false; };
  }, [key]);
  const rows = Object.values(info);
  if (!rows.length) return null;
  const intl = rows.some((r) => r.origin === "international");
  const maxDays = Math.max(...rows.map((r) => Number(r.lead_days_max) || 0));
  const windowDays = intl ? 7 : 3;
  const lines = [
    `Delivery: up to ${maxDays} days${intl ? " (some items ship from abroad)" : ""}. Track it in My Orders.`,
    `When it arrives, tap "Confirm received". If you don't, we treat it as received ${windowDays} days after delivery.`,
    "Report a problem (not delivered, wrong, damaged or faulty item) in the order before then, with photos, and we will refund you.",
    "Not delivered in time? You get a full refund.",
    "Opened beauty and personal-care items cannot be returned for change of mind.",
    "Refunds are paid back by iStylist, usually within a few working days.",
  ];
  return (
    <div className="bg-pink-50 border border-pink-100 rounded-xl p-4" data-testid="dropship-returns-notice">
      <h3 className="font-semibold text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-pink-600" />Delivery, refunds and returns</h3>
      <ul className="mt-2 space-y-1 text-xs text-gray-700 list-disc pl-5">
        {lines.map((l) => <li key={l}>{l}</li>)}
      </ul>
    </div>
  );
}
