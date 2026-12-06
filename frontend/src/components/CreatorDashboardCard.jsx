import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "@/services/api";

/** Creator-only block on the provider dashboard: what needs doing, earnings, media kit shortcut. */
export default function CreatorDashboardCard() {
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  useEffect(() => { api.get("/creator/summary").then((r) => setS(r.data)).catch(() => setS(null)); }, []);
  const tile = (label, value, onClick) => (
    <button type="button" onClick={onClick} className="rounded-lg border bg-white p-3 text-left hover:bg-gray-50">
      <p className="text-xs text-gray-500">{label}</p><p className="text-xl font-bold">{value}</p>
    </button>
  );
  return (
    <div className="rounded-xl border bg-white p-4 mb-6" data-testid="creator-dashboard-card">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold">Your content work</h2>
        <button type="button" onClick={() => navigate("/provider/media-kit")} className="text-sm text-purple-700 underline">Edit media kit</button>
      </div>
      {s ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {tile("New requests", s.requests, () => navigate("/provider/bookings"))}
          {tile("To deliver", s.awaiting_work, () => navigate("/provider/bookings"))}
          {tile("In client review", s.in_review, () => navigate("/provider/bookings"))}
          {tile("Earned", `₦${Number(s.earned || 0).toLocaleString()}`, () => navigate("/provider/bookings"))}
        </div>
      ) : <p className="text-sm text-gray-500">Loading…</p>}
    </div>
  );
}
