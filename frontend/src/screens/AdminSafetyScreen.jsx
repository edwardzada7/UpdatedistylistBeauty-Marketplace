import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, Phone } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";
import { adminSafetyAPI } from "@/services/api";

const fmt = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

export default function AdminSafetyScreen() {
  const navigate = useNavigate();
  const [key, setKey] = useState("");
  const [tab, setTab] = useState("open");
  const [alerts, setAlerts] = useState(null);

  useEffect(() => {
    const k = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!k) { navigate("/admin", { replace: true }); return; }
    setKey(k);
  }, [navigate]);

  const load = useCallback(async () => {
    if (!key) return;
    try {
      const r = await adminSafetyAPI.list(key, tab);
      setAlerts(r.data.alerts || []);
    } catch (e) {
      if (e?.response?.status === 401) { sessionStorage.removeItem(ADMIN_KEY_STORAGE); navigate("/admin", { replace: true }); return; }
      toast.error(e?.response?.data?.detail || "Could not load alerts");
    }
  }, [key, tab, navigate]);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  const resolve = async (a) => {
    const note = window.prompt("What happened / what was done? (optional)") ?? null;
    if (note === null) return;
    try { await adminSafetyAPI.resolve(key, a.id, note); toast.success("Marked resolved"); load(); } catch { toast.error("Could not resolve"); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      <div className="bg-white border-b px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button type="button" onClick={() => navigate("/admin/dashboard")} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-lg font-bold flex-1">Safety alerts</h1>
      </div>
      <div className="max-w-2xl mx-auto p-4 space-y-4">
        <div className="flex gap-2">
          {[["open", "Open"], ["resolved", "Resolved"]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setAlerts(null); setTab(k); }} className={`rounded-full border px-4 py-1.5 text-sm font-medium ${tab === k ? "bg-purple-600 text-white border-purple-600" : "bg-white"}`}>{l}</button>
          ))}
        </div>
        {alerts === null ? <Loader2 className="h-6 w-6 animate-spin mx-auto" /> : alerts.length === 0 ? <p className="text-center text-gray-500 py-10">No {tab} alerts.</p> : alerts.map((a) => (
          <div key={a.id} className={`bg-white rounded-xl border p-4 space-y-2 ${a.status === "open" ? "border-red-300" : ""}`} data-testid={`safety-alert-${a.id}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold">{a.kind === "sos" ? "SOS" : "Missed safety check"} · {a.user?.name || "User"} ({a.role || "user"})</p>
                <p className="text-xs text-gray-500">{fmt(a.created_at)}</p>
              </div>
              <Badge className={a.kind === "sos" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}>{a.kind === "sos" ? "SOS" : "No check-in"}</Badge>
            </div>
            {a.message && <p className="text-sm">{a.message}</p>}
            {a.booking && <p className="text-sm text-gray-700">Booking #{a.booking.id} · {a.booking.booking_date} {String(a.booking.booking_time).slice(0, 5)}{a.booking.customer_address ? ` · ${a.booking.customer_address}` : ""}</p>}
            <div className="flex flex-wrap gap-2">
              {a.user?.phone && <a href={`tel:${a.user.phone}`} className="inline-flex items-center gap-1 rounded-lg bg-red-600 text-white px-3 py-1.5 text-sm"><Phone className="h-4 w-4" />Call {a.user.phone}</a>}
              {a.emergency_contact?.phone && <a href={`tel:${a.emergency_contact.phone}`} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm"><Phone className="h-4 w-4" />Emergency contact: {a.emergency_contact.name}</a>}
              {a.map_url && <a href={a.map_url} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg border px-3 py-1.5 text-sm">Open location</a>}
              {a.status === "open" && <Button size="sm" variant="outline" onClick={() => resolve(a)}>Mark resolved</Button>}
            </div>
            {a.resolved_note && <p className="text-xs text-gray-500">Note: {a.resolved_note}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
