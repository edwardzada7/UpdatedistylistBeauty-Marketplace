import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { locationApi } from "@/services/locationApi";

let areaCache = null;

/** Drops Google plus codes ("CHM9+JF8, Lekki" becomes "Lekki") so a saved GPS address reads like a place. */
export const cleanAddress = (addr) => {
  const a = String(addr || "").trim();
  return a.replace(/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,}\s*,?\s*/i, "").trim() || a;
};

/** Shows where the user is (area, city) and opens Profile to change it. Highlights when nothing is set. */
export default function LocationChip({ areaId, address = "", className = "", tone = "dark" }) {
  const navigate = useNavigate();
  const [areas, setAreas] = useState(areaCache || []);

  useEffect(() => {
    if (areaCache) return undefined;
    let cancelled = false;
    locationApi
      .areas()
      .then((r) => {
        areaCache = r.data?.areas || [];
        if (!cancelled) setAreas(areaCache);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const area = areaId ? areas.find((a) => String(a.id) === String(areaId)) : null;
  // Same rule as the mobile app: the latest saved location wins (picking an area or detecting GPS both save the address).
  const clean = cleanAddress(address);
  const short = clean ? clean.split(",").slice(0, 2).join(",").trim() : "";
  const set = Boolean(areaId || short);
  const label = short || (area ? `${area.name}, ${area.city}` : areaId ? "Your location" : "Set your location");
  const palette = !set
    ? "bg-amber-100 text-amber-900 border-amber-300"
    : tone === "light"
    ? "bg-white/20 text-white border-white/30"
    : "bg-white text-gray-800 border-gray-200";

  return (
    <button
      type="button"
      onClick={() => navigate("/profile")}
      data-testid="location-chip"
      aria-label="Change your location"
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${palette} ${className}`}
    >
      <MapPin className="h-3.5 w-3.5" />
      <span className="truncate max-w-[200px]">{label}</span>
    </button>
  );
}
