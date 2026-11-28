import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";
import { adminShopPayoutsAPI } from "@/services/shopPayoutsApi";
import { formatMoney } from "@/utils/money";

const fmt = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

export default function AdminShopPayoutsScreen() {
  const navigate = useNavigate();
  const [key, setKey] = useState("");
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("due");

  useEffect(() => {
    const k = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!k) { navigate("/admin", { replace: true }); return; }
    setKey(k);
  }, [navigate]);

  const load = useCallback(async () => {
    if (!key) return;
    setBusy(true);
    try {
      setData(await adminShopPayoutsAPI.list(key));
    } catch (e) {
      if (e?.response?.status === 401) { sessionStorage.removeItem(ADMIN_KEY_STORAGE); navigate("/admin", { replace: true }); return; }
      toast.error(e?.response?.data?.detail || "Could not load payouts");
    } finally { setBusy(false); }
  }, [key, navigate]);
  useEffect(() => { load(); }, [load]);

  const release = async (r, force = false) => {
    if (force && !window.confirm("This payout is still on hold so the buyer can return the item. Release it anyway?")) return;
    try {
      await adminShopPayoutsAPI.release(key, r.id, force);
      toast.success(`Released ${formatMoney(r.net)} to ${r.seller_name || "seller"}'s wallet`);
      load();
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not release"); }
  };
  const releaseAll = async () => {
    if (!window.confirm("Release every payout that is due to the sellers' wallets?")) return;
    try {
      const r = await adminShopPayoutsAPI.releaseDue(key);
      toast.success(`Released ${r.released} payout(s), ${formatMoney(r.amount)}`);
      load();
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not release"); }
  };

  const rows = (data?.payouts || []).filter((r) => (tab === "due" ? r.status === "held" && r.is_due : tab === "held" ? r.status === "held" && !r.is_due : tab === "released" ? r.status === "released" : r.status === "void"));
  const s = data?.summary || {};

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      <div className="bg-white border-b px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button type="button" onClick={() => navigate("/admin/dashboard")} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-lg font-bold flex-1">Shop payouts</h1>
        <Button variant="outline" size="sm" onClick={load} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}</Button>
      </div>
      <div className="max-w-3xl mx-auto p-4 space-y-4">
        <p className="text-sm text-gray-600">How it works: when a seller's order is delivered, their money is held for {data?.hold_hours ?? 48} hours (so the buyer can return the item). After that it is <b>Due</b>. Release it and the seller's share (after the shop commission) goes into their wallet, where they withdraw it the normal way.</p>
        <div className="grid grid-cols-2 gap-3">
          {[["Due now", s.due_now, "text-red-600"], ["On hold", s.held, "text-amber-600"], ["Released", s.released, "text-green-700"], ["Commission earned", s.commission_earned, "text-purple-700"]].map(([l, v, c]) => (
            <div key={l} className="bg-white rounded-xl border p-3"><p className="text-xs text-gray-500">{l}</p><p className={`text-lg font-bold ${c}`}>{formatMoney(v || 0)}</p></div>
          ))}
        </div>
        <div className="flex gap-2 overflow-x-auto" data-testid="shop-payout-tabs">
          {[["due", "Due now"], ["held", "On hold"], ["released", "Released"], ["void", "Cancelled"]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium ${tab === k ? "bg-purple-600 text-white border-purple-600" : "bg-white"}`}>{l}</button>
          ))}
          {tab === "due" && rows.length > 0 && <Button size="sm" className="ml-auto shrink-0" onClick={releaseAll}>Release all due</Button>}
        </div>
        {!data ? <Loader2 className="h-6 w-6 animate-spin mx-auto" /> : rows.length === 0 ? (
          <p className="text-center text-gray-500 py-10">Nothing here.</p>
        ) : rows.map((r) => (
          <div key={r.id} className="bg-white rounded-xl border p-4 space-y-1" data-testid={`shop-payout-${r.id}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold break-words">{r.seller_name || "Seller"}</p>
                <p className="text-xs text-gray-500 break-all">{r.seller_email}{r.seller_phone ? ` · ${r.seller_phone}` : ""}</p>
              </div>
              <Badge className={r.status === "released" ? "bg-green-100 text-green-800" : r.status === "void" ? "bg-gray-100 text-gray-600" : r.is_due ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}>
                {r.status === "released" ? "Released" : r.status === "void" ? "Cancelled" : r.is_due ? "Due now" : "On hold"}
              </Badge>
            </div>
            <p className="text-sm">Order #{r.order_id} · Sale {formatMoney(r.gross)} − commission {formatMoney(r.commission)} ({Number(r.commission_pct)}%) = <b>{formatMoney(r.net)}</b></p>
            <p className="text-xs text-gray-500">{r.status === "released" ? `Released ${fmt(r.released_at)}` : `Due ${fmt(r.due_at)}`}</p>
            {r.status === "held" && (
              <Button size="sm" variant={r.is_due ? "default" : "outline"} onClick={() => release(r, !r.is_due)}>{r.is_due ? "Release to wallet" : "Release early"}</Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
