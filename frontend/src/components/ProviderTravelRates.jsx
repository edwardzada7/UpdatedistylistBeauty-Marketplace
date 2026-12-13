import React, { useEffect, useState, useCallback } from "react";
import { travelRatesAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

// Provider: flat travel fees per destination (e.g. Lagos 800, Abuja 1,500). Customers pick one when booking a home visit.
export default function ProviderTravelRates() {
  const [list, setList] = useState([]);
  const [destination, setDestination] = useState("");
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await travelRatesAPI.mine();
      setList(Array.isArray(r.data) ? r.data : []);
    } catch (e) { /* the page still works without this list */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    const f = Number(fee);
    if (destination.trim().length < 2) return toast.error("Type the city or state, e.g. Lagos or Abuja");
    if (fee.trim() === "" || !Number.isFinite(f) || f < 0) return toast.error("Enter the travel fee in naira (0 for free)");
    setBusy(true);
    try {
      await travelRatesAPI.create({ destination: destination.trim(), fee: f });
      setDestination("");
      setFee("");
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r) => {
    if (!window.confirm(`Remove ${r.destination}?`)) return;
    try { await travelRatesAPI.remove(r.id); load(); } catch (e) { toast.error("Could not remove"); }
  };

  return (
    <div id="travel-rates" className="mt-8 mb-32 rounded-lg border bg-white p-4 space-y-3" data-testid="travel-rates">
      <h3 className="font-semibold">Travel destinations and fees</h3>
      <p className="text-sm text-gray-600">Add places you travel to with a flat fee for each (e.g. Lagos ₦800, Abuja ₦1,500). Customers choose one when they book a home visit. The fee is added to your service price.</p>
      <div className="flex flex-wrap gap-2">
        <Input className="flex-1 min-w-[140px]" maxLength={60} value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Destination (e.g. Abuja)" />
        <Input className="w-40" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Fee in ₦" />
        <Button type="button" onClick={add} disabled={busy}>{busy ? "Saving..." : "Add"}</Button>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-gray-500">No destinations yet.</p>
      ) : (
        <ul className="divide-y">
          {list.map((r) => (
            <li key={r.id} className="flex items-center justify-between py-2 text-sm">
              <span>{r.destination} · <b>₦{Number(r.fee).toLocaleString()}</b></span>
              <Button type="button" variant="outline" size="sm" onClick={() => remove(r)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
