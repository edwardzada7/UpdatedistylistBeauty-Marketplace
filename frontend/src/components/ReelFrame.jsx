const HOLES = "repeating-linear-gradient(to right, transparent 0 8px, rgba(192,132,252,0.55) 8px 24px, transparent 24px 34px)";

/** Film-reel frame (sprocket holes along the top and bottom edges) wrapped around one feed post. The feed is a strip of these frames you swipe sideways. */
export default function ReelFrame({ children }) {
  return (
    <div className="relative rounded-xl bg-white/90 px-1.5 py-5 shadow-sm ring-1 ring-purple-200" data-testid="reel-frame">
      <span aria-hidden className="pointer-events-none absolute inset-x-2 top-1.5 h-2 rounded-sm" style={{ backgroundImage: HOLES }} />
      <span aria-hidden className="pointer-events-none absolute inset-x-2 bottom-1.5 h-2 rounded-sm" style={{ backgroundImage: HOLES }} />
      <div className="mx-0.5">{children}</div>
    </div>
  );
}
