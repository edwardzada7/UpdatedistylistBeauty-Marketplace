import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Film, Image as ImageIcon, Trash2 } from "lucide-react";
import { adminBackgroundsAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const TABS = [["landing", "Landing page"], ["login", "Mobile login"], ["signup", "Mobile sign up"]];
const MAX_VIDEO_MB = 10;
const MAX_VIDEO_SECONDS = 20;

const errText = (e, fallback) => {
  const d = e?.response?.data?.detail;
  return typeof d === "string" ? d : d?.[0]?.msg || fallback;
};

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1]);
  r.onerror = () => reject(new Error("Could not read that file"));
  r.readAsDataURL(blob);
});

/** Shrinks a photo to at most 1600px wide and re-saves it as a JPEG. */
const prepareImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL("image/jpeg", 0.8).split(",")[1]);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that image")); };
  img.src = url;
});

/** Reads a video's length and grabs a cover picture from its first moments. */
const inspectVideo = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "metadata";
  v.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that video")); };
  v.onloadedmetadata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
  v.onseeked = () => {
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    const duration = v.duration;
    URL.revokeObjectURL(url);
    resolve({ duration, poster: c.toDataURL("image/jpeg", 0.8).split(",")[1] });
  };
  v.src = url;
});

/** Admin: change the pictures and short videos behind the landing page and the app login / sign-up screens. */
export default function AdminBackgrounds({ adminKey }) {
  const [tab, setTab] = useState("landing");
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [placeName, setPlaceName] = useState("");
  const fileRef = useRef(null);

  const load = useCallback(() => {
    if (!adminKey) return;
    adminBackgroundsAPI.list(adminKey).then((r) => { setItems(r.data.items || []); setErr(""); }).catch((e) => setErr(errText(e, "Could not load backgrounds (has phase76_site_backgrounds.sql been run?)")));
  }, [adminKey]);
  useEffect(load, [load]);

  const mine = items.filter((i) => i.placement === tab);

  const add = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const isVideo = file.type.startsWith("video/");
      if (isVideo) {
        if (!["video/mp4", "video/webm"].includes(file.type)) throw new Error("Use an MP4 or WebM video");
        if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`Video is over ${MAX_VIDEO_MB} MB. Shorten or compress it first.`);
        const { duration, poster } = await inspectVideo(file);
        if (duration > MAX_VIDEO_SECONDS) throw new Error(`Video is ${Math.round(duration)}s. Keep it under ${MAX_VIDEO_SECONDS} seconds (10-15 is best).`);
        const vid = await adminBackgroundsAPI.upload(adminKey, await toBase64(file), file.type);
        const pic = await adminBackgroundsAPI.upload(adminKey, poster, "image/jpeg");
        await adminBackgroundsAPI.create(adminKey, { placement: tab, kind: "video", url: vid.data.url, poster_url: pic.data.url, place_name: placeName, seconds: Math.max(3, Math.min(30, Math.round(duration))) });
      } else {
        const up = await adminBackgroundsAPI.upload(adminKey, await prepareImage(file), "image/jpeg");
        await adminBackgroundsAPI.create(adminKey, { placement: tab, kind: "image", url: up.data.url, place_name: placeName, seconds: 6 });
      }
      setPlaceName("");
      toast.success("Added");
      load();
    } catch (ex) {
      toast.error(errText(ex, ex.message || "Upload failed"));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const patch = async (id, body) => {
    try { await adminBackgroundsAPI.update(adminKey, id, body); load(); } catch (ex) { toast.error(errText(ex, "Could not save")); }
  };
  const remove = async (it) => {
    if (!window.confirm("Delete this background?")) return;
    try { await adminBackgroundsAPI.remove(adminKey, it.id); load(); } catch (ex) { toast.error(errText(ex, "Could not delete")); }
  };
  const move = async (idx, dir) => {
    const ids = mine.map((m) => m.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    try { await adminBackgroundsAPI.reorder(adminKey, tab, ids); load(); } catch (ex) { toast.error(errText(ex, "Could not reorder")); }
  };

  return (
    <section className="bg-white rounded-xl border p-4 mb-6" data-testid="admin-backgrounds">
      <h2 className="text-lg font-bold">Backgrounds</h2>
      <p className="text-sm text-gray-600 mb-3">Photos and short videos shown behind the landing page and the mobile login / sign-up screens. Changes appear within a minute, no app update needed. If a place has none, the built-in photos are used.</p>
      <div className="flex gap-2 mb-3 flex-wrap">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === k ? "bg-purple-600 text-white" : "bg-gray-100 text-gray-700"}`}>{label} ({items.filter((i) => i.placement === k).length})</button>
        ))}
      </div>
      {err && <p className="text-sm text-red-600 mb-2">{err}</p>}

      <div className="rounded-lg border border-dashed p-3 mb-4 bg-gray-50">
        <div className="flex flex-wrap items-end gap-3">
          <div className="grow min-w-[160px]">
            <label className="text-xs text-gray-500">City or place name (optional)</label>
            <Input value={placeName} onChange={(e) => setPlaceName(e.target.value)} placeholder="e.g. Lagos" maxLength={40} />
          </div>
          <div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" className="hidden" onChange={add} data-testid="bg-file" />
            <Button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? "Uploading..." : "Add image or video"}</Button>
          </div>
        </div>
        <p className="text-xs text-gray-500 mt-2">Images: JPG, PNG or WebP (resized for you). Videos: MP4 or WebM, up to {MAX_VIDEO_MB} MB and {MAX_VIDEO_SECONDS} seconds. Short (10-15 s), silent, landscape videos work best. They play muted and loop; a cover picture is made for you.</p>
      </div>

      {mine.length === 0 ? (
        <p className="text-sm text-gray-500">Nothing here yet, so the built-in photos are showing.</p>
      ) : (
        <ul className="space-y-2">
          {mine.map((it, idx) => (
            <li key={it.id} className={`flex flex-wrap items-center gap-3 rounded-lg border p-2 ${it.active ? "" : "opacity-60"}`} data-testid="bg-row">
              <img src={it.kind === "video" ? it.poster_url : it.url} alt="" className="h-16 w-28 rounded object-cover bg-gray-200" />
              <div className="min-w-[110px]">
                <p className="flex items-center gap-1 text-sm font-semibold">{it.kind === "video" ? <Film className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}{it.place_name || (it.kind === "video" ? "Video" : "Image")}</p>
                <p className="text-xs text-gray-500">{it.active ? "Showing" : "Hidden"}</p>
              </div>
              <label className="text-xs text-gray-500 flex items-center gap-1">Seconds
                <input type="number" min={3} max={30} defaultValue={it.seconds} onBlur={(e) => { const v = Number(e.target.value); if (v && v !== it.seconds) patch(it.id, { seconds: v }); }} className="w-16 rounded border px-1 py-0.5 text-sm" />
              </label>
              <div className="ml-auto flex items-center gap-1">
                <Button type="button" size="sm" variant="outline" onClick={() => move(idx, -1)} disabled={idx === 0} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" size="sm" variant="outline" onClick={() => move(idx, 1)} disabled={idx === mine.length - 1} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                <Button type="button" size="sm" variant="outline" onClick={() => patch(it.id, { active: !it.active })}>{it.active ? "Hide" : "Show"}</Button>
                <Button type="button" size="sm" variant="outline" className="text-red-600" onClick={() => remove(it)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
