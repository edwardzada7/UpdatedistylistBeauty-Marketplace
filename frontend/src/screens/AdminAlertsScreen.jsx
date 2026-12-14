import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Bell, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adminAPI } from "@/services/api";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";

const ICON = { dropship_order: "📦", event_payment: "💰", report: "🚩", support: "💬", feedback: "⭐", withdrawal: "🏦" };

/** Admin: everything that needs your attention, newest first. */
export default function AdminAlertsScreen() {
  const navigate = useNavigate();
  const [adminKey, setAdminKey] = useState("");
  const [rows, setRows] = useState(null);

  useEffect(() => {
    const key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!key) { navigate("/admin", { replace: true }); return; }
    setAdminKey(key);
  }, [navigate]);

  const load = useCallback(async () => {
    if (!adminKey) return;
    try { const r = await adminAPI.alerts.list(adminKey); setRows(r.data?.alerts || []); }
    catch (e) { toast.error(e?.response?.data?.detail || "Could not load alerts"); setRows([]); }
  }, [adminKey]);
  useEffect(() => { load(); }, [load]);

  const open = async (a) => {
    if (!a.read) { try { await adminAPI.alerts.read(adminKey, a.id); } catch { /* ignore */ } }
    if (a.link) navigate(a.link); else load();
  };
  const readAll = async () => {
    try { await adminAPI.alerts.readAll(adminKey); await load(); } catch { toast.error("Could not update"); }
  };

  return (
    <div className="max-w-2xl mx-auto p-4">
      <div className="flex items-center gap-3 mb-4">
        <button onClick={() => navigate("/admin/dashboard")} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-xl font-semibold flex-1 flex items-center gap-2"><Bell className="h-5 w-5" /> Alerts</h1>
        <Button variant="outline" size="sm" onClick={readAll}>Mark all read</Button>
      </div>
      {rows === null ? <Loader2 className="h-6 w-6 animate-spin mx-auto mt-10" /> : rows.length === 0 ? (
        <p className="text-sm text-gray-500 text-center mt-10">No alerts yet. New orders, held event payments, reports, support tickets, feedback and withdrawal requests will show here.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((a) => (
            <button key={a.id} onClick={() => open(a)} className={`w-full text-left rounded-xl border p-3 flex gap-3 ${a.read ? "bg-white" : "bg-amber-50 border-amber-300"}`} data-testid="admin-alert-row">
              <span className="text-xl">{ICON[a.kind] || "🔔"}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-medium text-sm">{a.title}</span>
                <span className="block text-sm text-gray-600">{a.message}</span>
                <span className="block text-xs text-gray-400 mt-1">{new Date(a.created_at).toLocaleString()}</span>
              </span>
              {!a.read && <span className="h-2 w-2 rounded-full bg-red-500 mt-2" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
