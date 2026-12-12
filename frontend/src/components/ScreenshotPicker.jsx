import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/contexts/AuthContext";

const MAX = 4;
const MAX_BYTES = 8 * 1024 * 1024;

// Attach up to 4 screenshots. Files go to the `media` bucket under the signed-in user's folder; `urls` holds the public links.
export default function ScreenshotPicker({ urls, setUrls }) {
  const { user, userData } = useAuth();
  const authId = userData?.auth_id || user?.id;
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  if (!authId) return <p className="text-xs text-gray-500">Sign in to attach screenshots.</p>;

  const onFiles = async (event) => {
    const files = Array.from(event.target.files || []).slice(0, MAX - urls.length);
    event.target.value = "";
    if (!files.length) return;
    setBusy(true);
    try {
      const added = [];
      for (const file of files) {
        if (!file.type.startsWith("image/")) { toast.error("Please choose image files only"); continue; }
        if (file.size > MAX_BYTES) { toast.error("An image is too large (max 8MB)"); continue; }
        const ext = (file.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        const path = `${authId}/screenshots/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw new Error(error.message || "Upload failed");
        added.push(supabase.storage.from("media").getPublicUrl(path).data.publicUrl);
      }
      if (added.length) setUrls((prev) => [...prev, ...added]);
    } catch (e) {
      toast.error(e?.message || "Could not upload the screenshot");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="screenshot-picker">
      <p className="text-sm font-medium mb-1">Screenshots (optional)</p>
      <div className="flex flex-wrap gap-2">
        {urls.map((url) => (
          <div key={url} className="relative h-20 w-20 rounded-lg overflow-hidden border">
            <img src={url} alt="Screenshot" className="h-full w-full object-cover" />
            <button type="button" onClick={() => setUrls((prev) => prev.filter((u) => u !== url))} className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full p-0.5" aria-label="Remove screenshot"><X className="h-3 w-3" /></button>
          </div>
        ))}
        {urls.length < MAX && (
          <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="h-20 w-20 rounded-lg border-2 border-dashed flex flex-col items-center justify-center text-xs text-gray-500">
            <ImagePlus className="h-5 w-5" />{busy ? "Uploading..." : "Add"}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={onFiles} />
    </div>
  );
}
