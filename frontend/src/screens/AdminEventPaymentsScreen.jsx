import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adminAPI } from "@/services/api";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";

const STATUS = [["paid", "Held"], ["due", "Unpaid"], ["released", "Released"], ["refunded", "Refunded"]];

/** Admin: event milestone payments. "Held" ones are paid by the client and waiting for release or a refund. */
export default function AdminEventPaymentsScreen() {
  const navigate = useNavigate();
  const [adminKey, setAdminKey] = useState("");
  const [status, setStatus] = useState("paid");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    const key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!key) { navigate("/admin", { replace: true }); return; }
    setAdminKey(key);
  }, [navigate]);

  const load = useCallback(async () => {
    if (!adminKey) return;
    setRows(null);
    try { const r = await adminAPI.eventPayments.list(adminKey, status); setRows(r.data || []); }
    catch (e) { toast.error(e?.response?.data?.detail || "Could not load"); setRows([]); }
  }, [adminKey, status]);
  useEffect(() => { load(); }, [load]);

  const act = async (p, kind) => {
    const text = kind === "release"
      ? `Release ₦${Number(p.amount).toLocaleString()} to ${p.planner || "the planner"}'s wallet (less the commission)?`
      : `Mark ₦${Number(p.amount).toLocaleString()} as refunded to ${p.customer || "the client"}? Remember to send the money back from Paystack yourself.`;
    if (!window.confirm(text)) return;
    setBusy(p.id);
    try { await adminAPI.eventPayments[kind](adminKey, p.id); toast.success(kind === "release" ? "Released" : "Marked as refunded"); await load(); }
    catch (e) { toast.error(e?.response?.data?.detail || "Could not complete"); } finally { setBusy(null); }
  };

  if (!adminKey) return null;
  return (
    <div className="max-w-3xl mx-auto p-4 space-y-3" data-testid="admin-event-payments">
      <button type="button" onClick={() => navigate("/admin")} className="flex items-center gap-1 text-sm text-gray-600"><ArrowLeft className="h-4 w-4" /> Admin</button>
      <h1 className="text-xl font-bold">Event payments</h1>
      <div className="flex gap-2 flex-wrap">
        {STATUS.map(([k, l]) => <Button key={k} size="sm" variant={status === k ? "default" : "outline"} onClick={() => setStatus(k)}>{l}</Button>)}
      </div>
      {rows === null ? <Loader2 className="h-6 w-6 animate-spin mx-auto mt-8" /> : rows.length === 0 ? <p className="text-gray-500 text-center mt-8">Nothing here.</p> : rows.map((p) => (
        <div key={p.id} className="rounded-xl border bg-white p-4 text-sm">
          <p className="font-semibold">{p.event_type} {p.event_date ? `· ${p.event_date}` : ""} · {p.label}</p>
          <p className="text-gray-600">Client: {p.customer || "?"} · Planner: {p.planner || "?"}</p>
          <p className="mt-1">₦{Number(p.amount).toLocaleString()} {p.commission != null ? `· commission ₦${Number(p.commission).toLocaleString()}` : ""} {p.reference ? <span className="text-xs text-gray-400">· {p.reference}</span> : null}</p>
          {p.status === "paid" && (
            <div className="flex gap-2 mt-3">
              <Button size="sm" disabled={busy === p.id} onClick={() => act(p, "release")}>Release to planner</Button>
              <Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => act(p, "refund")}>Refund client</Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
