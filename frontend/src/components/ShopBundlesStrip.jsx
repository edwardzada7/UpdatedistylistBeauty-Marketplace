import React, { useEffect, useState } from "react";
import BundleItems from "@/components/BundleItems";
import { Package } from "lucide-react";
import { shopBundlesAPI } from "@/services/api";
import { useCart } from "@/contexts/CartContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

// Buyers: bundles (several products from one seller at one price). Pass sellerAuthId to show one seller's only.
export default function ShopBundlesStrip({ sellerAuthId }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const { addItem } = useCart();
  useEffect(() => {
    shopBundlesAPI.list(sellerAuthId).then((r) => setList(Array.isArray(r.data) ? r.data : [])).catch(() => setList([]));
  }, [sellerAuthId]);
  if (!list.length) return null;

  const add = (b) => {
    addItem({
      bundleId: b.id,
      productId: `b${b.id}`,
      name: b.name,
      price: b.price,
      image: b.products?.[0]?.image || null,
      stylistAuthId: b.seller_auth_id,
      bundleItems: (b.products || []).map((p) => p.name).join(" + "),
      bundleSaving: Number(b.saving) || 0,
    });
    toast.success("Bundle added to cart");
  };

  return (
    <section className="mb-6" data-testid="shop-bundles">
      <h2 className="font-semibold mb-2 flex items-center gap-2"><Package className="h-4 w-4 text-purple-600" /> Bundles</h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {list.map((b) => (
          <div key={b.id} className="min-w-[240px] max-w-[260px] bg-white border rounded-xl p-3 flex flex-col">
            <button type="button" className="text-left" onClick={() => setOpen(b)} aria-label={`View details of bundle ${b.name}`}>
              <div className="flex gap-1 mb-2">
                {(b.products || []).slice(0, 3).map((p) => (
                  <div key={p.id} className="h-14 w-14 rounded bg-gray-100 overflow-hidden">{p.image && <img src={p.image} alt="" className="h-full w-full object-cover" />}</div>
                ))}
              </div>
              <p className="font-semibold truncate">{b.name}</p>
              <p className="text-xs text-gray-500 line-clamp-2">{(b.products || []).map((p) => p.name).join(" + ")}</p>
              <p className="mt-1"><span className="font-bold text-pink-600">₦{Number(b.price).toLocaleString()}</span>{b.saving > 0 && <span className="text-xs text-gray-400 line-through ml-2">₦{Number(b.full_price).toLocaleString()}</span>}</p>
              {b.saving > 0 && <p className="text-xs text-green-700">You save ₦{Number(b.saving).toLocaleString()}</p>}
              <p className="text-xs text-pink-600 font-medium mt-1">Tap to see everything inside</p>
            </button>
            <Button size="sm" className="mt-2" onClick={() => add(b)}>Add bundle</Button>
          </div>
        ))}
      </div>
      <Dialog open={!!open} onOpenChange={(v) => { if (!v) setOpen(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {open && (
            <>
              <DialogHeader><DialogTitle>{open.name}</DialogTitle></DialogHeader>
              {open.description && <p className="text-sm text-gray-600">{open.description}</p>}
              {(open.products || []).some((p) => p.image) && (
                <div className="flex gap-2 overflow-x-auto">
                  {(open.products || []).flatMap((p) => (p.images && p.images.length ? p.images : p.image ? [p.image] : [])).map((u) => (
                    <img key={u} src={u} alt="" className="h-28 w-28 rounded-lg object-cover flex-shrink-0" />
                  ))}
                </div>
              )}
              <p className="text-sm text-gray-500">{(open.products || []).length} products in this bundle</p>
              <BundleItems products={open.products} price={open.price} fullPrice={open.full_price} saving={open.saving} />
              <Button className="w-full" onClick={() => { add(open); setOpen(null); }}>Add bundle · ₦{Number(open.price).toLocaleString()}</Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
