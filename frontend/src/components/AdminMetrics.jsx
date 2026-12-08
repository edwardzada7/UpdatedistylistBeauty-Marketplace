import { useCallback, useEffect, useState } from "react";
import { adminAPI } from "@/services/api";

const naira = (n) => `₦${Number(n || 0).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;

/** Up/down against the period before, as a small coloured line. Lower is better when `lowerIsBetter`. */
function Change({ now, before, unit = "", lowerIsBetter = false }) {
  if (now == null || before == null) return <span className="text-xs text-gray-400">no comparison yet</span>;
  const diff = Number((now - before).toFixed(1));
  if (diff === 0) return <span className="text-xs text-gray-500">same as before</span>;
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  const pct = before ? ` (${diff > 0 ? "+" : ""}${Math.round((100 * (now - before)) / before)}%)` : "";
  return (
    <span className={`text-xs font-medium ${good ? "text-green-600" : "text-red-600"}`}>
      {diff > 0 ? "▲" : "▼"} {Math.abs(diff)}{unit} vs before{pct}
    </span>
  );
}

function Tile({ title, value, sub, children, testid }) {
  return (
    <div className="rounded-xl border bg-white p-3" data-testid={testid}>
      <p className="text-xs text-gray-500">{title}</p>
      <p className="text-2xl font-bold text-gray-900 leading-tight">{value}</p>
      <p className="text-xs text-gray-500 mb-1">{sub}</p>
      {children}
    </div>
  );
}

/** Management metrics at the top of the admin dashboard. */
export default function AdminMetrics({ adminKey, onUnauthorized }) {
  const [days, setDays] = useState(7);
  const [m, setM] = useState(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    if (!adminKey) return;
    adminAPI.metrics(adminKey, days)
      .then((r) => { setM(r.data); setErr(""); })
      .catch((e) => {
        if (e?.response?.status === 401 && onUnauthorized) { onUnauthorized(); return; }
        setErr(typeof e?.response?.data?.detail === "string" ? e.response.data.detail : "Could not load metrics");
      });
  }, [adminKey, days, onUnauthorized]);
  useEffect(load, [load]);

  const label = days === 7 ? "Weekly" : `Last ${days} days`;
  const n = (v) => (v == null ? "—" : v.toLocaleString());

  return (
    <div className="mb-6" data-testid="admin-metrics">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold">iStylist management dashboard</h2>
        <div className="flex gap-1">
          {[7, 30].map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)} className={`text-xs px-3 py-1 rounded-full border ${days === d ? "bg-purple-600 text-white border-purple-600" : "bg-white text-gray-700"}`}>
              {d === 7 ? "7 days" : "30 days"}
            </button>
          ))}
        </div>
      </div>
      {err && <p className="text-sm text-red-600 mb-2">{err}</p>}
      {!m && !err && <p className="text-sm text-gray-500">Loading metrics...</p>}
      {m && (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          <Tile testid="metric-completed" title="Completed bookings" value={n(m.completed_bookings.current)} sub={label}>
            <Change now={m.completed_bookings.current} before={m.completed_bookings.previous} />
          </Tile>
          <Tile testid="metric-conversion" title="Booking conversion" value={m.search_to_booking.current == null ? "—" : `${m.search_to_booking.current}%`} sub="Search to completed booking">
            {m.search_to_booking.tracking
              ? <Change now={m.search_to_booking.current} before={m.search_to_booking.previous} unit=" pts" />
              : <span className="text-xs text-gray-400">Collecting search data (run phase74 SQL)</span>}
          </Tile>
          <Tile testid="metric-shop" title="Shop orders" value={n(m.shop_orders.current)} sub={label}>
            <Change now={m.shop_orders.current} before={m.shop_orders.previous} />
          </Tile>
          <Tile testid="metric-creators" title="Creator projects" value={n(m.creator_projects.current)} sub="Completed projects">
            <Change now={m.creator_projects.current} before={m.creator_projects.previous} />
          </Tile>
          <Tile testid="metric-tickets" title="Event tickets" value={n(m.event_tickets.current)} sub="Tickets sold">
            <Change now={m.event_tickets.current} before={m.event_tickets.previous} />
          </Tile>
          <Tile testid="metric-revenue" title="Platform revenue" value={m.platform_revenue ? naira(m.platform_revenue.current) : "Finance only"} sub="Net platform earnings">
            {m.platform_revenue && <Change now={m.platform_revenue.current} before={m.platform_revenue.previous} />}
          </Tile>
          <Tile testid="metric-requests" title="Booking requests" value={n(m.booking_requests.current)} sub={`${m.booking_completion_rate.current == null ? "—" : m.booking_completion_rate.current + "%"} completed`}>
            <Change now={m.booking_requests.current} before={m.booking_requests.previous} />
          </Tile>
          <Tile testid="metric-cancellations" title="Cancelled / declined" value={n(m.cancellations.current)} sub={label}>
            <Change now={m.cancellations.current} before={m.cancellations.previous} lowerIsBetter />
          </Tile>
          <Tile testid="metric-users" title="New users" value={n(m.new_users.current)} sub={`${n(m.new_providers.current)} new providers`}>
            <Change now={m.new_users.current} before={m.new_users.previous} />
          </Tile>
        </div>
      )}
    </div>
  );
}
