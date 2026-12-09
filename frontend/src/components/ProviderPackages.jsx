import React, { useEffect, useState, useCallback } from "react";
import { bundlesAPI, providerServicesAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

// Provider: create service packages (several services, one lower price).
export default function ProviderPackages({ providerId }) {
  const [services, setServices] = useState([]);
  const [list, setList] = useState([]);
  const [editing, setEditing] = useState(null); // null | {id?, name, description, service_ids, price}
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, b] = await Promise.all([providerServicesAPI.getByProviderId(providerId, true), bundlesAPI.mine()]);
      setServices((s.data || []).filter((x) => x.is_active !== false));
      setList(Array.isArray(b.data) ? b.data : []);
    } catch (e) { /* the page still works without packages */ }
  }, [providerId]);
  useEffect(() => { if (providerId) load(); }, [providerId, load]);

  const chosen = editing ? services.filter((s) => editing.service_ids.includes(s.id)) : [];
  const full = chosen.reduce((n, s) => n + Number(s.price || 0), 0);
  const mins = chosen.reduce((n, s) => n + Number(s.duration_minutes || 0), 0);
  const price = Number(editing?.price || 0);

  const save = async () => {
    if (!editing.name.trim()) return toast.error("Give the package a name");
    if (chosen.length < 2) return toast.error("Pick at least two services");
    if (!(price > 0)) return toast.error("Enter the package price");
    if (price > full) return toast.error(`The price cannot be more than the services added up (₦${full.toLocaleString()})`);
    setBusy(true);
    try {
      const body = { name: editing.name.trim(), description: editing.description || null, service_ids: editing.service_ids, price, active: editing.active !== false };
      if (editing.id) await bundlesAPI.update(editing.id, body); else await bundlesAPI.create(body);
      toast.success("Package saved");
      setEditing(null);
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not save the package");
    } finally { setBusy(false); }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this package?")) return;
    try { await bundlesAPI.remove(id); load(); } catch (e) { toast.error("Could not delete"); }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 mt-4" data-testid="provider-packages">
      <div className="bg-white rounded-xl border p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Packages</h2>
            <p className="text-xs text-gray-500">Bundle services at one lower price. Customers book it as one booking.</p>
          </div>
          {!editing && services.length >= 2 && (
            <Button size="sm" onClick={() => setEditing({ name: "", description: "", service_ids: [], price: "" })}>New package</Button>
          )}
        </div>
        {services.length < 2 && <p className="text-sm text-gray-500 mt-3">Add at least two active services to create a package.</p>}
        {list.map((b) => (
          <div key={b.id} className="mt-3 p-3 border rounded-lg flex justify-between gap-2 items-start">
            <div>
              <p className="font-medium">{b.name}{b.active === false ? " (hidden)" : ""}</p>
              <p className="text-xs text-gray-500">{(b.services || []).map((x) => x.name).join(" + ")} · {b.minutes} min</p>
              <p className="text-sm">₦{Number(b.price).toLocaleString()} <span className="text-xs text-green-700">saves ₦{Number(b.saving).toLocaleString()}</span></p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing({ ...b })}>Edit</Button>
              <Button size="sm" variant="outline" onClick={() => remove(b.id)}>Delete</Button>
            </div>
          </div>
        ))}
        {editing && (
          <div className="mt-3 p-3 border rounded-lg space-y-3 bg-gray-50">
            <Input placeholder="Package name, e.g. Bridal glam" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={80} />
            <Input placeholder="Short description (optional)" value={editing.description || ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} maxLength={300} />
            <div className="space-y-1">
              {services.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={editing.service_ids.includes(s.id)}
                    onChange={() => setEditing({ ...editing, service_ids: editing.service_ids.includes(s.id) ? editing.service_ids.filter((x) => x !== s.id) : [...editing.service_ids, s.id] })} />
                  <span className="flex-1">{s.sub_service_name}</span>
                  <span className="text-gray-500">₦{Number(s.price).toLocaleString()}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-600">Services add up to ₦{full.toLocaleString()} · {mins} min</p>
            <Input type="number" placeholder="Package price (₦)" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} />
            {full > 0 && price > 0 && price <= full && <p className="text-xs text-green-700">Customers save ₦{(full - price).toLocaleString()}</p>}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.active !== false} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} /> Visible to customers</label>
            <div className="flex gap-2">
              <Button onClick={save} disabled={busy}>{busy ? "Saving..." : "Save package"}</Button>
              <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
