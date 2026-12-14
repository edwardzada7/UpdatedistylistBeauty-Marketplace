const HOLES = "repeating-linear-gradient(to bottom, transparent 0 8px, rgba(135,206,235,0.9) 8px 24px, transparent 24px 34px)";

/** Film-reel frame (sprocket holes down both sides) wrapped around a feed post. Static; scrolls with the post. */
export default function ReelFrame({ children }) {
  return (
    <div className="relative rounded-xl bg-white/80 py-2 shadow-sm ring-1 ring-sky-200" data-testid="reel-frame">
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1 w-2.5 rounded-sm" style={{ backgroundImage: HOLES }} />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-1 w-2.5 rounded-sm" style={{ backgroundImage: HOLES }} />
      <div className="mx-5">{children}</div>
    </div>
  );
}
