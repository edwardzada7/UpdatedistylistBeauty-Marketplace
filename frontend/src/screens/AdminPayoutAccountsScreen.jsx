import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adminAPI } from "@/services/api";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";

/** Admin: every saved payout (bank) account, with the owner, KYC status and whether the bank name matches. */
export default function AdminPayoutAccountsScreen() {
  const navigate = useNavigate();
  const [adminKey, setAdminKey] = useState("");
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [mismatch, setMismatch] = useState(false);

  useEffect(() => {
    const key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!key) { navigate("/admin", { replace: true }); return; }
    setAdminKey(key);
  }, [navigate]);

  useEffect(() => {
    if (!adminKey) return;
    setRows(null);
    adminAPI.payoutAccounts.list(adminKey, { mismatch })
      .then((r) => setRows(r.data || []))
      .catch((e) => { toast.error(e?.response?.data?.detail || "Could not load"); setRows([]); });
  }, [adminKey, mismatch]);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n || !rows) return rows;
    return rows.filter((o) => [o.name, o.email, o.bank_name, o.account_number, o.account_name].join(" ").toLowerCase().includes(n));
  }, [rows, q]);

  const copy = (t) => { try { navigator.clipboard.writeText(t); toast.success("Copied"); } catch { /* ignore */ } };

  if (!adminKey) return null;
  return (
    <div className="max-w-4xl mx-auto p-4 space-y-3" data-testid="admin-payout-accounts">
      <button type="button" onClick={() => navigate("/admin")} className="flex items-center gap-1 text-sm text-gray-600"><ArrowLeft className="h-4 w-4" /> Admin</button>
      <h1 className="text-xl font-bold">Payout accounts {rows ? <span className="text-gray-500 font-normal text-base">({rows.length})</span> : null}</h1>
      <div className="flex gap-2 flex-wrap items-center">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, bank, account number…" className="flex-1 min-w-[220px] border rounded-lg px-3 py-2 text-sm" data-testid="payout-search" />
        <Button size="sm" variant={mismatch ? "default" : "outline"} onClick={() => setMismatch((v) => !v)}>Name differs from KYC</Button>
      </div>
      {shown === null ? <Loader2 className="h-6 w-6 animate-spin mx-auto mt-8" /> : shown.length === 0 ? <p className="text-gray-500 text-center mt-8">No payout accounts.</p> : shown.map((o) => (
        <div key={o.auth_id} className="rounded-xl border bg-white p-4 text-sm" data-testid="payout-row">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-semibold">{o.name || "Unknown"} <span className="text-xs text-gray-500 font-normal">{o.role || ""}{o.email ? ` · ${o.email}` : ""}</span></p>
              <p className="mt-1"><b>{o.bank_name}</b> · {o.account_number} · {o.account_name}</p>
              <p className="text-xs mt-1 text-gray-600">
                KYC: <b className={o.kyc_status === "verified" ? "text-green-700" : "text-amber-700"}>{o.kyc_status}</b>
                {o.name_match === false ? <span className="text-red-600"> · account name differs from KYC name</span> : o.name_match ? <span className="text-green-700"> · name matches KYC</span> : null}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => copy(`${o.bank_name} ${o.account_number} ${o.account_name}`)}>Copy</Button>
          </div>
        </div>
      ))}
    </div>
  );
}
