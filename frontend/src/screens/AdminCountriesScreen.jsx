import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";
import { countriesAPI } from "@/services/api";

export default function AdminCountriesScreen() {
  const navigate = useNavigate();
  const [key, setKey] = useState("");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState("");
  const [nums, setNums] = useState({});

  useEffect(() => {
    const k = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!k) { navigate("/admin", { replace: true }); return; }
    setKey(k);
  }, [navigate]);

  const load = useCallback(async () => {
    if (!key) return;
    try {
      const r = await countriesAPI.adminList(key);
      setRows(r.data.countries || []);
      setNums(Object.fromEntries((r.data.countries || []).map((c) => [c.code, c.emergency_number])));
    } catch (e) {
      if (e?.response?.status === 401) { sessionStorage.removeItem(ADMIN_KEY_STORAGE); navigate("/admin", { replace: true }); return; }
      toast.error("Could not load countries");
    }
  }, [key, navigate]);
  useEffect(() => { load(); }, [load]);

  const update = async (code, body, okMsg) => {
    setBusy(code);
    try {
      await countriesAPI.adminUpdate(key, code, body);
      toast.success(okMsg);
      await load();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not update");
    } finally { setBusy(""); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      <div className="bg-white border-b px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button type="button" onClick={() => navigate("/admin/dashboard")} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-lg font-bold flex-1">Countries</h1>
      </div>
      <div className="max-w-2xl mx-auto p-4 space-y-3">
        <p className="text-sm text-gray-600">Switch a country on when you're ready to launch there. A country can only be switched on once its payments have been set up and tested.</p>
        {rows === null ? <Loader2 className="h-6 w-6 animate-spin mx-auto" /> : rows.map((c) => (
          <div key={c.code} className="bg-white rounded-xl border p-4 space-y-3" data-testid={`country-${c.code}`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold">{c.flag} {c.name} <span className="text-xs font-normal text-gray-500">{c.currency} ({c.symbol}) · {c.dial_code}</span></p>
                <p className="text-xs text-gray-500">Payments: {c.gateway}{c.gateway === "stripe" ? (c.gateway_configured ? " (key set)" : " (key not set)") : ""} · {c.payments_ready ? "ready" : "not ready yet"}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge className={c.enabled ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}>{c.enabled ? "ON" : "OFF"}</Badge>
                <Button size="sm" variant={c.enabled ? "outline" : "default"} disabled={busy === c.code} onClick={() => update(c.code, { enabled: !c.enabled }, c.enabled ? `${c.name} switched off` : `${c.name} switched on`)} data-testid={`toggle-${c.code}`}>
                  {busy === c.code ? <Loader2 className="h-4 w-4 animate-spin" /> : c.enabled ? "Turn off" : "Turn on"}
                </Button>
              </div>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="text-xs text-gray-500">Emergency number shown on SOS</label>
                <Input value={nums[c.code] ?? ""} onChange={(e) => setNums({ ...nums, [c.code]: e.target.value })} inputMode="numeric" maxLength={6} />
              </div>
              <Button size="sm" variant="outline" disabled={busy === c.code || nums[c.code] === c.emergency_number} onClick={() => update(c.code, { emergency_number: nums[c.code] }, "Saved")}>Save</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
