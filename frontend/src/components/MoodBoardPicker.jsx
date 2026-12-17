import { useRef, useState } from "react";
import { ImagePlus, Video, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/contexts/AuthContext";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;

/**
 * Mood board: photos (and one short video) the customer attaches to a custom request, or sample photos a provider attaches to an offer.
 * `items` is [{url, kind: 'image'|'video'}]. Files go to the `media` bucket under the signed-in user's folder.
 */
export default function MoodBoardPicker({ items, setItems, maxPhotos = 8, allowVideo = true, label = "Mood board (optional)", hint }) {
  const { user, userData } = useAuth();
  const authId = userData?.auth_id || user?.id;
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const photos = items.filter((i) => i.kind !== "video");
  const videos = items.filter((i) => i.kind === "video");

  if (!authId) return <p className="text-xs text-gray-500">Sign in to attach photos.</p>;

  const onFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    setBusy(true);
    try {
      const added = [];
      let photoCount = photos.length;
      let videoCount = videos.length;
      for (const file of files) {
        const isVideo = file.type.startsWith("video/");
        const isImage = file.type.startsWith("image/");
        if (!isVideo && !isImage) { toast.error("Please choose photos or a video"); continue; }
        if (isVideo && (!allowVideo || videoCount >= 1)) { toast.error(allowVideo ? "You can add one video" : "Videos are not needed here"); continue; }
        if (isImage && photoCount >= maxPhotos) { toast.error(`You can add up to ${maxPhotos} photos`); continue; }
        if (file.size > (isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) { toast.error(isVideo ? "The video is too large (max 30MB)" : "A photo is too large (max 8MB)"); continue; }
        const ext = (file.name?.split(".").pop() || (isVideo ? "mp4" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "") || (isVideo ? "mp4" : "jpg");
        const path = `${authId}/requests/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw new Error(error.message || "Upload failed");
        added.push({ url: supabase.storage.from("media").getPublicUrl(path).data.publicUrl, kind: isVideo ? "video" : "image" });
        if (isVideo) videoCount += 1; else photoCount += 1;
      }
      if (added.length) setItems((prev) => [...prev, ...added]);
    } catch (e) {
      toast.error(e?.message || "Could not upload the file");
    } finally {
      setBusy(false);
    }
  };

  const full = photos.length >= maxPhotos && (!allowVideo || videos.length >= 1);
  return (
    <div data-testid="mood-board-picker">
      <p className="text-sm font-medium mb-1">{label}</p>
      {hint && <p className="text-xs text-gray-500 mb-2">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {items.map((it) => (
          <div key={it.url} className="relative h-20 w-20 rounded-lg overflow-hidden border bg-gray-100">
            {it.kind === "video" ? <video src={it.url} className="h-full w-full object-cover" muted /> : <img src={it.url} alt="Attachment" className="h-full w-full object-cover" />}
            {it.kind === "video" && <Video className="absolute bottom-1 left-1 h-4 w-4 text-white drop-shadow" />}
            <button type="button" onClick={() => setItems((prev) => prev.filter((x) => x.url !== it.url))} className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full p-0.5" aria-label="Remove attachment"><X className="h-3 w-3" /></button>
          </div>
        ))}
        {!full && (
          <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="h-20 w-20 rounded-lg border-2 border-dashed flex flex-col items-center justify-center text-xs text-gray-500 hover:bg-gray-50" data-testid="mood-board-add">
            <ImagePlus className="h-5 w-5" />{busy ? "Uploading..." : "Add"}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept={allowVideo ? "image/*,video/*" : "image/*"} multiple className="hidden" onChange={onFiles} />
    </div>
  );
}
