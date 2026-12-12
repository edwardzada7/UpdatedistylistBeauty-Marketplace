import React, { useEffect, useState } from "react";
import BundleItems from "@/components/BundleItems";
import { Package } from "lucide-react";
import { shopBundlesAPI } from "@/services/api";
import { useCart } from "@/contexts/CartContext";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

// Buyers: bundles (several products from one seller at one price). Pass sellerAuthId to show one seller's only.
export default function ShopBundlesStrip({ sellerAuthId }) {
  const [list, setList] = useState([]);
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
          <div key={b.id} className="min-w-[280px] max-w-[300px] bg-white border rounded-xl p-3 flex flex-col">
            <p className="font-semibold">{b.name}</p>
            {b.description && <p className="text-xs text-gray-500 line-clamp-2">{b.description}</p>}
            <BundleItems products={b.products} price={b.price} fullPrice={b.full_price} saving={b.saving} />
            <Button size="sm" className="mt-2" onClick={() => add(b)}>Add bundle</Button>
          </div>
        ))}
      </div>
    </section>
  );
}
