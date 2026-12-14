import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { STYLIST_RUNNER_HTML } from "@/games/stylistRunnerHtml";
import { STYLIST_MATCH_HTML } from "@/games/stylistMatchHtml";

const GAMES = [
  { id: "run", title: "iStylist Run", blurb: "Outrun the storm cloud. Tap to jump, grab coins.", emoji: "🏃‍♀️", html: STYLIST_RUNNER_HTML, hint: "Tap or press space to jump" },
  { id: "match", title: "iStylist Match", blurb: "Match 3 beauty items to hit each level's goal.", emoji: "💄", html: STYLIST_MATCH_HTML, hint: "Swipe or tap two neighbours to swap" },
];

/** Games hub: light games to enjoy while you wait for your appointment. */
export default function PlayScreen() {
  const navigate = useNavigate();
  const [game, setGame] = useState(null);
  const g = GAMES.find((x) => x.id === game);
  return (
    <div className="flex h-screen flex-col bg-purple-50">
      <header className="flex items-center gap-3 border-b bg-white px-4 py-3">
        <button onClick={() => (g ? setGame(null) : navigate(-1))} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="font-semibold">{g ? g.title : "Games"}</h1>
        {g && <span className="ml-auto text-xs text-gray-500">{g.hint}</span>}
      </header>
      {g ? (
        <iframe key={g.id} title={g.title} srcDoc={g.html} sandbox="allow-scripts allow-same-origin" className="w-full flex-1 border-0" data-testid={`game-${g.id}`} />
      ) : (
        <div className="mx-auto w-full max-w-md space-y-3 p-4">
          <p className="text-sm text-gray-600">Something fun while you wait for your appointment.</p>
          {GAMES.map((x) => (
            <button key={x.id} onClick={() => setGame(x.id)} className="flex w-full items-center gap-4 rounded-2xl border bg-white p-4 text-left shadow-sm hover:shadow-md" data-testid={`play-${x.id}`}>
              <span className="text-4xl">{x.emoji}</span>
              <span><span className="block font-semibold">{x.title}</span><span className="block text-sm text-gray-600">{x.blurb}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
