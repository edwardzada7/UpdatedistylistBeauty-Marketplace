const STYLES = {
  bronze: { emoji: "🥉", label: "Bronze", cls: "bg-orange-100 text-orange-800 border-orange-200" },
  silver: { emoji: "🥈", label: "Silver", cls: "bg-slate-100 text-slate-700 border-slate-300" },
  gold: { emoji: "🥇", label: "Gold", cls: "bg-yellow-100 text-yellow-800 border-yellow-300" },
  platinum: { emoji: "💎", label: "Top Provider", cls: "bg-cyan-100 text-cyan-800 border-cyan-300" },
};

/** Provider level pill (Bronze/Silver/Gold/Platinum). Renders nothing for no level. */
export default function LevelBadge({ level, size = "sm", className = "" }) {
  const s = STYLES[level];
  if (!s) return null;
  return (
    <span
      data-testid={`level-badge-${level}`}
      aria-label={`${s.label} provider`}
      className={`inline-flex items-center gap-1 rounded-full border font-semibold align-middle ${s.cls} ${size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-xs"} ${className}`}
    >
      <span>{s.emoji}</span>{s.label}
    </span>
  );
}
