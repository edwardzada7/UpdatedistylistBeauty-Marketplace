import { useCallback, useEffect, useMemo, useState } from "react";
import { dashboardPrefsAPI } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";

/** Sections a customer can turn off or move on the home page ("today" always stays on top). */
export const HOME_SECTIONS = [
  { key: "today", label: "Today's bookings", movable: false },
  { key: "group", label: "Group booking", movable: true },
  { key: "quick", label: "Quick actions", movable: true },
  { key: "categories", label: "Service categories", movable: true },
  { key: "events", label: "Events", movable: true },
  { key: "discover", label: "Discover", movable: true },
  { key: "featured", label: "Top verified providers", movable: true },
  { key: "feed", label: "Discovery feed", movable: true },
];
export const DEFAULT_ORDER = HOME_SECTIONS.filter((s) => s.movable).map((s) => s.key);

function normalise(p) {
  const known = new Set(HOME_SECTIONS.map((s) => s.key));
  const hidden = (p?.hidden || []).filter((k) => known.has(k));
  const saved = (p?.order || []).filter((k) => DEFAULT_ORDER.includes(k));
  return { hidden, order: [...saved, ...DEFAULT_ORDER.filter((k) => !saved.includes(k))] };
}

export function useDashboardPrefs() {
  const { userData } = useAuth();
  const uid = userData?.auth_id;
  const storeKey = `dashboardPrefs:web:${uid}`;
  const [prefs, setPrefs] = useState(normalise(null));

  useEffect(() => {
    if (!uid) { setPrefs(normalise(null)); return undefined; }
    let alive = true;
    try { const raw = localStorage.getItem(storeKey); if (raw) setPrefs(normalise(JSON.parse(raw))); } catch (_) { /* ignore */ }
    dashboardPrefsAPI.get().then((r) => {
      if (!alive || !r.data?.prefs) return;
      const n = normalise(r.data.prefs);
      setPrefs(n);
      try { localStorage.setItem(storeKey, JSON.stringify(n)); } catch (_) { /* ignore */ }
    }).catch(() => {});
    return () => { alive = false; };
  }, [uid, storeKey]);

  const save = useCallback((next) => {
    const n = normalise(next);
    setPrefs(n);
    if (uid) {
      try { localStorage.setItem(storeKey, JSON.stringify(n)); } catch (_) { /* ignore */ }
      dashboardPrefsAPI.save(n).catch(() => {}); // the browser copy still works if this fails
    }
  }, [uid, storeKey]);

  const hidden = useMemo(() => new Set(prefs.hidden), [prefs.hidden]);
  return { hidden, order: prefs.order, save };
}
