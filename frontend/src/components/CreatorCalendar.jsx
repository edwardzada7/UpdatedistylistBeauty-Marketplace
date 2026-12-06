import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import api from "@/services/api";

const pad = (n) => String(n).padStart(2, "0");

/** Month calendar for a creator: event-coverage days are booked, project due dates are marked, other days are free. */
export default function CreatorCalendar() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [data, setData] = useState(null);
  const [pick, setPick] = useState(null);

  useEffect(() => {
    setData(null);
    api.get(`/creator/calendar?month=${ym.y}-${pad(ym.m)}`).then((r) => setData(r.data)).catch(() => setData({ days: [], failed: true }));
  }, [ym]);

  const move = (d) => setYm(({ y, m }) => { const t = new Date(y, m - 1 + d, 1); return { y: t.getFullYear(), m: t.getMonth() + 1 }; });
  const first = new Date(ym.y, ym.m - 1, 1);
  const lead = (first.getDay() + 6) % 7; // week starts Monday
  const total = new Date(ym.y, ym.m, 0).getDate();
  const byDate = Object.fromEntries((data?.days || []).map((d) => [d.date, d]));
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const cells = [...Array(lead).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  const sel = pick ? byDate[pick] : null;

  return (
    <div className="rounded-xl border bg-white p-4 mb-6" data-testid="creator-calendar">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold">My calendar</h2>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => move(-1)} aria-label="Previous month" className="p-1 rounded hover:bg-gray-100"><ChevronLeft className="h-4 w-4" /></button>
          <span className="text-sm font-medium w-32 text-center">{first.toLocaleString("en", { month: "long", year: "numeric" })}</span>
          <button type="button" onClick={() => move(1)} aria-label="Next month" className="p-1 rounded hover:bg-gray-100"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-gray-500 mb-1">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const key = `${ym.y}-${pad(ym.m)}-${pad(d)}`;
          const info = byDate[key];
          const booked = info?.events?.length > 0;
          const due = info?.due > 0;
          const cls = booked ? "bg-red-100 text-red-800 border-red-300" : due ? "bg-amber-100 text-amber-800 border-amber-300" : "bg-green-50 text-green-800 border-green-200";
          return (
            <button key={key} type="button" onClick={() => setPick(key)} className={`aspect-square rounded-md border text-xs flex items-center justify-center ${cls} ${key === todayKey ? "ring-2 ring-purple-500" : ""} ${pick === key ? "font-bold" : ""}`}>{d}</button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-gray-600 mt-3">
        <span><i className="inline-block w-3 h-3 rounded bg-green-100 border border-green-300 mr-1" />Free</span>
        <span><i className="inline-block w-3 h-3 rounded bg-red-100 border border-red-300 mr-1" />Event booked</span>
        <span><i className="inline-block w-3 h-3 rounded bg-amber-100 border border-amber-300 mr-1" />Project due</span>
      </div>
      {data?.failed && <p className="text-xs text-gray-500 mt-2">The calendar could not load right now.</p>}
      {pick && (
        <div className="mt-3 border-t pt-2 text-sm">
          <p className="font-medium">{pick}</p>
          {!sel && <p className="text-gray-500">Free. Nothing booked.</p>}
          {sel?.events?.map((e) => <p key={e.id}>Event coverage{e.time ? ` at ${e.time}` : ""}{e.minutes ? ` for ${Math.round(e.minutes / 60 * 10) / 10}h` : ""} ({e.status})</p>)}
          {sel?.due > 0 && <p>{sel.due} project{sel.due > 1 ? "s" : ""} due</p>}
        </div>
      )}
      {data && !data.failed && (
        <p className="text-xs text-gray-500 mt-2">Open projects: {data.active_projects} of {data.max_active_projects}. Packages do not block your calendar.</p>
      )}
    </div>
  );
}
