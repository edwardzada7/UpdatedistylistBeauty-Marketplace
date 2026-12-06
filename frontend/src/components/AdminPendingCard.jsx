import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { adminPendingAPI } from "@/services/api";

/** Dashboard card: everything waiting on the admin, each row opens its queue. */
export default function AdminPendingCard({ adminKey }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!adminKey) return;
    adminPendingAPI.summary(adminKey).then((r) => setData(r.data)).catch(() => setData({ items: [], total: 0, failed: true }));
  }, [adminKey]);

  return (
    <div className="mb-6 rounded-xl border bg-white p-4" data-testid="admin-pending-card">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold">Needs your attention</h2>
        {data && !data.failed && <span className={`text-xs px-2 py-0.5 rounded-full ${data.total ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>{data.total ? `${data.total} waiting` : "All clear"}</span>}
      </div>
      {!data && <p className="text-sm text-gray-500">Loading…</p>}
      {data?.failed && <p className="text-sm text-red-600">Could not load the pending list.</p>}
      {data && !data.failed && (
        <ul className="divide-y">
          {data.items.map((i) => (
            <li key={i.key}>
              <button type="button" onClick={() => navigate(i.path)} className="w-full flex items-center justify-between py-2.5 text-left hover:bg-gray-50 rounded px-1">
                <span className="text-sm">{i.label}</span>
                <span className={`min-w-[2rem] text-center text-sm font-semibold rounded-full px-2 py-0.5 ${i.count ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-500"}`}>{i.count}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
