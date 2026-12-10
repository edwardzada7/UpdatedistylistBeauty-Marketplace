import React, { useEffect, useState } from "react";
import { Package } from "lucide-react";
import { shopBundlesAPI } from "@/services/api";
import { useCart } from "@/contexts/CartContext";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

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
    });
    toast.success("Bundle added to cart");
  };

  return (
    <section className="mb-6" data-testid="shop-bundles">
      <h2 className="font-semibold mb-2 flex items-center gap-2"><Package className="h-4 w-4 text-purple-600" /> Bundles</h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {list.map((b) => (
          <div key={b.id} className="min-w-[240px] max-w-[260px] bg-white border rounded-xl p-3 flex flex-col">
            <div className="flex gap-1 mb-2">
              {(b.products || []).slice(0, 3).map((p) => (
                <div key={p.id} className="h-14 w-14 rounded bg-gray-100 overflow-hidden">{p.image && <img src={p.image} alt="" className="h-full w-full object-cover" />}</div>
              ))}
            </div>
            <p className="font-semibold truncate">{b.name}</p>
            <p className="text-xs text-gray-500 line-clamp-2">{(b.products || []).map((p) => p.name).join(" + ")}</p>
            <p className="mt-1"><span className="font-bold text-pink-600">{naira(b.price)}</span>{b.saving > 0 && <span className="text-xs text-gray-400 line-through ml-2">{naira(b.full_price)}</span>}</p>
            {b.saving > 0 && <p className="text-xs text-green-700">You save {naira(b.saving)}</p>}
            <Button size="sm" className="mt-2" onClick={() => add(b)}>Add bundle</Button>
          </div>
        ))}
      </div>
    </section>
  );
}
