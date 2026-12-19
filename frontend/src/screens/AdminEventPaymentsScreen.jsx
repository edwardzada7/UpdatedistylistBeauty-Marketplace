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
  const [ready, setReady] = useState(null);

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
  const loadReady = useCallback(async () => {
    if (!adminKey) return;
    try { const r = await adminAPI.eventPayments.ready(adminKey); setReady(r.data || []); } catch { setReady([]); }
  }, [adminKey]);
  useEffect(() => { load(); loadReady(); }, [load, loadReady]);

  const settle = async (g) => {
    if (!window.confirm(`Credit ${g.planner} with ₦${Number(g.total).toLocaleString()} (less commission)? It goes to their wallet, ready for withdrawal.`)) return;
    setBusy(g.provider_auth_id);
    try {
      const r = await adminAPI.eventPayments.settle(adminKey, { provider_auth_id: g.provider_auth_id });
      toast.success(`Settled ${r.data.released} payment(s), ₦${Number(r.data.total).toLocaleString()}${r.data.failed ? `, ${r.data.failed} failed` : ""}`);
      await Promise.all([load(), loadReady()]);
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not settle"); } finally { setBusy(null); }
  };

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
      <div className="rounded-xl border bg-green-50 p-4" data-testid="ready-to-settle">
        <p className="font-semibold">Ready to settle</p>
        <p className="text-xs text-gray-600 mb-2">Held payments where the event was marked delivered or its date has passed, and the client has no open complaint. Settling credits the planner's wallet.</p>
        {ready === null ? <Loader2 className="h-5 w-5 animate-spin" /> : ready.length === 0 ? <p className="text-sm text-gray-500">Nobody to settle right now.</p> : ready.map((g) => (
          <div key={g.provider_auth_id} className="rounded-lg border bg-white p-3 mb-2 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{g.planner} · ₦{Number(g.total).toLocaleString()}</p>
                <p className="text-xs text-gray-600">
                  KYC: <b className={g.kyc_status === "verified" ? "text-green-700" : "text-amber-700"}>{g.kyc_status}</b> · Payout account: <b className={g.has_payout_account ? "text-green-700" : "text-red-600"}>{g.has_payout_account ? "added" : "missing"}</b>
                  {g.other_open_disputes > 0 ? <span className="text-red-600"> · {g.other_open_disputes} other open complaint(s)</span> : null}
                </p>
                {g.payout_account && (
                  <p className="text-xs text-gray-800 mt-1" data-testid="admin-payout-account">Pay to: <b>{g.payout_account.bank_name}</b> · {g.payout_account.account_number} · {g.payout_account.account_name}{g.payout_account.name_match === false ? <span className="text-red-600"> (name differs from KYC)</span> : null}</p>
                )}
              </div>
              <Button size="sm" disabled={busy === g.provider_auth_id} onClick={() => settle(g)} data-testid="settle-planner">Settle</Button>
            </div>
            <ul className="mt-2 text-xs text-gray-600 list-disc pl-4">
              {g.payments.map((p) => <li key={p.id}>{p.event_type}{p.event_date ? ` · ${p.event_date}` : ""} · {p.label} ₦{Number(p.amount).toLocaleString()} <span className="text-gray-400">({p.reason})</span></li>)}
            </ul>
          </div>
        ))}
      </div>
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
