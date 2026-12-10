import React, { useCallback, useEffect, useState } from "react";
import { shopBundlesAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

// Seller: bundle several of your own live products at one lower price.
export default function ShopBundlesManager({ products }) {
  const own = (products || []).filter((p) => p.kind !== "listing" && p.approved);
  const [list, setList] = useState([]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    shopBundlesAPI.mine().then((r) => setList(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const chosen = editing ? own.filter((p) => editing.product_ids.includes(p.id)) : [];
  const full = chosen.reduce((n, p) => n + Number(p.price || 0), 0);
  const price = Number(editing?.price || 0);

  const save = async () => {
    if (!editing.name.trim()) return toast.error("Give the bundle a name");
    if (chosen.length < 2) return toast.error("Pick at least two products");
    if (!(price > 0)) return toast.error("Enter the bundle price");
    if (price > full) return toast.error(`The price cannot be more than the products added up (${naira(full)})`);
    setBusy(true);
    try {
      const body = { name: editing.name.trim(), description: editing.description || null, product_ids: editing.product_ids, price, active: editing.active !== false };
      if (editing.id) await shopBundlesAPI.update(editing.id, body); else await shopBundlesAPI.create(body);
      toast.success("Bundle saved");
      setEditing(null);
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not save the bundle");
    } finally { setBusy(false); }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this bundle?")) return;
    try { await shopBundlesAPI.remove(id); load(); } catch { toast.error("Could not delete"); }
  };

  return (
    <div className="bg-white rounded-xl border p-4 mb-4" data-testid="shop-bundles-manager">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Bundles</h2>
          <p className="text-xs text-gray-500">Sell several of your products together at one lower price.</p>
        </div>
        {!editing && own.length >= 2 && <Button size="sm" onClick={() => setEditing({ name: "", description: "", product_ids: [], price: "" })}>New bundle</Button>}
      </div>
      {own.length < 2 && <p className="text-sm text-gray-500 mt-3">You need at least two live products of your own to make a bundle.</p>}
      {list.map((b) => (
        <div key={b.id} className="mt-3 p-3 border rounded-lg flex justify-between gap-2 items-start">
          <div className="min-w-0">
            <p className="font-medium truncate">{b.name}{!b.active ? " (hidden)" : !b.available ? " (not shown: a product is unavailable or the price is too high)" : ""}</p>
            <p className="text-xs text-gray-500">{(b.products || []).map((p) => p.name).join(" + ")}</p>
            <p className="text-sm">{naira(b.price)} <span className="text-xs text-green-700">saves {naira(b.saving)}</span></p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button size="sm" variant="outline" onClick={() => setEditing({ ...b })}>Edit</Button>
            <Button size="sm" variant="outline" onClick={() => remove(b.id)}>Delete</Button>
          </div>
        </div>
      ))}
      {editing && (
        <div className="mt-3 p-3 border rounded-lg space-y-3 bg-gray-50">
          <Input placeholder="Bundle name, e.g. Hair care set" value={editing.name} maxLength={80} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          <Input placeholder="Short description (optional)" value={editing.description || ""} maxLength={300} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
          <div className="space-y-1">
            {own.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editing.product_ids.includes(p.id)}
                  onChange={() => setEditing({ ...editing, product_ids: editing.product_ids.includes(p.id) ? editing.product_ids.filter((x) => x !== p.id) : [...editing.product_ids, p.id] })} />
                <span className="flex-1 truncate">{p.name}</span>
                <span className="text-gray-500">{naira(p.price)}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-gray-600">Products add up to {naira(full)}</p>
          <Input type="number" placeholder="Bundle price (₦)" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} />
          {full > 0 && price > 0 && price <= full && <p className="text-xs text-green-700">Buyers save {naira(full - price)}</p>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.active !== false} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} /> Visible to buyers</label>
          <div className="flex gap-2">
            <Button onClick={save} disabled={busy}>{busy ? "Saving..." : "Save bundle"}</Button>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
