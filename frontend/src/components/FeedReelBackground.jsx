/** Feed background: static light purple, pink and white gradient. Posts are wrapped in ReelFrame. */
export default function FeedReelBackground() {
  return <div aria-hidden className="fixed inset-0 -z-10" data-testid="feed-reel-bg" style={{ background: "linear-gradient(180deg,#F3E8FF 0%,#FCE7F3 50%,#FFFFFF 100%)" }} />;
}
