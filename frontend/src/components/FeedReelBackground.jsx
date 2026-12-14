/** Feed background: static sky-blue to white gradient. Posts are wrapped in ReelFrame. */
export default function FeedReelBackground() {
  return <div aria-hidden className="fixed inset-0 -z-10" data-testid="feed-reel-bg" style={{ background: "linear-gradient(180deg,#87CEEB 0%,#CFEAFB 45%,#FFFFFF 100%)" }} />;
}
