import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Circle, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import api from "@/services/api";

// Delivery timeline for orders that iStylist fulfils itself. Renders nothing for ordinary seller orders.
export default function DropshipTracker({ orderId, token }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const qs = token ? `?t=${encodeURIComponent(token)}` : "";

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/shop/orders/${orderId}/delivery${qs}`);
      setInfo(res.data);
    } catch {
      setInfo(null);
    }
  }, [orderId, qs]);
  useEffect(() => { load(); }, [load]);

  if (!info?.is_dropship) return null;

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/shop/orders/${orderId}/confirm-received${qs}`);
      setInfo(res.data);
      toast.success("Thank you for confirming");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not confirm. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-pink-100 bg-pink-50 p-3" data-testid="dropship-tracker">
      <div className="flex items-center gap-2 text-sm font-semibold text-pink-900"><Truck className="h-4 w-4" /> Delivery by iStylist</div>
      <ol className="mt-2 space-y-1">
        {info.steps.map((s) => (
          <li key={s.key} className={`flex items-center gap-2 text-sm ${s.done ? "text-gray-900" : "text-gray-400"}`}>
            {s.done ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <Circle className="h-4 w-4" />} {s.label}
          </li>
        ))}
      </ol>
      {info.promised_date && info.stage !== "delivered" && <p className="text-xs text-gray-700 mt-2">Expected delivery by <b>{info.promised_date}</b></p>}
      {(info.tracking_carrier || info.tracking_number) && (
        <p className="text-xs text-gray-700 mt-1">Courier: {info.tracking_carrier || "-"}{info.tracking_number ? ` · Tracking: ${info.tracking_number}` : ""}</p>
      )}
      {info.problem && <p className="text-xs text-red-700 mt-2">We are looking into a delay with this order. We will update you soon.</p>}
      {info.can_confirm && (
        <Button size="sm" className="mt-3" disabled={busy} onClick={confirm} data-testid="confirm-received">I have received it</Button>
      )}
      {info.buyer_confirmed && <p className="text-xs text-green-700 mt-2">You confirmed this order arrived.</p>}
      <p className="text-xs text-gray-500 mt-2">Something wrong? Use Request refund on this order, or contact support.</p>
    </div>
  );
}
