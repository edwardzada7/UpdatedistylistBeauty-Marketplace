import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabaseClient";
import { profileExtrasAPI } from "@/services/api";

const MAX_BYTES = 8 * 1024 * 1024;

/** Shrinks big phone photos to a 1200px JPEG so uploads and profile pages stay fast. */
const shrink = (file) =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => resolve(b || file), "image/jpeg", 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });

/** Provider settings card: portfolio photos (separate from the feed) and whether the map shows on the public profile. */
export default function PublicProfileCard() {
  const { userData } = useAuth();
  const authId = userData?.auth_id;
  const inputRef = useRef(null);
  const [photos, setPhotos] = useState([]);
  const [max, setMax] = useState(8);
  const [showLocation, setShowLocation] = useState(null); // null = default
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!authId) return;
    try {
      const [ex, prefs] = await Promise.all([profileExtrasAPI.forProvider(authId), profileExtrasAPI.getPrefs()]);
      setPhotos(ex.data?.work_photos || []);
      setMax(ex.data?.max_photos || 8);
      const stored = prefs.data?.show_location;
      setShowLocation(stored === null || stored === undefined ? (ex.data?.location ? true : null) : stored);
    } catch { /* section simply stays empty */ }
  }, [authId]);
  useEffect(() => { load(); }, [load]);

  const onPick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length || !authId) return;
    const room = max - photos.length;
    if (room <= 0) return toast.error(`You can show up to ${max} photos. Remove one first.`);
    setBusy(true);
    try {
      for (const file of files.slice(0, room)) {
        if (!file.type.startsWith("image/")) { toast.error("Please choose image files"); continue; }
        if (file.size > MAX_BYTES) { toast.error("An image is too large (max 8MB)"); continue; }
        const blob = await shrink(file);
        const path = `${authId}/work/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error } = await supabase.storage.from("media").upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (error) throw new Error(error.message || "Upload failed");
        const url = supabase.storage.from("media").getPublicUrl(path).data.publicUrl;
        await profileExtrasAPI.addPhoto(url);
      }
      if (files.length > room) toast.info(`Only ${room} more photo${room === 1 ? "" : "s"} fit. The rest were skipped.`);
      await load();
    } catch (err) {
      toast.error("Could not upload photo", { description: err?.response?.data?.detail || err?.message });
    } finally { setBusy(false); }
  };

  const remove = async (id) => {
    try { await profileExtrasAPI.deletePhoto(id); setPhotos((p) => p.filter((x) => x.id !== id)); }
    catch { toast.error("Could not remove the photo"); }
  };

  const toggleLocation = async (next) => {
    const prev = showLocation;
    setShowLocation(next);
    try { await profileExtrasAPI.setPrefs({ show_location: next }); toast.success(next ? "Your location shows on your profile" : "Your location is hidden"); }
    catch { setShowLocation(prev); toast.error("Could not save this setting"); }
  };

  return (
    <Card data-testid="public-profile-card">
      <CardHeader><CardTitle className="text-lg">Portfolio and location</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="text-sm text-gray-600 mb-2">Show your best work on your profile ({photos.length}/{max}). These are separate from your feed posts.</p>
          <div className="grid grid-cols-4 gap-2">
            {photos.map((p) => (
              <div key={p.id} className="relative aspect-square rounded-lg overflow-hidden bg-gray-100">
                <img src={p.url} alt="Work" className="absolute inset-0 w-full h-full object-cover" />
                <button type="button" onClick={() => remove(p.id)} aria-label="Remove photo" className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-1" data-testid={`remove-work-photo-${p.id}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={onPick} data-testid="work-photo-input" />
          <Button type="button" variant="outline" size="sm" className="mt-3" disabled={busy || photos.length >= max} onClick={() => inputRef.current?.click()}>
            <Camera className="h-4 w-4 mr-1" />{busy ? "Uploading..." : "Add photos"}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 border-t pt-4">
          <p className="text-sm text-gray-600">Show my location (map and address) on my profile. Turn this off if you work from home.</p>
          <Switch checked={showLocation === true} onCheckedChange={toggleLocation} aria-label="Show my location on my profile" />
        </div>
      </CardContent>
    </Card>
  );
}
