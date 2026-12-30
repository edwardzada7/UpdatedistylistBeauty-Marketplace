import { useState } from "react";
import Mascot from "@/components/Mascot";
import { SERVICE_CATALOG } from "@/utils/constants";

// Until a service has its own mascot picture (public/service-art/<service>.webp) the category's mascot expression is used.
const CATEGORY_EXPRESSION = {
  "beauty-grooming": "beauty",
  "body-aesthetics": "beauty",
  "wellness-care": "waiting",
  "fashion-bridal": "shopping",
  "events-entertainment": "celebrate",
  "content-creators": "wave",
  "classes-learning": "wave",
};

function expressionFor(slug) {
  for (const [catId, cat] of Object.entries(SERVICE_CATALOG)) {
    if (cat.services && cat.services[slug]) return CATEGORY_EXPRESSION[catId] || "wave";
  }
  return "wave";
}

/** Picture for a service with no photo: its mascot illustration, or the category mascot until that one exists. */
export default function ServiceArt({ slug, expression, size = 84, className = "" }) {
  const [missing, setMissing] = useState(!slug);
  if (!missing && slug) {
    return <img src={`/service-art/${encodeURIComponent(slug)}.webp`} alt="" height={size} style={{ height: size, width: "auto", maxWidth: "100%", objectFit: "contain" }} className={className} loading="lazy" onError={() => setMissing(true)} />;
  }
  return <Mascot expression={expression || expressionFor(slug)} size={size} className={className} />;
}
