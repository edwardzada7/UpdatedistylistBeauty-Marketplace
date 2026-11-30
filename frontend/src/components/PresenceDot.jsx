import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { presenceAPI } from "@/services/api";

const COLORS = { online: "bg-green-500", away: "bg-amber-400", offline: "bg-gray-400" };
const LABELS = { online: "Online", away: "Away", offline: "Offline" };

// Statuses are fetched in small batches (one request for everything asked for in the same moment) and cached for 60s.
const cache = new Map(); // authId -> { status, at }
const waiting = new Set();
let timer = null;
const listeners = new Set();

function request(id) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 60000) return;
  waiting.add(id);
  if (timer) return;
  timer = setTimeout(async () => {
    const ids = Array.from(waiting).slice(0, 100);
    waiting.clear();
    timer = null;
    try {
      const r = await presenceAPI.lookup(ids);
      const st = r.data?.statuses || {};
      ids.forEach((i) => cache.set(i, { status: st[i] || null, at: Date.now() }));
    } catch {
      ids.forEach((i) => cache.set(i, { status: null, at: Date.now() }));
    }
    listeners.forEach((fn) => fn());
  }, 150);
}

/** Status of a person: "online" | "away" | "offline", or null when unknown or they have switched it off. */
export function usePresence(authId) {
  const { userData } = useAuth();
  const [, force] = useState(0);
  const idRef = useRef(authId);
  idRef.current = authId;
  useEffect(() => {
    if (!authId || !userData?.auth_id) return undefined;
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    request(authId);
    const iv = setInterval(() => request(idRef.current), 60000);
    return () => { listeners.delete(fn); clearInterval(iv); };
  }, [authId, userData?.auth_id]);
  if (!authId || authId === userData?.auth_id) return null;
  return cache.get(authId)?.status || null;
}

/** Small coloured dot. Place it inside a `relative` wrapper, or use `inline` next to text. */
export default function PresenceDot({ authId, inline = false, withLabel = false, size = 12 }) {
  const status = usePresence(authId);
  if (!status) return null;
  const dot = (
    <span
      title={LABELS[status]}
      aria-label={LABELS[status]}
      data-testid={`presence-${status}`}
      className={`inline-block rounded-full border-2 border-white shadow ring-1 ring-black/10 ${COLORS[status]}`}
      style={{ width: size, height: size }}
    />
  );
  if (inline || withLabel) {
    return <span className="inline-flex items-center gap-1 align-middle">{dot}{withLabel && <span className="text-xs text-gray-500">{LABELS[status]}</span>}</span>;
  }
  return <span className="absolute -bottom-0.5 -right-0.5 z-10">{dot}</span>;
}

// ---- Your own dot: shows what other people see ("Online" when your status is on, "Hidden" when you switched it off) ----
let selfShow = null; // null = not loaded yet
const selfListeners = new Set();
export function setSelfShowStatus(v) {
  selfShow = v;
  selfListeners.forEach((fn) => fn());
}

export function SelfPresenceDot({ size = 14, withLabel = false, inline = false }) {
  const { userData } = useAuth();
  const [, force] = useState(0);
  useEffect(() => {
    if (!userData?.auth_id) return undefined;
    const fn = () => force((n) => n + 1);
    selfListeners.add(fn);
    if (selfShow === null) {
      presenceAPI.getSettings().then((r) => setSelfShowStatus(r.data?.show_status !== false)).catch(() => {});
    }
    return () => { selfListeners.delete(fn); };
  }, [userData?.auth_id]);
  if (!userData?.auth_id || selfShow === null) return null;
  const on = selfShow;
  const label = on ? "Online" : "Status hidden";
  const dot = (
    <span
      title={on ? "Others see you as online" : "Your status is hidden from others"}
      aria-label={label}
      data-testid={on ? "presence-self-online" : "presence-self-hidden"}
      className={`inline-block rounded-full border-2 border-white shadow ring-1 ring-black/10 ${on ? "bg-green-500" : "bg-gray-400"}`}
      style={{ width: size, height: size }}
    />
  );
  if (inline || withLabel) {
    return <span className="inline-flex items-center gap-1 align-middle">{dot}{withLabel && <span className="text-xs opacity-90">{label}</span>}</span>;
  }
  return <span className="absolute -bottom-0.5 -right-0.5 z-10">{dot}</span>;
}
