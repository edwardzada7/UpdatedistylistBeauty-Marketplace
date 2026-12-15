import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import api from "@/services/api";
import { STYLIST_RUNNER_HTML } from "@/games/stylistRunnerHtml";
import { STYLIST_MATCH_HTML } from "@/games/stylistMatchHtml";

const GAMES = [
  { id: "run", title: "iStylist Run", blurb: "Outrun the storm cloud. Jump over the ticking logo bombs!", emoji: "🏃‍♀️", html: STYLIST_RUNNER_HTML, hint: "Tap or press space to jump" },
  { id: "match", title: "iStylist Match", blurb: "Match 3 beauty items and defuse the logo bomb.", emoji: "💄", html: STYLIST_MATCH_HTML, hint: "Swipe or tap two neighbours to swap" },
];

function Leaderboard({ game }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    api.get("/games/leaderboard", { params: { game } }).then((r) => setData(r.data)).catch(() => setData({ top: [], me: null }));
  }, [game]);
  if (!data) return <p className="p-4 text-sm text-gray-500">Loading…</p>;
  return (
    <div className="space-y-1 p-3" data-testid="leaderboard">
      {data.top.length === 0 && <p className="p-3 text-sm text-gray-500">No scores yet. Be the first on the board!</p>}
      {data.top.map((r) => (
        <div key={r.rank} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${r.me ? "bg-purple-100 font-semibold" : "bg-white"}`}>
          <span className="w-6 text-center">{r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</span>
          <span className="flex-1 truncate">{r.name}</span>
          <span>{r.score}</span>
        </div>
      ))}
      {data.me && !data.top.some((r) => r.me) && <div className="mt-2 rounded-lg bg-purple-100 px-3 py-2 text-sm font-semibold">Your rank: #{data.me.rank} · {data.me.score}</div>}
    </div>
  );
}

/** Games hub: light games to enjoy while you wait for your appointment, with leaderboards. */
export default function PlayScreen() {
  const navigate = useNavigate();
  const [game, setGame] = useState(null);
  const [board, setBoard] = useState(null);
  const frame = useRef(null);
  const g = GAMES.find((x) => x.id === game);

  const onMessage = useCallback((e) => {
    const d = e.data;
    if (!d || d.type !== "istylist-game" || !frame.current || e.source !== frame.current.contentWindow) return;
    if (d.game && Number.isFinite(d.score) && d.score > 0) api.post("/games/score", { game: d.game, score: Math.round(d.score) }).catch(() => {});
  }, []);
  useEffect(() => {
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onMessage]);

  const back = () => { if (g) setGame(null); else if (board) setBoard(null); else navigate(-1); };
  return (
    <div className="flex h-screen flex-col bg-purple-50">
      <header className="flex items-center gap-3 border-b bg-white px-4 py-3">
        <button onClick={back} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="font-semibold">{g ? g.title : board ? `Leaderboard · ${GAMES.find((x) => x.id === board)?.title}` : "Games"}</h1>
        {g && <span className="ml-auto text-xs text-gray-500">{g.hint}</span>}
      </header>
      {g ? (
        <iframe ref={frame} key={g.id} title={g.title} srcDoc={g.html} sandbox="allow-scripts allow-same-origin" className="w-full flex-1 border-0" data-testid={`game-${g.id}`} />
      ) : board ? (
        <div className="mx-auto w-full max-w-md overflow-y-auto"><Leaderboard game={board} /></div>
      ) : (
        <div className="mx-auto w-full max-w-md space-y-3 p-4">
          <p className="text-sm text-gray-600">Something fun while you wait for your appointment. Pick Easy, Medium or Hard in each game.</p>
          {GAMES.map((x) => (
            <div key={x.id} className="rounded-2xl border bg-white p-4 shadow-sm">
              <button onClick={() => setGame(x.id)} className="flex w-full items-center gap-4 text-left" data-testid={`play-${x.id}`}>
                <span className="text-4xl">{x.emoji}</span>
                <span><span className="block font-semibold">{x.title}</span><span className="block text-sm text-gray-600">{x.blurb}</span></span>
              </button>
              <button onClick={() => setBoard(x.id)} className="mt-3 text-sm font-medium text-purple-700" data-testid={`board-${x.id}`}>🏆 Leaderboard</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
