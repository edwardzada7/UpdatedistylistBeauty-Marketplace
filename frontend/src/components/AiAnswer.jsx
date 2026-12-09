import { useNavigate } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { aiLinkRoute } from "@/utils/aiLinks";

/** The helper's answer with buttons that take the person to the right place. */
export default function AiAnswer({ reply, links = [], onClose }) {
  const navigate = useNavigate();
  const { isProvider } = useAuth();
  return (
    <div className="rounded-xl border border-purple-200 bg-purple-50 p-3 text-sm" data-testid="ai-answer">
      <p className="flex items-start gap-2 text-purple-900"><Sparkles className="h-4 w-4 mt-0.5 shrink-0 text-purple-600" /><span className="whitespace-pre-wrap">{reply}</span></p>
      {links.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {links.map((l) => (
            <Button key={l.key} size="sm" className="bg-purple-600 hover:bg-purple-700" onClick={() => navigate(aiLinkRoute(l.key, isProvider))}>{l.label}</Button>
          ))}
          {onClose && <Button size="sm" variant="ghost" onClick={onClose}>Dismiss</Button>}
        </div>
      )}
    </div>
  );
}
