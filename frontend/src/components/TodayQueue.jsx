import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarClock, ChevronRight } from "lucide-react";
import { bookingsAPI } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";

const LIVE = ["pending_payment", "pending", "confirmed"];
const STATUS = { pending_payment: "Awaiting payment", pending: "Awaiting provider", confirmed: "Confirmed" };

function localToday() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const startMs = (b) => (b.booking_date && b.booking_time ? new Date(`${b.booking_date}T${String(b.booking_time).slice(0, 5)}:00`).getTime() : NaN);
function prettyTime(t) {
  if (!t) return "Today";
  const [h, m] = String(t).slice(0, 5).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}
function countdown(ms, now) {
  if (!Number.isFinite(ms)) return "";
  const mins = Math.round((ms - now) / 60000);
  if (mins <= -60) return "Started";
  if (mins <= 0) return "Now";
  if (mins < 60) return `in ${mins} min`;
  return `in ${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ""}`;
}

/** Today's appointments in time order, with a reminder that cuts no-shows. Renders nothing when there are none. */
export default function TodayQueue() {
  const navigate = useNavigate();
  const { userData, isProvider } = useAuth();
  const authId = userData?.auth_id;
  const [bookings, setBookings] = useState([]);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!authId || isProvider) return undefined;
    let alive = true;
    bookingsAPI.list({ role: "customer", authId }).then((r) => { if (alive) setBookings(r.data || []); }).catch(() => {});
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => { alive = false; clearInterval(t); };
  }, [authId, isProvider]);

  const today = localToday();
  const items = useMemo(
    () => bookings.filter((b) => b.booking_date === today && LIVE.includes(b.status)).sort((a, b) => (startMs(a) || 0) - (startMs(b) || 0)),
    [bookings, today]
  );
  if (!items.length) return null;

  return (
    <div className="max-w-5xl mx-auto mb-6 rounded-2xl border border-purple-200 bg-white p-4 shadow-sm" data-testid="today-queue">
      <h3 className="flex items-center gap-2 font-bold text-gray-900"><CalendarClock className="h-5 w-5 text-purple-600" />Today's bookings ({items.length})</h3>
      <div className="mt-2 divide-y">
        {items.map((b) => (
          <button key={b.id} type="button" onClick={() => navigate(`/bookings/${b.id}`)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-gray-50">
            <span className="min-w-[78px] rounded-lg bg-purple-50 px-2 py-1.5 text-center text-sm font-bold text-purple-700">{prettyTime(b.booking_time)}</span>
            <span className="flex-1 min-w-0">
              <span className="block truncate font-semibold text-gray-900">{b.provider_display_name || "Provider"}</span>
              <span className="block truncate text-xs text-gray-500">{[(b.services || []).map((s) => s.service_name).join(", "), STATUS[b.status]].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="text-xs font-semibold text-purple-700">{countdown(startMs(b), now)}</span>
          </button>
        ))}
      </div>
      <button type="button" onClick={() => navigate("/user/bookings")} className="mt-2 flex w-full items-center justify-between border-t pt-2 text-left text-xs text-gray-600">
        <span>Can't make it? You can reschedule an appointment in <span className="font-semibold text-purple-700">My Bookings</span>.</span>
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
