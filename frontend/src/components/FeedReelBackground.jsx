/** Feed background: sky-blue to white gradient with a giant, slowly drifting photo reel behind the posts. */
const FRAMES = 12;

export default function FeedReelBackground() {
  return (
    <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden" data-testid="feed-reel-bg" style={{ background: "linear-gradient(180deg,#87CEEB 0%,#CFEAFB 45%,#FFFFFF 100%)" }}>
      <style>{`
        @keyframes istylist-reel { from { transform: translateY(0); } to { transform: translateY(-960px); } }
        @media (prefers-reduced-motion: reduce) { .istylist-reel { animation: none !important; } }
      `}</style>
      <div className="istylist-reel absolute left-1/2 top-0 w-[min(560px,100%)] -translate-x-1/2 opacity-80" style={{ animation: "istylist-reel 60s linear infinite", willChange: "transform" }}>
        {Array.from({ length: FRAMES }).map((_, i) => (
          <div key={i} className="relative px-6 py-1.5" style={{ height: 240, background: "rgba(255,255,255,0.65)" }}>
            <div className="h-full w-full rounded-md border-2 border-white/90 bg-cover bg-center" style={{ backgroundImage: "url(/feed-bg.jpg)", opacity: 0.6 }} />
            {["left-1", "right-1"].map((side) => (
              <div key={side} className={`absolute ${side} top-0 bottom-0 flex w-2.5 flex-col justify-around py-1`}>
                {Array.from({ length: 8 }).map((__, h) => (<span key={h} className="block h-3 w-2.5 rounded-sm" style={{ background: "rgba(135,206,235,0.55)" }} />))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
