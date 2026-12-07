import api from "@/services/api";

// The device clock can be wrong. We ask the server for the real time once and use the difference.
let offsetMs = 0;
let synced = false;
let syncing = null;

export function syncServerTime() {
  if (synced) return Promise.resolve();
  if (!syncing) {
    const started = Date.now();
    syncing = api
      .get("/time")
      .then((r) => {
        if (typeof r?.data?.epoch_ms === "number") {
          offsetMs = r.data.epoch_ms + (Date.now() - started) / 2 - Date.now();
          synced = true;
        }
      })
      .catch(() => undefined)
      .finally(() => {
        syncing = null;
      });
  }
  return syncing;
}

export const serverNow = () => Date.now() + offsetMs;

/** The visitor's own time zone, from the browser's region settings, e.g. "Africa/Lagos". */
export const localZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export const zoneCity = (zone) => (zone.split("/").pop() || zone).replace(/_/g, " ");

const asDate = (iso) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`); // server times are UTC

export function timeAgo(iso) {
  if (!iso) return "";
  const t = asDate(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((serverNow() - t) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s} secs ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min${m === 1 ? "" : "s"} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function exactTime(iso) {
  if (!iso) return "";
  const d = asDate(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function joinedLabel(iso) {
  if (!iso) return "";
  const d = asDate(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return `Joined ${d.toLocaleDateString("en-GB", { month: "short", year: "numeric" })}`;
}
