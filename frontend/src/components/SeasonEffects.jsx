import { useMemo } from "react";
import { useSeasonTheme } from "@/contexts/SeasonThemeContext";

const GLYPHS = {
  snow: ["❄", "❅", "❆"],
  hearts: ["💖", "💕", "❤"],
  confetti: ["🎉", "✨", "🎊"],
  stars: ["✨", "🌙", "⭐"],
  clouds: ["☁️", "☁️", "⛅"],
};

/** Light falling decorations. Off for reduced-motion users or when the user turns effects off. */
export default function SeasonEffects() {
  const { theme, effectsOn } = useSeasonTheme();
  const reduce = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const items = useMemo(() => {
    const glyphs = GLYPHS[theme?.effect] || [];
    if (!glyphs.length) return [];
    return Array.from({ length: 10 }, (_, i) => ({
      id: i,
      g: glyphs[i % glyphs.length],
      left: (i * 97) % 100,
      top: 4 + ((i * 17) % 70),
      size: 12 + ((i * 7) % 10),
      dur: 12 + ((i * 3) % 9),
      delay: -((i * 5) % 12),
    }));
  }, [theme]);

  if (!theme || !effectsOn || reduce || !items.length) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[5] overflow-hidden" data-testid="season-effects">
      <style>{`@keyframes season-drift{0%{transform:translateX(-20vw);opacity:0}10%{opacity:.7}90%{opacity:.7}100%{transform:translateX(120vw);opacity:0}}@keyframes season-fall{0%{transform:translateY(-8vh) rotate(0deg);opacity:0}10%{opacity:.8}100%{transform:translateY(108vh) rotate(360deg);opacity:0}}`}</style>
      {items.map((it) => (
        <span
          key={it.id}
          style={theme?.effect === "clouds"
            ? { position: "absolute", top: `${it.top}%`, left: 0, fontSize: it.size + 14, animation: `season-drift ${it.dur * 4}s linear ${it.delay * 4}s infinite`, opacity: 0.7 }
            : { position: "absolute", top: 0, left: `${it.left}%`, fontSize: it.size, animation: `season-fall ${it.dur}s linear ${it.delay}s infinite`, opacity: 0.7 }}
        >
          {it.g}
        </span>
      ))}
    </div>
  );
}
