import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { workspaceAPI } from "@/services/api";
import { providerShopApi } from "@/services/providerShopApi";

const MAX = 12;

/** Business providers: photos of their shop, salon or office shown on the public profile. */
export default function ProviderWorkspaceScreen() {
  const navigate = useNavigate();
  const { userData } = useAuth();
  const authId = userData?.auth_id;
  const fileRef = useRef(null);
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userData?.id) return;
    workspaceAPI.list(userData.id).then((r) => setImages(r.data?.images || [])).catch(() => {}).finally(() => setLoading(false));
  }, [userData?.id]);

  const onPick = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, MAX - images.length);
    e.target.value = "";
    if (!files.length) return;
    setUploading(true);
    try {
      const urls = [];
      for (const f of files) urls.push(await providerShopApi.uploadImage(f, authId));
      setImages((prev) => [...prev, ...urls.map((url) => ({ url, caption: "" }))]);
    } catch (err) {
      toast.error(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await workspaceAPI.save(images);
      toast.success("Shop photos saved");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <div className="bg-white border-b px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-lg font-bold">Shop photos</h1>
      </div>
      <div className="max-w-2xl mx-auto p-4 space-y-4">
        <p className="text-sm text-gray-600">Show customers your shop, salon or office. These photos appear on your public profile under "Our space". Up to {MAX} photos.</p>
        {loading ? <Loader2 className="h-6 w-6 animate-spin mx-auto" /> : (
          <>
            <div className="grid grid-cols-2 gap-3">
              {images.map((im, i) => (
                <div key={i} className="bg-white rounded-xl border overflow-hidden">
                  <div className="relative">
                    <img src={im.url} alt="" className="h-32 w-full object-cover" />
                    <button type="button" onClick={() => setImages((p) => p.filter((_, k) => k !== i))} className="absolute top-1 right-1 bg-white/90 rounded-full p-1.5" aria-label="Remove photo"><Trash2 className="h-4 w-4 text-red-600" /></button>
                  </div>
                  <Input className="border-0 rounded-none text-xs" placeholder="Caption (optional)" maxLength={80} value={im.caption || ""}
                    onChange={(e) => setImages((p) => p.map((x, k) => (k === i ? { ...x, caption: e.target.value } : x)))} />
                </div>
              ))}
              {images.length < MAX && (
                <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="h-40 rounded-xl border-2 border-dashed flex flex-col items-center justify-center text-sm text-gray-500 bg-white" data-testid="workspace-add">
                  {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
                  {uploading ? "Uploading..." : "Add photos"}
                </button>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={onPick} />
            <Button className="w-full" onClick={save} disabled={saving} data-testid="workspace-save">{saving ? "Saving..." : "Save photos"}</Button>
          </>
        )}
      </div>
    </div>
  );
}
