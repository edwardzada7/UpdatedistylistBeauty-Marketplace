import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { STYLIST_RUNNER_HTML } from "@/games/stylistRunnerHtml";

/** Stylist Run: a light game to enjoy while you wait for your appointment. */
export default function PlayScreen() {
  const navigate = useNavigate();
  return (
    <div className="flex h-screen flex-col bg-purple-50">
      <header className="flex items-center gap-3 border-b bg-white px-4 py-3">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="font-semibold">Stylist Run</h1>
        <span className="ml-auto text-xs text-gray-500">Tap or press space to jump</span>
      </header>
      <iframe title="Stylist Run" srcDoc={STYLIST_RUNNER_HTML} sandbox="allow-scripts allow-same-origin" className="w-full flex-1 border-0" data-testid="stylist-run" />
    </div>
  );
}
