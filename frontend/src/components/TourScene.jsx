import React from "react";
import { TOUR_COLORS, TOUR_SCENES } from "@/content/tourContent";

const col = (c) => (c === "none" || !c ? "none" : TOUR_COLORS[c] || c);

export default function TourScene({ scene, className = "" }) {
  const shapes = TOUR_SCENES[scene] || TOUR_SCENES.welcome;
  return (
    <svg viewBox="0 0 200 140" className={className} role="img" aria-hidden="true">
      {shapes.map((s, i) => {
        const common = { key: i, fill: col(s.f), stroke: s.s ? col(s.s) : undefined, strokeWidth: s.sw, strokeLinecap: "round", strokeLinejoin: "round" };
        if (s.t === "rect") return <rect {...common} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} />;
        if (s.t === "circle") return <circle {...common} cx={s.cx} cy={s.cy} r={s.r} />;
        return <path {...common} d={s.d} />;
      })}
    </svg>
  );
}
