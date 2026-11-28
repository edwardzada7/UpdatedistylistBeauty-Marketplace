import { useEffect, useState } from "react";
import { CalendarPlus, Clock, ExternalLink, MapPin, Navigation } from "lucide-react";
import { Button } from "@/components/ui/button";

const pad = (n) => String(n).padStart(2, "0");

function parts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Live countdown to an event. compact = one line for cards (updates every minute). */
export function EventCountdown({ startsAt, endsAt, compact = false }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), compact ? 30000 : 1000);
    return () => clearInterval(t);
  }, [compact]);
  if (!startsAt) return null;
  const start = new Date(startsAt).getTime();
  const end = endsAt ? new Date(endsAt).getTime() : start + 6 * 3600 * 1000;
  if (now >= end) return compact ? null : <p className="text-sm text-gray-500" data-testid="event-countdown">This event has ended</p>;
  if (now >= start) {
    return <span className="inline-flex items-center gap-1 text-green-700 font-semibold text-sm" data-testid="event-countdown"><Clock className="h-4 w-4" />Happening now</span>;
  }
  const p = parts(start - now);
  if (compact) {
    const txt = p.d > 0 ? `${p.d}d ${p.h}h` : `${p.h}h ${p.m}m`;
    return <span className="inline-flex items-center gap-1 text-xs font-semibold text-purple-700" data-testid="event-countdown"><Clock className="h-3.5 w-3.5" />Starts in {txt}</span>;
  }
  return (
    <div data-testid="event-countdown" className="rounded-xl bg-purple-50 border border-purple-100 p-3">
      <p className="text-xs text-purple-700 font-medium mb-2 flex items-center gap-1"><Clock className="h-4 w-4" />Starts in</p>
      <div className="grid grid-cols-4 gap-2 text-center">
        {[["Days", p.d], ["Hours", p.h], ["Mins", p.m], ["Secs", p.s]].map(([label, v]) => (
          <div key={label} className="bg-white rounded-lg py-2 shadow-sm">
            <div className="text-xl font-bold text-purple-700 tabular-nums">{pad(v)}</div>
            <div className="text-[10px] uppercase text-gray-500">{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Embedded map + directions for the event venue (no API key needed). */
export function EventMap({ venue, address }) {
  const q = [venue, address].filter(Boolean).join(", ");
  if (!q) return null;
  const enc = encodeURIComponent(q);
  return (
    <div className="space-y-2" data-testid="event-map">
      <div className="rounded-xl overflow-hidden border h-48 bg-gray-100">
        <iframe title="Event location" src={`https://www.google.com/maps?q=${enc}&output=embed`} className="w-full h-full border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${enc}`, "_blank", "noopener")}>
          <MapPin className="h-4 w-4 mr-1" />Open in Maps
        </Button>
        <Button variant="outline" size="sm" className="flex-1" onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&destination=${enc}`, "_blank", "noopener")}>
          <Navigation className="h-4 w-4 mr-1" />Directions
        </Button>
      </div>
    </div>
  );
}

const icsDate = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (t) => String(t || "").replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Add the event to the phone/computer calendar: .ics download (Apple/Outlook/most Android) or Google Calendar. */
export function AddToCalendar({ event }) {
  if (!event?.starts_at) return null;
  const end = event.ends_at || new Date(new Date(event.starts_at).getTime() + 3 * 3600 * 1000).toISOString();
  const where = [event.venue, event.address].filter(Boolean).join(", ");
  const link = `${window.location.origin}/events/${event.id}`;
  const details = `${event.title}\n${link}`;

  const downloadIcs = () => {
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//iStylist//Events//EN", "BEGIN:VEVENT",
      `UID:event-${event.id}@istylist.online`, `DTSTAMP:${icsDate(new Date().toISOString())}`,
      `DTSTART:${icsDate(event.starts_at)}`, `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsText(event.title)}`, `LOCATION:${icsText(where)}`, `DESCRIPTION:${icsText(details)}`,
      "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Event starts in 2 hours", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(event.title || "event").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const google = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(event.title)}&dates=${icsDate(event.starts_at)}/${icsDate(end)}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(where)}`;

  return (
    <div className="flex gap-2" data-testid="add-to-calendar">
      <Button variant="outline" size="sm" className="flex-1" onClick={downloadIcs}><CalendarPlus className="h-4 w-4 mr-1" />Add to my calendar</Button>
      <Button variant="outline" size="sm" onClick={() => window.open(google, "_blank", "noopener")} aria-label="Add to Google Calendar"><ExternalLink className="h-4 w-4 mr-1" />Google</Button>
    </div>
  );
}
