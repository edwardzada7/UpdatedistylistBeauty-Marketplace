import { useEffect, useState } from "react";
import { GuidedTourModal } from "@/components/GuidedTour";
import { markTipSeen, tipSeen, snoozeTip, snoozedThisSession } from "@/utils/tips";

/** The welcome tour (pictures and optional voice), shown once per account on the home page or dashboard. */
export default function AppTour({ authId, isProvider }) {
  // Providers and creators share one flag, so a changed provider type can't bring the tour back
  const id = isProvider ? "tour_provider" : "tour_customer";
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (authId && !tipSeen(authId, id) && !tipSeen(authId, "tour_creator") && !snoozedThisSession(authId, id)) setOpen(true);
  }, [authId, id]);

  // Finishing hides it for good; Skip only hides it for this visit. It can always be replayed from the Help Center.
  const close = (kind) => {
    if (kind === "done") markTipSeen(authId, id);
    else snoozeTip(authId, id);
    setOpen(false);
  };
  return open ? <GuidedTourModal role={isProvider ? "provider" : "customer"} onClose={close} /> : null;
}
