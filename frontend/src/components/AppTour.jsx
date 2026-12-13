import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { GuidedTourModal } from "@/components/GuidedTour";
import { markTipSeen, tipSeen, snoozeTip, snoozedThisSession } from "@/utils/tips";

/** The welcome tour (pictures and optional voice), shown once per account on the home page or dashboard. */
export default function AppTour({ authId, isProvider, isCreator = false, isEventPlanner = false }) {
  const { isProvider: accountIsProvider } = useAuth();
  // A provider or creator account never gets the customer tour, even on a customer page
  const wrongAudience = !isProvider && !!accountIsProvider;
  // Providers and creators share one flag, so a changed provider type can't bring the tour back
  const id = isProvider ? "tour_provider" : "tour_customer";
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (wrongAudience) return;
    if (authId && !tipSeen(authId, id) && !tipSeen(authId, "tour_creator") && !snoozedThisSession(authId, id)) setOpen(true);
  }, [authId, id, wrongAudience]);

  // Finishing hides it for good; Skip only hides it for this visit. It can always be replayed from the Help Center.
  const close = (kind) => {
    if (kind === "done") markTipSeen(authId, id);
    else snoozeTip(authId, id);
    setOpen(false);
  };
  if (wrongAudience) return null;
  return open ? <GuidedTourModal role={isProvider ? (isCreator ? "creator" : isEventPlanner ? "event_planner" : "provider") : "customer"} onClose={close} /> : null;
}
