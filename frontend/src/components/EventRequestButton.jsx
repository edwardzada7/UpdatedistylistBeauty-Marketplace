import { useState } from "react";
import { toast } from "sonner";
import { PartyPopper, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import api from "@/services/api";

export const EVENT_TYPES = ["Wedding", "Birthday", "Corporate event", "Baby shower", "Burial / memorial", "Graduation", "Anniversary", "Launch / pop-up", "Other"];

/** Customer: ask an event planner for a quote. The planner replies with a price you can accept. */
export default function EventRequestButton({ providerUserId, providerName }) {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ event_type: "Wedding", event_date: "", venue: "", guests: "", budget: "", notes: "" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async () => {
    if (!f.event_date) return toast.error("Choose the event date");
    setBusy(true);
    try {
      await api.post("/event-quotes", {
        provider_user_id: Number(providerUserId), event_type: f.event_type, event_date: f.event_date,
        venue: f.venue || null, guests: f.guests ? Number(f.guests) : null, budget: f.budget ? Number(f.budget) : null, notes: f.notes || null,
      });
      toast.success("Request sent. The planner will reply with a quote.");
      setOpen(false);
      navigate("/event-requests");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not send the request");
    } finally { setBusy(false); }
  };

  return (
    <>
      <Button className="my-2" onClick={() => (isAuthenticated ? setOpen(true) : navigate("/login"))} data-testid="request-event-quote">
        <PartyPopper className="h-4 w-4 mr-2" /> Request an event quote
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md w-[calc(100vw-2rem)] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Request a quote{providerName ? ` from ${providerName}` : ""}</DialogTitle>
            <DialogDescription>Tell the planner about your event. They reply with a price you can accept or decline. Nothing is charged yet.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div><Label>Type of event</Label>
              <select className="w-full h-10 rounded-md border px-3 text-sm bg-white" value={f.event_type} onChange={set("event_type")}>
                {EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select></div>
            <div><Label>Event date</Label><Input type="date" value={f.event_date} onChange={set("event_date")} min={new Date().toISOString().slice(0, 10)} /></div>
            <div><Label>Venue or area</Label><Input value={f.venue} onChange={set("venue")} maxLength={200} placeholder="e.g. Lekki, Lagos" /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label>Guests</Label><Input type="number" min="1" value={f.guests} onChange={set("guests")} placeholder="e.g. 150" /></div>
              <div><Label>Budget (₦)</Label><Input type="number" min="0" value={f.budget} onChange={set("budget")} placeholder="optional" /></div>
            </div>
            <div><Label>Details</Label><Textarea rows={3} maxLength={1500} value={f.notes} onChange={set("notes")} placeholder="Theme, services you need, anything the planner should know" /></div>
            <Button className="w-full" onClick={submit} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send request"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
