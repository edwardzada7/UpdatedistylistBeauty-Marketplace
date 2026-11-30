import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, MapPinned, Phone, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { safetyAPI } from "@/services/api";
import EmergencyContactDialog from "@/components/EmergencyContactDialog";

const getPosition = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  });

/** Show during the appointment window: from 60 min before the start until 6h after it. */
export function inSafetyWindow(booking) {
  if (!booking || booking.status !== "confirmed" || !booking.booking_date || !booking.booking_time) return false;
  const start = new Date(`${booking.booking_date}T${String(booking.booking_time).slice(0, 5)}:00+01:00`).getTime();
  const now = Date.now();
  return now >= start - 60 * 60 * 1000 && now <= start + 6 * 3600 * 1000;
}

/** SOS button + check-in for an active booking (provider and customer). */
export default function SafetyPanel({ booking, isProvider }) {
  const [state, setState] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);

  const load = useCallback(() => {
    safetyAPI.booking(booking.id).then((r) => setState(r.data)).catch(() => setState(null));
  }, [booking.id]);
  useEffect(() => { load(); }, [load]);

  const has = (kind) => (state?.checkins || []).some((c) => c.kind === kind && c.role === (isProvider ? "provider" : "customer"));

  const checkin = async (kind) => {
    setBusy(true);
    try {
      const pos = await getPosition();
      await safetyAPI.checkin({ booking_id: booking.id, kind, ...(pos || {}) });
      toast.success(kind === "arrived" ? "Checked in. The customer has been told you arrived." : "Thanks, marked as safe.");
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not check in");
    } finally { setBusy(false); }
  };

  const sendSos = async () => {
    setBusy(true);
    try {
      const pos = await getPosition();
      const r = await safetyAPI.sos({ booking_id: booking.id, ...(pos || {}) });
      setSent(r.data);
      setConfirmOpen(false);
    } catch (e) {
      setConfirmOpen(false);
      setSent({ failed: true, emergency_number: e?.response?.data?.emergency_number || "112" });
      toast.error(e?.response?.data?.detail || "Could not send the alert. Call emergency services now.");
    } finally { setBusy(false); }
  };

  const em = state?.emergency_number || "112";
  return (
    <Card className="border-red-200 bg-red-50/40" data-testid="safety-panel">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-red-700"><ShieldAlert className="h-5 w-5" />Safety</div>
        <div className="flex flex-wrap gap-2">
          {isProvider && state?.home_service && !has("arrived") && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => checkin("arrived")} data-testid="checkin-arrived"><MapPinned className="h-4 w-4 mr-1" />I've arrived</Button>
          )}
          {isProvider && !has("safe") && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => checkin("safe")} data-testid="checkin-safe"><CheckCircle2 className="h-4 w-4 mr-1" />I'm safe</Button>
          )}
          {isProvider && has("safe") && <span className="text-sm text-green-700 flex items-center gap-1"><CheckCircle2 className="h-4 w-4" />Checked in as safe</span>}
          <Button size="sm" className="bg-red-600 hover:bg-red-700 text-white ml-auto" onClick={() => setConfirmOpen(true)} data-testid="sos-btn">SOS</Button>
        </div>
        {isProvider && state?.home_service && <p className="text-xs text-gray-600">Home-service session: tap "I'm safe" after you arrive. If we don't hear from you, our safety team will call you.</p>}
        {state && !state.has_contact && (
          <button type="button" className="text-xs text-purple-700 underline" onClick={() => setContactOpen(true)} data-testid="add-emergency-contact">Add an emergency contact so they are alerted if you press SOS</button>
        )}
      </CardContent>

      <EmergencyContactDialog open={contactOpen} onOpenChange={setContactOpen} onSaved={load} />

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send an SOS alert?</DialogTitle>
            <DialogDescription>This sends your location and booking details to the iStylist safety team{state?.has_contact ? " and your emergency contact" : ""}. The other person in this booking is not told. If you are in immediate danger, call {em} too.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button className="bg-red-600 hover:bg-red-700 text-white" disabled={busy} onClick={sendSos} data-testid="sos-confirm">{busy ? "Sending..." : "Yes, send SOS"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!sent} onOpenChange={(o) => !o && setSent(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{sent?.failed ? "We couldn't send the alert" : "Alert sent"}</DialogTitle>
            <DialogDescription>{sent?.failed ? "Please call emergency services right now." : "Our safety team has your location and details. Stay safe, and call for help if you can."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <a href={`tel:${sent?.emergency_number || em}`} className="flex items-center justify-center gap-2 rounded-lg bg-red-600 text-white py-3 font-semibold"><Phone className="h-4 w-4" />Call {sent?.emergency_number || em}</a>
            {sent?.contact_phone && <a href={`tel:${sent.contact_phone}`} className="flex items-center justify-center gap-2 rounded-lg border py-3 font-medium"><Phone className="h-4 w-4" />Call my emergency contact</a>}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
