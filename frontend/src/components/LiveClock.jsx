import { useEffect, useState } from "react";
import { exactTime, localZone, serverNow, syncServerTime, timeAgo, zoneCity } from "@/utils/serverTime";

/** Date and live time in the visitor's own region, taken from the server's accurate clock. */
export function LiveClock({ className = "" }) {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    let alive = true;
    syncServerTime().then(() => alive && setNow(serverNow()));
    const t = setInterval(() => setNow(serverNow()), 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const zone = localZone();
  const d = new Date(now);
  let text;
  try {
    const date = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: zone });
    const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: zone });
    text = `${date} · ${time} · ${zoneCity(zone)}`;
  } catch {
    text = d.toLocaleString("en-GB");
  }
  return (
    <span className={className} data-testid="live-clock">
      {text}
    </span>
  );
}

/** "Placed just now · 7 Dec 2026, 21:40". The relative part keeps updating. */
export function PlacedAt({ iso, label = "Placed", className = "text-xs text-gray-500" }) {
  const [, tick] = useState(0);
  useEffect(() => {
    syncServerTime().then(() => tick((n) => n + 1));
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const ago = timeAgo(iso);
  if (!ago) return null;
  return (
    <p className={className} data-testid="placed-at">
      {label} {ago} · {exactTime(iso)}
    </p>
  );
}
