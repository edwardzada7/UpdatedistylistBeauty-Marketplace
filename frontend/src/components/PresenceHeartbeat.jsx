import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { presenceAPI } from "@/services/api";

const BEAT_MS = 60000;
const IDLE_MS = 5 * 60000;

/** Tells the server this person is here: "active" while they use the app, "away" when the tab is hidden or idle. */
export default function PresenceHeartbeat() {
  const { userData } = useAuth();
  const authId = userData?.auth_id;
  useEffect(() => {
    if (!authId) return undefined;
    let lastInput = Date.now();
    let stopped = false;
    const state = () => (document.visibilityState === "hidden" || Date.now() - lastInput > IDLE_MS ? "away" : "active");
    const beat = () => { if (!stopped) presenceAPI.heartbeat(state()).catch(() => {}); };
    const onInput = () => {
      const wasIdle = Date.now() - lastInput > IDLE_MS;
      lastInput = Date.now();
      if (wasIdle) beat();
    };
    const onVisible = () => beat();
    ["pointerdown", "keydown", "touchstart", "scroll"].forEach((e) => window.addEventListener(e, onInput, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    beat();
    const iv = setInterval(beat, BEAT_MS);
    return () => {
      stopped = true;
      clearInterval(iv);
      ["pointerdown", "keydown", "touchstart", "scroll"].forEach((e) => window.removeEventListener(e, onInput));
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [authId]);
  return null;
}
