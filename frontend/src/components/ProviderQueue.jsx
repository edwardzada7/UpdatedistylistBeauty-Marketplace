import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, PlayCircle, UserCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { sessionAPI } from "@/services/api";

const fmt = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

function Row({ item, busyId, onCheckIn, onStart, onOpen, highlight }) {
  const busy = busyId === item.id;
  return (
    <div className={`rounded-lg border p-3 ${highlight ? "border-green-300 bg-green-50" : "bg-white"}`} data-testid={`queue-item-${item.id}`}>
      <div className="flex items-start justify-between gap-2">
        <button type="button" className="text-left min-w-0" onClick={() => onOpen(item.id)}>
          <p className="font-semibold truncate">{fmt(item.time)} · {item.customer_name}</p>
          <p className="text-xs text-gray-500">{item.minutes} min{item.staff_name ? ` · ${item.staff_name}` : ""}</p>
        </button>
        {item.state === "in_session" && <Badge className="bg-green-100 text-green-800 border-green-200" variant="outline">In session</Badge>}
        {item.state === "checked_in" && <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200" variant="outline">Checked in</Badge>}
      </div>
      {item.state !== "in_session" && (
        <div className="mt-2 flex gap-2">
          {item.state === "confirmed" && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onCheckIn(item.id)}><UserCheck className="h-4 w-4 mr-1" />Check in</Button>
          )}
          <Button size="sm" className="bg-green-600 hover:bg-green-700" disabled={busy} onClick={() => onStart(item.id)}>
            {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <PlayCircle className="h-4 w-4 mr-1" />}Start
          </Button>
        </div>
      )}
    </div>
  );
}

/** Today's queue for a provider: in session now, up next, later. */
export default function ProviderQueue() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    sessionAPI.providerQueue().then((r) => setData(r.data)).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const iv = setInterval(load, 30000);
    return () => clearInterval(iv);
  }, [load]);

  const run = async (fn, id, msg) => {
    setBusyId(id);
    try { await fn(id); toast.success(msg); load(); }
    catch (e) { toast.error(e?.response?.data?.detail || "Could not update"); }
    finally { setBusyId(null); }
  };

  if (!data) return null;
  const total = data.in_session.length + data.up_next.length;
  return (
    <Card data-testid="provider-queue">
      <CardHeader className="pb-2"><CardTitle className="text-lg">Today's queue</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {total === 0 ? (
          <p className="text-sm text-gray-500">No sessions left today.{data.completed.length ? ` ${data.completed.length} completed.` : ""}</p>
        ) : (
          <>
            {data.in_session.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase text-green-700">In session now</p>
                {data.in_session.map((i) => <Row key={i.id} item={i} highlight onOpen={(id) => navigate(`/bookings/${id}`)} />)}
              </div>
            )}
            {data.up_next.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase text-gray-500">Up next</p>
                {data.up_next.map((i, idx) => (
                  <Row key={i.id} item={i} busyId={busyId} highlight={idx === 0 && data.in_session.length === 0}
                    onOpen={(id) => navigate(`/bookings/${id}`)}
                    onCheckIn={(id) => run(sessionAPI.checkIn, id, "Checked in")}
                    onStart={(id) => run(sessionAPI.start, id, "Session started")} />
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
