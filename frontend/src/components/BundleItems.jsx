import { ImageOff } from "lucide-react";

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

const modes = (s) => [s.in_store && "In store", s.home_service && "Home service", s.travel_service && "Travel"].filter(Boolean).join(" · ");

// Everything inside a package (services) or bundle (products): photo, name, details, normal price, then
// the totals and how much the buyer saves. Pass `services` for a package or `products` for a shop bundle.
export default function BundleItems({ services, products, price, fullPrice, saving }) {
  const rows = products
    ? products.map((p) => ({ key: `p${p.id}`, image: p.image, name: p.name, info: p.description, price: p.price, photo: true }))
    : (services || []).map((s) => ({
        key: `s${s.id}`,
        name: s.name,
        info: [s.description, [s.duration_minutes ? `${s.duration_minutes} min` : null, modes(s)].filter(Boolean).join(" · ")].filter(Boolean).join(" — "),
        price: s.price,
        photo: false,
      }));
  if (!rows.length) return null;
  return (
    <div className="mt-2 border rounded-lg divide-y bg-white" data-testid="bundle-items">
      {rows.map((r) => (
        <div key={r.key} className="flex gap-2 p-2">
          {r.photo && (
            <div className="h-12 w-12 rounded bg-gray-100 overflow-hidden flex items-center justify-center flex-shrink-0">
              {r.image ? <img src={r.image} alt={r.name} loading="lazy" className="h-full w-full object-cover" /> : <ImageOff className="h-4 w-4 text-gray-300" />}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium break-words">{r.name}</p>
            {r.info && <p className="text-xs text-gray-500 line-clamp-2">{r.info}</p>}
          </div>
          <p className="text-sm text-gray-600 whitespace-nowrap">{naira(r.price)}</p>
        </div>
      ))}
      <div className="p-2 text-sm space-y-0.5 bg-gray-50 rounded-b-lg">
        {Number(fullPrice) > 0 && <div className="flex justify-between text-gray-500"><span>Items separately</span><span className={saving > 0 ? "line-through" : ""}>{naira(fullPrice)}</span></div>}
        <div className="flex justify-between font-semibold"><span>Price</span><span>{naira(price)}</span></div>
        {saving > 0 && <div className="flex justify-between font-semibold text-green-700"><span>You save</span><span>{naira(saving)}</span></div>}
      </div>
    </div>
  );
}
