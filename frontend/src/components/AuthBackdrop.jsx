import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@/utils/constants";

/** City photos (and any live "Sponsored" ads) fading behind the login / sign-up forms. Never clickable. */
const PHOTOS = [
  { src: "/bg/lagos-waterfront.jpg" },
  { src: "/bg/abuja-gate.jpg", position: "center 70%" },
  { src: "/bg/enugu-keke.jpg", position: "center 55%" },
  { src: "/bg/lagos-danfo.jpg" },
  { src: "/bg/enugu-market.jpg", position: "center 40%" },
  { src: "/bg/lagos-overpass.jpg", position: "center 60%" },
];
const SECONDS = 7;

export default function AuthBackdrop({ placement = "login" }) {
  const [slides, setSlides] = useState(PHOTOS);
  const [shown, setShown] = useState({ a: null, b: null, front: "a" });
  const [tag, setTag] = useState(null);
  const idx = useRef(0);
  const frontRef = useRef("a");

  // Mix live ads in between the photos (photos alone if there are none or the server is slow)
  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/ads/active?placement=${placement}`)
      .then((r) => (r.ok ? r.json() : { ads: [] }))
      .then((d) => {
        if (!alive || !d.ads?.length) return;
        const mixed = [];
        PHOTOS.forEach((p, i) => {
          mixed.push(p);
          const ad = d.ads[i % d.ads.length];
          if (i % 2 === 1 || PHOTOS.length < 3) mixed.push({ src: ad.image_url, ad });
        });
        setSlides(mixed);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [placement]);

  useEffect(() => {
    let stop = false;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = () => {
      const s = slides[idx.current % slides.length];
      idx.current += 1;
      const img = new Image();
      img.onload = () => {
        if (stop) return;
        const to = frontRef.current === "a" ? "b" : "a";
        frontRef.current = to;
        setShown((prev) => ({ ...prev, [to]: s, front: to }));
        setTag(s.ad ? s.ad.advertiser : null);
        if (s.ad) {
          fetch(`${API_BASE}/ads/${s.ad.id}/view`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ placement }) }).catch(() => {});
        }
      };
      img.onerror = () => {};
      img.src = s.src;
    };
    idx.current = 0;
    next();
    const t = reduced ? null : setInterval(next, SECONDS * 1000);
    return () => { stop = true; if (t) clearInterval(t); };
  }, [slides, placement]);

  const layer = (key) => {
    const s = shown[key];
    const on = shown.front === key && s;
    return (
      <div
        key={key}
        className="absolute inset-0 bg-cover transition-opacity duration-[2000ms] ease-in-out"
        style={{ backgroundImage: s ? `url("${s.src}")` : "none", backgroundPosition: s?.position || "center", opacity: on ? 1 : 0 }}
      />
    );
  };

  return (
    <div className="fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      {layer("a")}
      {layer("b")}
      <div className="absolute inset-0 bg-gradient-to-br from-purple-900/60 via-black/40 to-indigo-900/60" />
      {tag && (
        <span className="absolute right-3 bottom-3 text-xs text-white bg-black/60 rounded-full px-3 py-1">
          Sponsored · {tag}
        </span>
      )}
    </div>
  );
}
