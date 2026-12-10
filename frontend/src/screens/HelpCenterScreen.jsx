import { API_BASE } from "@/utils/constants";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { HELP_TOPICS } from "@/content/helpTopics";

export default function HelpCenterScreen() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { isProvider, providerData } = useAuth();
  const open = hash ? hash.slice(1) : null;
  const linked = open ? HELP_TOPICS.find((t) => t.id === open) : null;
  const [tab, setTab] = useState(
    linked && linked.audience !== "both" ? linked.audience : isProvider ? (providerData?.provider_type === "creator" ? "creator" : "provider") : "customer"
  );
  // A creator also sees the general provider topics (payouts, shop, profile), except the staff one.
  const topics = HELP_TOPICS.filter((t) => t.audience === "both" || t.audience === tab || (tab === "creator" && t.audience === "provider" && t.id !== "staff"));

  return (
    <div className="min-h-screen bg-background p-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1 className="text-xl font-semibold">Help Center</h1>
      </div>
      <div className="flex gap-2 mb-4">
        <Button variant={tab === "customer" ? "default" : "outline"} onClick={() => setTab("customer")}>I book services</Button>
        <Button variant={tab === "provider" ? "default" : "outline"} onClick={() => setTab("provider")}>I offer services</Button>
        <Button variant={tab === "creator" ? "default" : "outline"} onClick={() => setTab("creator")}>I'm a content creator</Button>
      </div>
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
              {t.link && (
                <a className="inline-block mt-2 text-sm underline text-purple-700" href={`${API_BASE.replace(/\/api\/?$/, "")}${t.link}`} target="_blank" rel="noreferrer">
                  Read the full account deletion process
                </a>
              )}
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
