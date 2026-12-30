import { providerTourRole } from "@/content/tourContent";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { HELP_TOPICS } from "@/content/helpTopics";
import { GuidedTourModal } from "@/components/GuidedTour";

export default function HelpCenterScreen() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { isProvider, providerData } = useAuth();
  const [tourOpen, setTourOpen] = useState(false);
  const open = hash ? hash.slice(1) : null;
  const linked = open ? HELP_TOPICS.find((t) => t.id === open) : null;
  const [tab, setTab] = useState(
    linked && linked.audience !== "both" ? linked.audience : isProvider ? providerTourRole(providerData) : "customer"
  );
  // A creator also sees the general provider topics (payouts, shop, profile), except the staff one.
  const topics = HELP_TOPICS.filter((t) => t.audience === "both" || t.audience === tab || ((tab === "creator" || tab === "event_planner") && t.audience === "provider" && t.id !== "staff" && !(tab === "event_planner" && (t.id === "shop" || t.id === "shop-refund"))));

  return (
    <div className="min-h-screen bg-background p-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1 className="text-xl font-semibold flex-1">Help Center</h1>
        <Button variant="outline" size="sm" onClick={() => navigate("/feedback")}>Send feedback</Button>
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        <Button variant={tab === "customer" ? "default" : "outline"} onClick={() => setTab("customer")}>I book services</Button>
        <Button variant={tab === "provider" ? "default" : "outline"} onClick={() => setTab("provider")}>I offer services</Button>
        <Button variant={tab === "creator" ? "default" : "outline"} onClick={() => setTab("creator")}>I'm a content creator</Button>
        <Button variant={tab === "event_planner" ? "default" : "outline"} onClick={() => setTab("event_planner")}>I'm an event planner</Button>
      </div>
      <div className="flex items-center justify-between gap-2 bg-purple-50 border border-purple-100 rounded-xl p-3 mb-3">
        <p className="text-sm text-purple-900">New here? Take the guided tour with pictures and optional voice.</p>
        <Button size="sm" onClick={() => setTourOpen(true)} data-testid="start-tour">Start tour</Button>
      </div>
      {tourOpen && <GuidedTourModal role={isProvider ? providerTourRole(providerData) : "customer"} onClose={() => setTourOpen(false)} />}
      {topics.map((t) => (
        <Card key={t.id} id={t.id} className="mb-2">
          <CardContent className="p-0">
            <details open={open === t.id} className="p-4">
              <summary className="font-medium cursor-pointer">{t.title}</summary>
              <ol className="list-decimal pl-5 mt-2 space-y-1 text-sm text-gray-700">
                {t.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </details>
          </CardContent>
        </Card>
      ))}
      <p className="text-sm text-gray-600 mt-4">
        Still stuck? See the <Link className="underline" to="/guide">quick guide</Link> or contact support from the Support page.
      </p>
    </div>
  );
}
