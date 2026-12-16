import { Children, useEffect, useRef } from "react";
import { createReelPager } from "@/utils/reelPagerEngine";

/** Film-strip pager: frames are 90% wide so the next one peeks in. Swipe, flick, tap the left/right edge, or use arrow keys. */
export default function ReelPager({ children, index, onIndexChange }) {
  const viewRef = useRef(null);
  const trackRef = useRef(null);
  const engine = useRef(null);
  const cb = useRef(onIndexChange);
  cb.current = onIndexChange;
  const count = Children.count(children);

  useEffect(() => {
    engine.current = createReelPager({ view: viewRef.current, track: trackRef.current, onIndex: (i) => cb.current && cb.current(i) });
    return () => engine.current && engine.current.destroy();
  }, []);
  useEffect(() => { engine.current && engine.current.sync(index); }, [index]);
  useEffect(() => { engine.current && engine.current.measure(); }, [count]);

  return (
    <div ref={viewRef} data-reel-pager className="overflow-x-hidden select-none" style={{ touchAction: "pan-y" }}>
      <div ref={trackRef} className="flex items-start will-change-transform">
        {Children.map(children, (c, i) => (
          <div data-frame={i} className="shrink-0" style={{ width: "90%", marginRight: 8 }}>{c}</div>
        ))}
      </div>
    </div>
  );
}
