import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "@/services/api";

const fmt = (n) => (n == null ? null : n >= 1000000 ? `${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
const href = (v) => (/^https?:\/\//.test(v) ? v : `https://${v}`);

/** Creator-only block on the provider dashboard: what needs doing, earnings, and your own media kit links. */
export default function CreatorDashboardCard() {
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  const [failed, setFailed] = useState(false);
  const [kit, setKit] = useState(null);

  useEffect(() => {
    api.get("/creator/summary").then((r) => setS(r.data)).catch(() => setFailed(true));
    api.get("/creator/profile").then((r) => setKit(r.data?.profile || null)).catch(() => setKit(null));
  }, []);

  const tile = (label, value) => (
    <button key={label} type="button" onClick={() => navigate("/provider/bookings")} className="rounded-lg border bg-white p-3 text-left hover:bg-gray-50">
      <p className="text-xs text-gray-500">{label}</p><p className="text-xl font-bold">{value}</p>
    </button>
  );
  const socials = kit ? [["Instagram", kit.instagram, kit.followers_instagram], ["TikTok", kit.tiktok, kit.followers_tiktok], ["YouTube", kit.youtube, kit.followers_youtube]].filter(([, v]) => v) : [];

  return (
    <div className="rounded-xl border bg-white p-4 mb-6" data-testid="creator-dashboard-card">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold">Your content work</h2>
        <button type="button" onClick={() => navigate("/provider/media-kit")} className="text-sm text-purple-700 underline">Edit media kit</button>
      </div>
      {s ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {tile("New requests", s.requests)}
          {tile("To deliver", s.awaiting_work)}
          {tile("In client review", s.in_review)}
          {tile("Earned", `₦${Number(s.earned || 0).toLocaleString()}`)}
        </div>
      ) : failed ? (
        <p className="text-sm text-gray-500">Your request numbers could not load right now. They will appear here once you receive content requests.</p>
      ) : <p className="text-sm text-gray-500">Loading…</p>}
      <div className="mt-3 border-t pt-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Your links</p>
        {socials.length || kit?.website ? (
          <div className="flex flex-wrap gap-2">
            {socials.map(([name, v, f]) => (
              <a key={name} href={href(v)} target="_blank" rel="noreferrer" className="text-xs rounded-full border px-3 py-1 text-purple-700">{name}{f ? ` · ${fmt(f)}` : ""}</a>
            ))}
            {kit?.website && <a href={href(kit.website)} target="_blank" rel="noreferrer" className="text-xs rounded-full border px-3 py-1 text-purple-700">Website</a>}
          </div>
        ) : (
          <button type="button" onClick={() => navigate("/provider/media-kit")} className="text-sm text-purple-700 underline">Add your Instagram, YouTube or TikTok so clients can see your work</button>
        )}
      </div>
    </div>
  );
}
