import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { adminAPI } from "@/services/api";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";
import { formatMoney } from "@/utils/money";
import { PhotoPicker } from "@/screens/AdminOfficialScreen";
import CategoryPicker from "@/components/CategoryPicker";

const errText = (e, fallback) => e?.response?.data?.detail || fallback;
const STATE_LABEL = {
  awaiting_supplier: "Send to supplier",
  sent_to_supplier: "With supplier",
  shipped: "Shipped",
  delivered: "Delivered",
  problem: "Problem",
  cancelled: "Cancelled",
};
const STATE_COLOR = {
  awaiting_supplier: "bg-amber-100 text-amber-800",
  sent_to_supplier: "bg-blue-100 text-blue-800",
  shipped: "bg-indigo-100 text-indigo-800",
  delivered: "bg-green-100 text-green-800",
  problem: "bg-red-100 text-red-800",
  cancelled: "bg-gray-200 text-gray-600",
};

/* ---------------------------------------------------------------- Orders */
function OrderCard({ adminKey, order, reload }) {
  const [promised, setPromised] = useState(order.promised_date || "");
  const [carrier, setCarrier] = useState(order.tracking_carrier || "");
  const [tracking, setTracking] = useState(order.tracking_number || "");
  const [note, setNote] = useState(order.admin_note || "");
  const [busy, setBusy] = useState(false);

  const run = async (action, extra = {}) => {
    setBusy(true);
    try {
      await adminAPI.dropship.orderAction(adminKey, order.order_id, { action, note: note || null, ...extra });
      toast.success("Saved");
      await reload();
    } catch (e) {
      toast.error(errText(e, "Could not save"));
    } finally {
      setBusy(false);
    }
  };

  const status = order.status;
  const open = !["delivered", "cancelled"].includes(status);
  return (
    <div className="bg-white rounded-xl border p-4 space-y-3" data-testid={`dropship-order-${order.order_id}`}>
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="font-semibold">Order #{order.order_id}</div>
        <div className="flex items-center gap-2">
          {order.late && <Badge className="bg-red-600 text-white">Late</Badge>}
          <Badge className={STATE_COLOR[status] || ""}>{STATE_LABEL[status] || status}</Badge>
        </div>
      </div>
      <div className="text-sm text-gray-700">
        <b>Deliver to:</b> {order.buyer?.name || "Buyer"} · {order.buyer?.phone || "no phone"}
        <br />
        {order.shipping_address || "No address"}
        {order.note ? <><br /><i>Buyer note: {order.note}</i></> : null}
      </div>
      <div className="space-y-1">
        {order.items.map((i) => (
          <div key={i.id} className="flex items-center gap-3 text-sm border rounded-lg p-2">
            {i.image ? <img src={i.image} alt="" className="h-10 w-10 rounded object-cover" /> : null}
            <div className="flex-1">
              <div className="font-medium">{i.name} × {i.quantity}</div>
              <div className="text-xs text-gray-500">Supplier: {i.supplier?.name || "none"}{i.supplier?.contact_phone ? ` · ${i.supplier.contact_phone}` : ""}</div>
            </div>
            <div className="text-right text-xs">
              <div>Cost {formatMoney(i.cost_total)}</div>
              <div className="text-gray-500">Sold {formatMoney(i.sale_total)}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="text-xs text-gray-600">Profit on this order (before fees): <b>{formatMoney(order.sale_total - order.cost_total)}</b></div>

      {open && (
        <div className="grid sm:grid-cols-2 gap-3 border-t pt-3">
          {status === "awaiting_supplier" && (
            <div className="space-y-2 sm:col-span-2">
              <Label>Promised delivery date (shown to the buyer)</Label>
              <div className="flex gap-2 flex-wrap">
                <Input type="date" value={promised} onChange={(e) => setPromised(e.target.value)} className="max-w-[200px]" />
                <Button disabled={busy} onClick={() => run("sent", { promised_date: promised })}>I sent it to the supplier</Button>
              </div>
            </div>
          )}
          {(status === "sent_to_supplier" || status === "problem" || status === "shipped") && (
            <div className="space-y-2 sm:col-span-2">
              <Label>Courier and tracking</Label>
              <div className="flex gap-2 flex-wrap">
                <Input placeholder="Courier (e.g. GIG, DHL)" value={carrier} onChange={(e) => setCarrier(e.target.value)} className="max-w-[200px]" />
                <Input placeholder="Tracking number" value={tracking} onChange={(e) => setTracking(e.target.value)} className="max-w-[220px]" />
                <Button disabled={busy} onClick={() => run("shipped", { carrier, tracking, promised_date: promised || undefined })}>Mark shipped</Button>
              </div>
            </div>
          )}
          {(status === "shipped" || status === "sent_to_supplier") && (
            <div className="sm:col-span-2">
              <Button variant="outline" disabled={busy} onClick={() => run("delivered")}>Mark delivered</Button>
              <span className="text-xs text-gray-500 ml-2">The buyer can also confirm they received it.</span>
            </div>
          )}
          <div className="sm:col-span-2 space-y-2">
            <Label>Your private note</Label>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Supplier reference, delays, anything to remember" />
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={busy} onClick={() => run("note")}>Save note</Button>
              {status !== "problem" && <Button variant="outline" size="sm" disabled={busy} onClick={() => run("problem")}>Flag a problem</Button>}
            </div>
          </div>
        </div>
      )}
      {order.buyer_confirmed_at && <p className="text-xs text-green-700">The buyer confirmed receipt.</p>}
    </div>
  );
}

function OrdersTab({ adminKey }) {
  const [state, setState] = useState("");
  const [rows, setRows] = useState(null);
  const load = useCallback(async () => {
    try {
      const res = await adminAPI.dropship.orders(adminKey, state);
      setRows(res.data || []);
    } catch (e) {
      setRows([]);
      toast.error(errText(e, "Could not load orders"));
    }
  }, [adminKey, state]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {["", "awaiting_supplier", "sent_to_supplier", "shipped", "delivered", "problem", "cancelled"].map((k) => (
          <button key={k || "all"} onClick={() => setState(k)} className={`rounded-full px-3 py-1 text-sm border ${state === k ? "bg-pink-600 text-white border-pink-600" : "bg-white"}`}>
            {k ? STATE_LABEL[k] : "All"}
          </button>
        ))}
      </div>
      {rows === null ? <Loader2 className="h-5 w-5 animate-spin" /> : rows.length === 0 ? <p className="text-sm text-gray-500">No dropship orders here yet. Paid orders for dropship products appear automatically.</p> : rows.map((o) => <OrderCard key={`${o.order_id}-${o.status}-${o.updated_at}`} adminKey={adminKey} order={o} reload={load} />)}
    </div>
  );
}

/* -------------------------------------------------------------- Suppliers */
const EMPTY_SUPPLIER = { name: "", origin: "local", country: "", contact_name: "", contact_phone: "", contact_email: "", notes: "", is_active: true };

function SuppliersTab({ adminKey, onChanged }) {
  const [list, setList] = useState([]);
  const [form, setForm] = useState(EMPTY_SUPPLIER);
  const [editing, setEditing] = useState(null);
  const load = useCallback(async () => {
    try { setList((await adminAPI.dropship.suppliers(adminKey)).data || []); } catch (e) { toast.error(errText(e, "Could not load suppliers")); }
  }, [adminKey]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    if (!form.name.trim()) return toast.error("Enter the supplier name");
    try {
      await adminAPI.dropship.saveSupplier(adminKey, editing, { ...form, name: form.name.trim() });
      toast.success("Supplier saved");
      setForm(EMPTY_SUPPLIER); setEditing(null); await load(); onChanged?.();
    } catch (e) { toast.error(errText(e, "Could not save the supplier")); }
  };
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <div className="bg-white rounded-xl border p-4 space-y-3">
        <div className="font-semibold">{editing ? "Edit supplier" : "Add a supplier"}</div>
        <p className="text-xs text-gray-500">Suppliers are private. Buyers never see their name or details.</p>
        <Input placeholder="Supplier name" value={form.name} onChange={set("name")} />
        <select className="border rounded-md h-10 px-2 w-full" value={form.origin} onChange={set("origin")}>
          <option value="local">Local (Nigeria)</option>
          <option value="international">International</option>
        </select>
        <Input placeholder="Country" value={form.country || ""} onChange={set("country")} />
        <Input placeholder="Contact person" value={form.contact_name || ""} onChange={set("contact_name")} />
        <Input placeholder="Phone / WhatsApp" value={form.contact_phone || ""} onChange={set("contact_phone")} />
        <Input placeholder="Email" value={form.contact_email || ""} onChange={set("contact_email")} />
        <Textarea rows={2} placeholder="Notes (payment terms, delivery times)" value={form.notes || ""} onChange={set("notes")} />
        <div className="flex gap-2">
          <Button onClick={save}>{editing ? "Save changes" : "Add supplier"}</Button>
          {editing && <Button variant="outline" onClick={() => { setEditing(null); setForm(EMPTY_SUPPLIER); }}>Cancel</Button>}
        </div>
      </div>
      <div className="space-y-2">
        {list.length === 0 && <p className="text-sm text-gray-500">No suppliers yet.</p>}
        {list.map((s) => (
          <div key={s.id} className="bg-white rounded-xl border p-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-medium">{s.name} <Badge variant="outline">{s.origin}</Badge></div>
              <div className="text-xs text-gray-500">{[s.contact_name, s.contact_phone].filter(Boolean).join(" · ") || "No contact saved"}</div>
            </div>
            <Button size="sm" variant="outline" onClick={() => { setEditing(s.id); setForm({ ...EMPTY_SUPPLIER, ...s }); }}>Edit</Button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Products */
const EMPTY_PRODUCT = { name: "", description: "", price: "", cost_price: "", supplier_id: "", lead_days_min: "2", lead_days_max: "5", origin: "local", main_category: "", subcategory: "", provider_price: "" };

function ProductsTab({ adminKey }) {
  const [list, setList] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [form, setForm] = useState(EMPTY_PRODUCT);
  const [urls, setUrls] = useState([]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([adminAPI.dropship.products(adminKey), adminAPI.dropship.suppliers(adminKey)]);
      setList(p.data || []); setSuppliers(s.data || []);
    } catch (e) { toast.error(errText(e, "Could not load products")); }
  }, [adminKey]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    const price = Number(form.price); const cost = Number(form.cost_price);
    if (!form.name.trim()) return toast.error("Enter the product name");
    if (!(price > 0)) return toast.error("Enter the selling price");
    if (!(cost >= 0) || form.cost_price === "") return toast.error("Enter your cost price");
    if (!form.supplier_id) return toast.error("Choose a supplier");
    if (!form.main_category) return toast.error("Choose a category so it shows in the shop");
    if (!urls.length) return toast.error("Add at least one photo");
    const payload = {
      name: form.name.trim(), description: form.description, price, cost_price: cost, supplier_id: Number(form.supplier_id),
      lead_days_min: Number(form.lead_days_min), lead_days_max: Number(form.lead_days_max), origin: form.origin, main_category: form.main_category, category: form.main_category, subcategory: form.subcategory || undefined, image_urls: urls,
      provider_price: form.provider_price === "" ? 0 : Number(form.provider_price),
    };
    setBusy(true);
    try {
      if (editing) await adminAPI.dropship.updateProduct(adminKey, editing, payload);
      else await adminAPI.dropship.createProduct(adminKey, payload);
      toast.success(editing ? "Product updated" : "Product added to the iStylist store");
      setForm(EMPTY_PRODUCT); setUrls([]); setEditing(null); await load();
    } catch (e) { toast.error(errText(e, "Could not save the product")); } finally { setBusy(false); }
  };

  const toggle = async (p) => {
    try { await adminAPI.dropship.updateProduct(adminKey, p.product_id, { active: !p.approved }); await load(); } catch (e) { toast.error(errText(e, "Could not change it")); }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="bg-white rounded-xl border p-4 space-y-3">
        <div className="font-semibold">{editing ? "Edit dropship product" : "Add a dropship product"}</div>
        <PhotoPicker adminKey={adminKey} urls={urls} setUrls={setUrls} />
        <Input placeholder="Product name" value={form.name} onChange={set("name")} />
        <Textarea rows={3} placeholder="Description" value={form.description} onChange={set("description")} />
        <div className="grid grid-cols-2 gap-2">
          <div><Label>Selling price (₦)</Label><Input type="number" value={form.price} onChange={set("price")} /></div>
          <div><Label>Your cost (₦, private)</Label><Input type="number" value={form.cost_price} onChange={set("cost_price")} /></div>
        </div>
        <div>
          <Label>Provider price (₦, optional)</Label>
          <Input type="number" value={form.provider_price} onChange={set("provider_price")} placeholder="Leave blank if providers cannot buy it" />
          <p className="text-xs text-gray-500 mt-1">If set, providers see "Buy for My Shop" at this price. Their stock is handed over manually.</p>
        </div>
        <CategoryPicker main={form.main_category} sub={form.subcategory} onChange={(m, sc) => setForm((f) => ({ ...f, main_category: m, subcategory: sc }))} />
        <Label>Supplier (private)</Label>
        <select className="border rounded-md h-10 px-2 w-full" value={form.supplier_id} onChange={set("supplier_id")}>
          <option value="">Choose a supplier</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.origin})</option>)}
        </select>
        <div className="grid grid-cols-3 gap-2">
          <div><Label>Min days</Label><Input type="number" value={form.lead_days_min} onChange={set("lead_days_min")} /></div>
          <div><Label>Max days</Label><Input type="number" value={form.lead_days_max} onChange={set("lead_days_max")} /></div>
          <div><Label>Type</Label>
            <select className="border rounded-md h-10 px-2 w-full" value={form.origin} onChange={set("origin")}>
              <option value="local">Local</option>
              <option value="international">International</option>
            </select>
          </div>
        </div>
        <p className="text-xs text-gray-500">Pad the delivery days: it is better to arrive early than late.</p>
        <div className="flex gap-2">
          <Button disabled={busy} onClick={save} className="bg-pink-600 hover:bg-pink-700">{busy ? "Saving..." : editing ? "Save changes" : "Add to store"}</Button>
          {editing && <Button variant="outline" onClick={() => { setEditing(null); setForm(EMPTY_PRODUCT); setUrls([]); }}>Cancel</Button>}
        </div>
      </div>
      <div className="space-y-2">
        {list.length === 0 && <p className="text-sm text-gray-500">No dropship products yet.</p>}
        {list.map((p) => (
          <div key={p.product_id} className="bg-white rounded-xl border p-3 flex gap-3 items-center">
            {p.image_urls?.[0] ? <img src={p.image_urls[0]} alt="" className="h-14 w-14 rounded-lg object-cover" /> : null}
            <div className="flex-1 text-sm">
              <div className="font-medium">{p.name} {!p.approved && <Badge variant="outline">Hidden</Badge>}</div>
              <div className="text-xs text-gray-500">Sell {formatMoney(p.price)} · Cost {formatMoney(p.cost_price)} · Margin {formatMoney(p.margin)}</div>
              <div className="text-xs text-gray-500">{p.supplier?.name || "No supplier"} · {p.lead_days_min}-{p.lead_days_max} days · {p.origin}</div>
              <div className={`text-xs ${p.main_category || p.category ? "text-gray-500" : "text-red-600 font-medium"}`}>{p.main_category || p.category || "No category: edit to show it in the shop"}</div>
            </div>
            <div className="flex flex-col gap-1">
              <Button size="sm" variant="outline" onClick={() => {
                setEditing(p.product_id); setUrls(p.image_urls || []);
                setForm({ name: p.name || "", description: p.description || "", price: String(p.price), cost_price: String(p.cost_price), supplier_id: p.supplier_id ? String(p.supplier_id) : "", lead_days_min: String(p.lead_days_min), lead_days_max: String(p.lead_days_max), origin: p.origin, main_category: p.main_category || p.category || "", subcategory: p.subcategory || "", provider_price: p.provider_price ? String(p.provider_price) : "" });
              }}>Edit</Button>
              <Button size="sm" variant="outline" onClick={() => toggle(p)}>{p.approved ? "Hide" : "Show"}</Button>
              <Button size="sm" variant="outline" onClick={() => window.open(`/shop/${p.product_id}${p.listing_id ? `?listing=${p.listing_id}` : ""}`, "_blank", "noopener")} data-testid="dropship-view-product">View product</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Balances */
function BalancesTab({ adminKey }) {
  const [rows, setRows] = useState(null);
  const [ref, setRef] = useState({});
  const load = useCallback(async () => {
    try { setRows((await adminAPI.dropship.balances(adminKey)).data || []); } catch (e) { setRows([]); toast.error(errText(e, "Could not load balances")); }
  }, [adminKey]);
  useEffect(() => { load(); }, [load]);
  const pay = async (r) => {
    const key = r.supplier.id ?? "none";
    const reference = (ref[key] || "").trim();
    if (reference.length < 3) return toast.error("Enter the transfer reference first");
    try {
      await adminAPI.dropship.pay(adminKey, { item_ids: r.payable_item_ids, reference });
      toast.success("Marked as paid");
      setRef((x) => ({ ...x, [key]: "" }));
      await load();
    } catch (e) { toast.error(errText(e, "Could not mark as paid")); }
  };
  if (rows === null) return <Loader2 className="h-5 w-5 animate-spin" />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">Held = delivery not confirmed yet. Ready to pay = delivered and confirmed (or the wait after delivery has passed). Pay the supplier by transfer, then record the reference here.</p>
      {rows.length === 0 && <p className="text-sm text-gray-500">Nothing yet.</p>}
      {rows.map((r) => {
        const key = r.supplier.id ?? "none";
        return (
          <div key={key} className="bg-white rounded-xl border p-4 space-y-2">
            <div className="font-semibold">{r.supplier.name}</div>
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-lg bg-amber-50 p-2"><div className="text-xs text-gray-500">Held</div><b>{formatMoney(r.held)}</b></div>
              <div className="rounded-lg bg-green-50 p-2"><div className="text-xs text-gray-500">Ready to pay</div><b>{formatMoney(r.payable)}</b></div>
              <div className="rounded-lg bg-gray-50 p-2"><div className="text-xs text-gray-500">Paid</div><b>{formatMoney(r.paid)}</b></div>
            </div>
            {r.payable_item_ids.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                <Input placeholder="Transfer reference" value={ref[key] || ""} onChange={(e) => setRef((x) => ({ ...x, [key]: e.target.value }))} className="max-w-[240px]" />
                <Button onClick={() => pay(r)}>Mark {formatMoney(r.payable)} paid</Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function AdminDropshipScreen() {
  const navigate = useNavigate();
  const [adminKey, setAdminKey] = useState("");
  const [tab, setTab] = useState("orders");

  useEffect(() => {
    const key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!key) { navigate("/admin", { replace: true }); return; }
    setAdminKey(key);
  }, [navigate]);

  if (!adminKey) return null;
  const tabs = [["orders", "Orders"], ["products", "Products"], ["suppliers", "Suppliers"], ["balances", "Supplier balances"]];
  return (
    <div className="max-w-5xl mx-auto p-4 space-y-4" data-testid="admin-dropship">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate("/admin/dashboard")} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button>
        <h1 className="text-xl font-bold">Dropship</h1>
      </div>
      <div className="flex flex-wrap gap-2">
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === k ? "bg-pink-600 text-white border-pink-600" : "bg-white"}`}>{label}</button>
        ))}
      </div>
      {tab === "orders" && <OrdersTab adminKey={adminKey} />}
      {tab === "products" && <ProductsTab adminKey={adminKey} />}
      {tab === "suppliers" && <SuppliersTab adminKey={adminKey} />}
      {tab === "balances" && <BalancesTab adminKey={adminKey} />}
    </div>
  );
}
