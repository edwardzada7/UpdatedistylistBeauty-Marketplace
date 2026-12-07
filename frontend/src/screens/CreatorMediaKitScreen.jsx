import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import api from "@/services/api";

const EMPTY = { niche: "", instagram: "", tiktok: "", youtube: "", website: "", followers_instagram: "", followers_tiktok: "", followers_youtube: "", portfolio: "", equipment: "", turnaround_days: "7", max_active_projects: "5" };

/** A creator edits their media kit: niche, social links, followers, portfolio links, equipment. */
export default function CreatorMediaKitScreen() {
  const navigate = useNavigate();
  const [f, setF] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    api.get("/creator/profile").then((r) => {
      const p = r.data?.profile;
      if (!p) return;
      setF({
        niche: p.niche || "", instagram: p.instagram || "", tiktok: p.tiktok || "", youtube: p.youtube || "", website: p.website || "",
        followers_instagram: p.followers_instagram ?? "", followers_tiktok: p.followers_tiktok ?? "", followers_youtube: p.followers_youtube ?? "",
        portfolio: (p.portfolio_links || []).join("\n"), equipment: p.equipment || "",
        turnaround_days: String(p.turnaround_days ?? 7), max_active_projects: String(p.max_active_projects ?? 5),
      });
    }).catch(() => undefined);
  }, []);

  const num = (v) => (v === "" || v == null ? null : Math.max(0, parseInt(v, 10) || 0));
  const save = async () => {
    setSaving(true);
    try {
      await api.put("/creator/profile", {
        niche: f.niche || null, instagram: f.instagram || null, tiktok: f.tiktok || null, youtube: f.youtube || null, website: f.website || null,
        followers_instagram: num(f.followers_instagram), followers_tiktok: num(f.followers_tiktok), followers_youtube: num(f.followers_youtube),
        portfolio_links: f.portfolio.split(/\s+/).map((x) => x.trim()).filter(Boolean), equipment: f.equipment || null,
        turnaround_days: Math.min(90, Math.max(1, parseInt(f.turnaround_days, 10) || 7)),
        max_active_projects: Math.min(50, Math.max(1, parseInt(f.max_active_projects, 10) || 5)),
      });
      toast.success("Media kit saved");
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const field = (label, k, ph, type = "text") => (
    <div className="space-y-1"><Label>{label}</Label><Input type={type} value={f[k]} onChange={set(k)} placeholder={ph} /></div>
  );

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b"><div className="container mx-auto px-4 py-3 flex items-center gap-3"><Button variant="ghost" size="sm" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button><h1 className="text-xl font-bold">My media kit</h1></div></header>
      <div className="container mx-auto px-4 py-6 max-w-xl space-y-4">
        <p className="text-sm text-gray-600">This shows on your public profile so clients can judge your work before booking.</p>
        {field("Niche", "niche", "e.g. Beauty and lifestyle videos")}
        {field("Instagram link", "instagram", "https://instagram.com/yourname")}
        {field("Instagram followers", "followers_instagram", "0", "number")}
        {field("TikTok link", "tiktok", "https://tiktok.com/@yourname")}
        {field("TikTok followers", "followers_tiktok", "0", "number")}
        {field("YouTube link", "youtube", "https://youtube.com/@yourname")}
        {field("YouTube subscribers", "followers_youtube", "0", "number")}
        {field("Website", "website", "https://")}
        <div className="space-y-1"><Label>Portfolio links (one per line)</Label><Textarea rows={4} value={f.portfolio} onChange={set("portfolio")} placeholder="Links to your best work" /></div>
        {field("Equipment", "equipment", "e.g. Sony A7 IV, DJI gimbal, studio lights")}
        <div className="rounded-lg border bg-white p-3 space-y-3">
          <p className="font-semibold text-sm">Your workload</p>
          {field("Turnaround time for packages (days)", "turnaround_days", "7", "number")}
          <p className="text-xs text-gray-500">Videos, photos and editing do not block your calendar. Clients must choose a date at least this many days away.</p>
          {field("Most projects open at once", "max_active_projects", "5", "number")}
          <p className="text-xs text-gray-500">When you reach this number, new package bookings pause until you finish one. Event coverage is not affected.</p>
        </div>
        <Button className="w-full" onClick={save} disabled={saving}>{saving ? "Saving..." : "Save media kit"}</Button>
      </div>
    </div>
  );
}
