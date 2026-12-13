import React, { useEffect, useState, useCallback } from "react";
import api, { travelRatesAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

// Provider: flat travel fees per destination (e.g. Lagos 800, Abuja 1,500). Customers pick one when booking a home visit.
export default function ProviderTravelRates() {
  const [list, setList] = useState([]);
  const [destination, setDestination] = useState("");
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState(false);
  const [radius, setRadius] = useState("");
  const [perKm, setPerKm] = useState("");
  const [savingRange, setSavingRange] = useState(false);

  useEffect(() => {
    api.get("/me/travel-range").then((r) => {
      setRadius(r.data?.travel_radius_km != null ? String(r.data.travel_radius_km) : "");
      setPerKm(r.data?.travel_fee_per_km != null ? String(r.data.travel_fee_per_km) : "");
    }).catch(() => {});
  }, []);

  const saveRange = async () => {
    const rad = radius.trim() === "" ? null : Number(radius);
    const fee = perKm.trim() === "" ? null : Number(perKm);
    if ((rad !== null && !(rad >= 0 && rad <= 200)) || (fee !== null && !(fee >= 0))) return toast.error("Enter a range between 0 and 200 km and a fee of 0 or more");
    setSavingRange(true);
    try {
      await api.put("/me/travel-range", { travel_radius_km: rad, travel_fee_per_km: fee });
      toast.success("Nearby travel pricing saved");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Could not save");
    } finally {
      setSavingRange(false);
    }
  };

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
      <div className="rounded-lg bg-gray-50 p-3 space-y-2" data-testid="nearby-travel">
        <p className="text-sm font-medium">Nearby visits (fee by distance)</p>
        <p className="text-xs text-gray-600">How far you travel from your location, and your fee for each km. Leave the range blank if you only travel to the destinations below.</p>
        <div className="flex flex-wrap gap-2">
          <Input className="w-44" inputMode="decimal" value={radius} onChange={(e) => setRadius(e.target.value)} placeholder="Range in km, e.g. 15" />
          <Input className="w-44" inputMode="decimal" value={perKm} onChange={(e) => setPerKm(e.target.value)} placeholder="Fee per km in ₦" />
          <Button type="button" variant="outline" onClick={saveRange} disabled={savingRange}>{savingRange ? "Saving..." : "Save"}</Button>
        </div>
      </div>
      <p className="text-sm font-medium pt-2">Flat-rate destinations</p>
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
