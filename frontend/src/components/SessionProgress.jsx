import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Circle, Loader2, PlayCircle, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { sessionAPI } from "@/services/api";
import { sessionState } from "@/utils/sessionStatus";

const STEPS = [
  ["confirmed", "Confirmed"],
  ["checked_in", "Checked in"],
  ["in_session", "In session"],
  ["completed", "Completed"],
];
const ORDER = { confirmed: 0, checked_in: 1, in_session: 2, completed: 3 };

/** Progress line + check-in / start buttons + the customer's place in line. Shown for confirmed and completed bookings. */
export default function SessionProgress({ booking, isProvider, onChanged }) {
  const [queue, setQueue] = useState(null);
  const [busy, setBusy] = useState(false);
  const state = sessionState(booking);
  const active = state === "confirmed" || state === "checked_in" || state === "in_session";

  const loadQueue = useCallback(() => {
    if (!active) return;
    sessionAPI.queue(booking.id).then((r) => setQueue(r.data)).catch(() => {});
  }, [booking.id, active]);

  useEffect(() => {
    loadQueue();
    if (!active) return undefined;
    const iv = setInterval(() => { loadQueue(); if (onChanged) onChanged(true); }, 30000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadQueue, active]);

  if (!ORDER.hasOwnProperty(state)) return null;

  const act = async (fn, okMsg) => {
    setBusy(true);
    try {
      await fn(booking.id);
      toast.success(okMsg);
      if (onChanged) onChanged();
      loadQueue();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not update the booking");
    } finally { setBusy(false); }
  };

  const cur = ORDER[state];
  const today = queue?.is_today;
  return (
    <Card data-testid="session-progress">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          {STEPS.map(([key, label], i) => {
            const done = i < cur || (state === "completed" && i === 3);
            const now = i === cur && state !== "completed";
            return (
              <div key={key} className="flex-1 flex flex-col items-center text-center" data-testid={`step-${key}`}>
                {done ? <CheckCircle2 className="h-6 w-6 text-green-600" /> : now ? <Circle className="h-6 w-6 text-purple-600 fill-purple-100" /> : <Circle className="h-6 w-6 text-gray-300" />}
                <span className={`mt-1 text-[11px] leading-tight ${now ? "font-semibold text-purple-700" : done ? "text-green-700" : "text-gray-400"}`}>{label}</span>
              </div>
            );
          })}
        </div>

        {state === "in_session" && <p className="text-sm text-green-700 text-center font-medium">Session in progress</p>}

        {!isProvider && today && queue?.position != null && (state === "confirmed" || state === "checked_in") && (
          <p className="text-sm text-center text-gray-700" data-testid="queue-position">
            {queue.ahead === 0
              ? (queue.someone_in_session ? "You're next" : "You're first in line")
              : `You're number ${queue.position} in line`}
            {queue.estimated_wait_minutes > 0 ? ` · about ${queue.estimated_wait_minutes} min wait` : ""}
          </p>
        )}

        {active && today && (
          <div className="flex gap-2">
            {state === "confirmed" && (
              <Button variant="outline" className="flex-1" disabled={busy} onClick={() => act(sessionAPI.checkIn, "Checked in")} data-testid="check-in-btn">
                {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <UserCheck className="h-4 w-4 mr-2" />}I've arrived
              </Button>
            )}
            {isProvider && state !== "in_session" && (
              <Button className="flex-1 bg-green-600 hover:bg-green-700" disabled={busy} onClick={() => act(sessionAPI.start, "Session started")} data-testid="start-session-btn">
                {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <PlayCircle className="h-4 w-4 mr-2" />}Start session
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
