import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import api, { bookingsAPI } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";
import { scopeGameToUser } from "@/games/accountScope";
import { STYLIST_RUNNER_HTML } from "@/games/stylistRunnerHtml";
import { STYLIST_MATCH_HTML } from "@/games/stylistMatchHtml";
import { STYLIST_MEMORY_HTML } from "@/games/stylistMemoryHtml";

const GAMES = [
  { id: "run", title: "iStylist Run", blurb: "Outrun the storm cloud. Jump over the ticking logo bombs!", emoji: "🏃‍♀️", html: STYLIST_RUNNER_HTML, hint: "Tap or press space to jump" },
  { id: "match", title: "iStylist Match", blurb: "Climb the level map, make special pieces and defuse the logo bomb.", emoji: "💄", html: STYLIST_MATCH_HTML, hint: "Swipe or tap two neighbours to swap" },
  { id: "memory", title: "iStylist Memory Match", blurb: "Memorize the beauty cards before they flip, then find every pair. 50 levels.", emoji: "🃏", html: STYLIST_MEMORY_HTML, hint: "Tap two cards to find a pair" },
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

const HEADS_UP_MIN = 10;
const startOf = (b) => {
  if (!b?.booking_date || !b?.booking_time) return null;
  const d = new Date(`${b.booking_date}T${String(b.booking_time).slice(0, 5)}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Pulls the next confirmed appointment (as customer or provider) so the games screen can alert the player. */
function useAppointmentAlert(authId) {
  const [alert, setAlert] = useState(null);
  const [dismissed, setDismissed] = useState({});
  const [bookings, setBookings] = useState([]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!authId) return undefined;
    let live = true;
    const pull = async () => {
      const lists = await Promise.all(["customer", "provider"].map((role) => bookingsAPI.list({ role, authId }).then((r) => r.data || []).catch(() => [])));
      if (live) setBookings([...lists[0].map((b) => ({ ...b, _role: "customer" })), ...lists[1].map((b) => ({ ...b, _role: "provider" }))]);
    };
    pull();
    const t1 = setInterval(pull, 120000);
    const t2 = setInterval(() => setNow(Date.now()), 15000);
    return () => { live = false; clearInterval(t1); clearInterval(t2); };
  }, [authId]);
  useEffect(() => {
    const due = bookings.find((b) => {
      if (b.status !== "confirmed") return false;
      const st = startOf(b);
      if (!st) return false;
      const mins = (st.getTime() - now) / 60000;
      return mins <= HEADS_UP_MIN && mins > -60 && !dismissed[b.id];
    });
    setAlert(due || null);
  }, [bookings, now, dismissed]);
  const minsLeft = alert ? Math.round((startOf(alert).getTime() - now) / 60000) : 0;
  return { alert, minsLeft, dismiss: (id) => setDismissed((d) => ({ ...d, [id]: true })) };
}

/** Games hub: light games to enjoy while you wait for your appointment, with leaderboards. */
export default function PlayScreen() {
  const navigate = useNavigate();
  const [game, setGame] = useState(null);
  const [board, setBoard] = useState(null);
  const frame = useRef(null);
  const { userData } = useAuth();
  const { alert, minsLeft, dismiss } = useAppointmentAlert(userData?.auth_id);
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

  // Pause the game when the appointment alert pops up so nothing is lost while the player reads it.
  useEffect(() => {
    if (alert) frame.current?.contentWindow?.postMessage({ type: "istylist-pause" }, "*");
  }, [alert]);

  const back = () => { if (g) setGame(null); else if (board) setBoard(null); else navigate(-1); };
  return (
    <div className="flex h-screen flex-col bg-purple-50">
      <header className="flex items-center gap-3 border-b bg-white px-4 py-3">
        <button onClick={back} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="font-semibold">{g ? g.title : board ? `Leaderboard · ${GAMES.find((x) => x.id === board)?.title}` : "Games"}</h1>
        {g && <span className="ml-auto text-xs text-gray-500">{g.hint}</span>}
      </header>
      {alert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" role="alertdialog" aria-live="assertive" data-testid="appointment-alert">
          <div className="w-full max-w-sm animate-pulse rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div className="text-5xl">⏰</div>
            <h2 className="mt-2 text-xl font-bold text-purple-900">{minsLeft <= 0 ? "Your appointment is now!" : `Your appointment starts in ${minsLeft} min`}</h2>
            <p className="mt-1 text-sm text-gray-600">
              {alert._role === "provider" ? "A customer is waiting for you." : "Time to get ready."} {alert.service_name || alert.service || ""}
            </p>
            <div className="mt-4 flex gap-2">
              <button className="flex-1 rounded-full bg-pink-500 py-2 font-semibold text-white" onClick={() => navigate(alert._role === "provider" ? "/provider/bookings" : "/user/bookings")}>View booking</button>
              <button className="flex-1 rounded-full bg-purple-100 py-2 font-semibold text-purple-700" onClick={() => dismiss(alert.id)}>Keep playing</button>
            </div>
          </div>
        </div>
      )}
      {g ? (
        <iframe ref={frame} key={`${g.id}-${userData?.auth_id || "guest"}`} title={g.title} srcDoc={scopeGameToUser(g.html, userData?.auth_id)} sandbox="allow-scripts allow-same-origin" className="w-full flex-1 border-0" data-testid={`game-${g.id}`} />
      ) : board ? (
        <div className="mx-auto w-full max-w-md overflow-y-auto"><Leaderboard game={board} /></div>
      ) : (
        <div className="mx-auto w-full max-w-md space-y-3 p-4">
          <p className="text-sm text-gray-600">Something fun while you wait for your appointment. Pick Easy, Medium or Hard in each game, and pause any time.</p>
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
