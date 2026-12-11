import { useEffect, useState } from "react";
import { Truck } from "lucide-react";
import api from "@/services/api";

// "Delivery in 2-5 days · Local" for products iStylist ships itself. Nothing for other products.
export default function DeliveryEstimate({ productId }) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get(`/shop/dropship-info?ids=${productId}`).then((r) => { if (alive) setInfo(r.data?.[String(productId)] || null); }).catch(() => {});
    return () => { alive = false; };
  }, [productId]);
  if (!info) return null;
  const intl = info.origin === "international";
  return (
    <p className="mt-2 inline-flex items-center gap-2 text-sm rounded-lg bg-pink-50 text-pink-900 px-3 py-1.5" data-testid="delivery-estimate">
      <Truck className="h-4 w-4" />
      Delivery in {info.lead_days_min}-{info.lead_days_max} days · {intl ? "Ships from abroad" : "Local"} · Fulfilled by iStylist
    </p>
  );
}
