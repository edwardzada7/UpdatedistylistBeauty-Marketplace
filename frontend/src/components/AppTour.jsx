import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CUSTOMER_TOUR, PROVIDER_TOUR, CREATOR_TOUR } from "@/content/helpTopics";
import { markTipSeen, tipSeen, snoozeTip, snoozedThisSession } from "@/utils/tips";

/** A short welcome tour, shown once per account on the home page or dashboard. */
export default function AppTour({ authId, isProvider, isCreator = false }) {
  const steps = isCreator ? CREATOR_TOUR : isProvider ? PROVIDER_TOUR : CUSTOMER_TOUR;
  // Providers and creators share one flag, so a changed provider type can't bring the tour back
  const id = isProvider ? "tour_provider" : "tour_customer";
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [never, setNever] = useState(false);

  useEffect(() => {
    if (authId && !tipSeen(authId, id) && !tipSeen(authId, "tour_creator") && !snoozedThisSession(authId, id)) setOpen(true);
  }, [authId, id]);

  // Finishing the tour or ticking "Don't show again" hides it for good. Skip alone only hides it for this visit.
  const close = (forever = false) => {
    if (forever || never) markTipSeen(authId, id);
    else snoozeTip(authId, id);
    setOpen(false);
  };
  const s = steps[i];
  const last = i === steps.length - 1;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{s.title}</DialogTitle>
          <DialogDescription>{s.body}</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center gap-1.5 my-2">
          {steps.map((x, n) => (
            <span key={x.title} className={`h-2 w-2 rounded-full ${n === i ? "bg-pink-600" : "bg-gray-300"}`} />
          ))}
        </div>
        <label className="flex items-center justify-center gap-2 text-sm text-gray-600 cursor-pointer">
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} className="h-4 w-4" />
          Don&apos;t show this again
        </label>
        <DialogFooter className="gap-2">
          <Button variant="ghost" asChild>
            <Link to="/help" onClick={() => close()}>Help Center</Link>
          </Button>
          <Button variant="outline" onClick={() => close()}>Skip</Button>
          <Button onClick={() => (last ? close(true) : setI(i + 1))}>{last ? "Got it" : "Next"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
