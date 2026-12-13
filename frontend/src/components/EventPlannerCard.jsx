import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PartyPopper } from "lucide-react";
import { Button } from "@/components/ui/button";
import api from "@/services/api";

/** Event planner block on the provider dashboard: requests waiting, quotes out, confirmed events. */
export default function EventPlannerCard() {
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  useEffect(() => { api.get("/event-quotes/provider/summary").then((r) => setS(r.data)).catch(() => setS({})); }, []);
  const tile = (label, value, hot) => (
    <button key={label} type="button" onClick={() => navigate("/event-requests")} className={`rounded-lg border p-3 text-left hover:bg-gray-50 ${hot ? "bg-amber-50 border-amber-200" : "bg-white"}`}>
      <p className="text-xs text-gray-500">{label}</p><p className="text-xl font-bold">{value ?? 0}</p>
    </button>
  );
  return (
    <div className="rounded-xl border bg-white p-4 mb-4" data-testid="event-planner-card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold flex items-center gap-2"><PartyPopper className="h-4 w-4 text-amber-600" /> Event requests</h3>
        <Button size="sm" onClick={() => navigate("/event-requests")}>Open inbox</Button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {tile("New requests", s?.requested, (s?.requested || 0) > 0)}
        {tile("Quotes sent", s?.quoted)}
        {tile("Confirmed events", s?.accepted)}
        {tile("Upcoming", s?.upcoming)}
      </div>
      {s?.accepted_value > 0 && <p className="text-sm text-gray-600 mt-3">Value of confirmed events: <b>₦{Number(s.accepted_value).toLocaleString()}</b></p>}
    </div>
  );
}
