import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Circle, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { markTipSeen, tipSeen } from "@/utils/tips";

/** "Get started" card for new providers, built from the profile checklist My Growth already computes. */
export default function ProviderStarterChecklist({ authId, profile }) {
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => tipSeen(authId, "provider_checklist"));
  const items = profile?.items || [];
  if (hidden || items.length === 0 || items.every((x) => x.done)) return null;
  const left = items.filter((x) => !x.done).length;

  return (
    <Card className="mb-4">
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h3 className="font-semibold">Get started</h3>
            <p className="text-xs text-gray-500">
              {left} {left === 1 ? "step" : "steps"} left. A complete profile gets more bookings.
            </p>
          </div>
          <button
            type="button"
            aria-label="Hide checklist"
            className="p-1 text-gray-500"
            onClick={() => {
              setHidden(true);
              markTipSeen(authId, "provider_checklist");
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {items.map((it) => (
          <button
            key={it.key}
            type="button"
            disabled={it.done}
            onClick={() => navigate(it.path)}
            className="w-full flex items-center gap-3 py-2 text-left"
          >
            {it.done ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Circle className="h-5 w-5 text-gray-400" />}
            <span className={`flex-1 text-sm ${it.done ? "line-through opacity-60" : ""}`}>{it.label}</span>
            {!it.done && <span className="text-sm font-medium text-pink-600">Do it</span>}
          </button>
        ))}
      </CardContent>
    </Card>
  );
}
