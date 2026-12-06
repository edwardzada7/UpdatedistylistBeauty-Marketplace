import { useEffect, useState } from "react";
import api from "@/services/api";

const fmt = (n) => (n == null ? null : n >= 1000000 ? `${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
const href = (v) => (/^https?:\/\//.test(v) ? v : `https://${v}`);

/** Public media kit on a creator's profile. Renders nothing if they have not filled it in. */
export default function CreatorKitCard({ authId }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    if (!authId) return;
    api.get(`/creator/profile/${authId}`).then((r) => setP(r.data?.profile || null)).catch(() => setP(null));
  }, [authId]);
  if (!p) return null;
  const socials = [["Instagram", p.instagram, p.followers_instagram], ["TikTok", p.tiktok, p.followers_tiktok], ["YouTube", p.youtube, p.followers_youtube]].filter(([, v]) => v);
  const links = p.portfolio_links || [];
  if (!p.niche && !socials.length && !links.length && !p.website) return null;
  return (
    <div className="rounded-xl border bg-white p-4 mb-4" data-testid="creator-kit">
      <p className="font-semibold mb-2">Media kit</p>
      {p.niche && <p className="text-sm mb-2">Niche: <b>{p.niche}</b></p>}
      <div className="flex flex-wrap gap-2 mb-2">
        {socials.map(([name, v, f]) => (
          <a key={name} href={href(v)} target="_blank" rel="noreferrer" className="text-xs rounded-full border px-3 py-1 text-purple-700">{name}{f ? ` · ${fmt(f)} followers` : ""}</a>
        ))}
        {p.website && <a href={href(p.website)} target="_blank" rel="noreferrer" className="text-xs rounded-full border px-3 py-1 text-purple-700">Website</a>}
      </div>
      {links.length > 0 && (
        <div className="text-sm"><p className="text-gray-500 mb-1">Portfolio</p>{links.map((l) => <p key={l}><a className="text-purple-700 underline break-all" href={l} target="_blank" rel="noreferrer">{l}</a></p>)}</div>
      )}
      {p.equipment && <p className="text-sm text-gray-600 mt-2">Equipment: {p.equipment}</p>}
    </div>
  );
}
