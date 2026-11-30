import { useEffect, useState } from "react";
import { Clock, MapPin, Images, X, Navigation } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { profileExtrasAPI } from "@/services/api";

const t12 = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

/** Public provider profile sections: work photos, opening times, map. Loads everything in one call. */
export default function ProfileExtras({ providerAuthId }) {
  const [data, setData] = useState(null);
  const [zoom, setZoom] = useState(null);

  useEffect(() => {
    if (!providerAuthId) return;
    profileExtrasAPI.forProvider(providerAuthId).then((r) => setData(r.data)).catch(() => setData(null));
  }, [providerAuthId]);

  if (!data) return null;
  const { work_photos: photos = [], hours = [], open_now: openNow, location } = data;
  const anyHours = hours.some((h) => h.open);
  const todayIdx = (new Date().getDay() + 6) % 7; // hours list starts on Monday

  return (
    <>
      {photos.length > 0 && (
        <Card data-testid="work-photos-section">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Images className="h-5 w-5 text-pink-500" />Portfolio
              <Badge variant="secondary" className="ml-1">{photos.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {photos.map((p) => (
                <button key={p.id} type="button" onClick={() => setZoom(p)} className="relative aspect-square rounded-lg overflow-hidden bg-gray-100 hover:opacity-90" data-testid={`work-photo-${p.id}`}>
                  <img src={p.url} alt={p.caption || "Work photo"} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {anyHours && (
        <Card data-testid="opening-times">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Clock className="h-5 w-5 text-purple-600" />Opening times
              {openNow === true && <Badge className="ml-1 bg-green-100 text-green-800 border-green-200" variant="outline">Open now</Badge>}
              {openNow === false && <Badge className="ml-1 bg-gray-100 text-gray-600" variant="outline">Closed now</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {hours.map((h, i) => (
                <li key={h.day} className={`flex items-center justify-between text-sm ${i === todayIdx ? "font-semibold" : ""}`}>
                  <span className="flex items-center gap-2">
                    <span className={`h-3 w-3 rounded-full ${h.open ? "bg-green-500" : "bg-gray-300"}`} />
                    <span className={h.open ? "" : "text-gray-400"}>{h.name}</span>
                  </span>
                  <span className={h.open ? "" : "text-gray-400"}>{h.open ? `${t12(h.start)} - ${t12(h.end)}` : "Closed"}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {location && (
        <Card data-testid="provider-map">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2"><MapPin className="h-5 w-5 text-red-500" />Location</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-xl overflow-hidden border h-56 bg-gray-100">
              <iframe
                title="Map"
                loading="lazy"
                className="w-full h-full border-0"
                src={`https://www.openstreetmap.org/export/embed.html?bbox=${location.longitude - 0.006}%2C${location.latitude - 0.004}%2C${location.longitude + 0.006}%2C${location.latitude + 0.004}&layer=mapnik&marker=${location.latitude}%2C${location.longitude}`}
              />
            </div>
            {location.address && <p className="text-sm text-gray-700">{location.address}</p>}
            <Button variant="outline" asChild>
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${location.latitude},${location.longitude}`} target="_blank" rel="noopener noreferrer" data-testid="get-directions">
                <Navigation className="h-4 w-4 mr-2" />Get directions
              </a>
            </Button>
          </CardContent>
        </Card>
      )}

      {zoom && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={() => setZoom(null)} role="dialog" aria-label="Photo">
          <button type="button" className="absolute top-4 right-4 text-white" onClick={() => setZoom(null)} aria-label="Close"><X className="h-7 w-7" /></button>
          <div className="max-w-3xl w-full" onClick={(e) => e.stopPropagation()}>
            <img src={zoom.url} alt={zoom.caption || "Work photo"} className="w-full max-h-[80vh] object-contain rounded-lg" />
            {zoom.caption && <p className="text-white text-center mt-2 text-sm">{zoom.caption}</p>}
          </div>
        </div>
      )}
    </>
  );
}
