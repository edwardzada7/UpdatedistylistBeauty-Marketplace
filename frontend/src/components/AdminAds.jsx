import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { adminAdsAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const EMPTY = { title: "", advertiser: "", image_url: "", link_url: "", placements: ["landing"], starts_on: "", ends_on: "", priority: 0, active: true };
const PLACES = [["landing", "Landing page (clickable)"], ["login", "Login (label only)"], ["signup", "Sign up (label only)"]];
const STATE_STYLE = { live: "bg-green-100 text-green-800", scheduled: "bg-blue-100 text-blue-800", ended: "bg-gray-200 text-gray-700", paused: "bg-yellow-100 text-yellow-800" };

const errText = (e, fallback) => {
  const d = e?.response?.data?.detail;
  return typeof d === "string" ? d : d?.[0]?.msg || fallback;
};

/** Shrinks a chosen photo to at most 1600px wide and re-saves it as a JPEG (keeps uploads small and fast). */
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

/** Admin: create, edit, pause and delete ads, see views / clicks, download a report. */
export default function AdminAds({ adminKey }) {
  const [ads, setAds] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef(null);

  const load = useCallback(() => {
    if (!adminKey) return;
    adminAdsAPI.list(adminKey).then((r) => { setAds(r.data.ads || []); setErr(""); }).catch((e) => setErr(errText(e, "Could not load ads")));
  }, [adminKey]);
  useEffect(load, [load]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const togglePlace = (p) => set("placements", form.placements.includes(p) ? form.placements.filter((x) => x !== p) : [...form.placements, p]);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const b64 = await prepareImage(file);
      const r = await adminAdsAPI.upload(adminKey, b64, "image/jpeg");
      set("image_url", r.data.url);
      toast.success("Image uploaded");
    } catch (ex) { toast.error(errText(ex, ex.message || "Upload failed")); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const save = async () => {
    setBusy(true);
    const body = { ...form, priority: Number(form.priority) || 0, link_url: form.link_url.trim() || null, starts_on: form.starts_on || null, ends_on: form.ends_on || null };
    try {
      if (editing) await adminAdsAPI.update(adminKey, editing, body); else await adminAdsAPI.create(adminKey, body);
      toast.success(editing ? "Ad updated" : "Ad created");
      setForm(EMPTY); setEditing(null); load();
    } catch (ex) { toast.error(errText(ex, "Could not save")); } finally { setBusy(false); }
  };

  const edit = (a) => {
    setEditing(a.id);
    setForm({ title: a.title, advertiser: a.advertiser, image_url: a.image_url, link_url: a.link_url || "", placements: a.placements || [], starts_on: a.starts_on || "", ends_on: a.ends_on || "", priority: a.priority || 0, active: a.active });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const toggle = async (a) => {
    try {
      await adminAdsAPI.update(adminKey, a.id, { ...a, link_url: a.link_url || null, active: !a.active });
      load();
    } catch (ex) { toast.error(errText(ex, "Could not update")); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.title}" and its numbers? This cannot be undone.`)) return;
    try { await adminAdsAPI.remove(adminKey, a.id); load(); } catch (ex) { toast.error(errText(ex, "Could not delete")); }
  };
  const report = async () => {
    try {
      const r = await adminAdsAPI.report(adminKey);
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url; a.download = "istylist-ads-report.csv"; a.click();
      URL.revokeObjectURL(url);
    } catch (ex) { toast.error(errText(ex, "Could not download")); }
  };

  return (
    <div className="mb-6 rounded-xl border bg-white p-4" data-testid="admin-ads">
      <div className="flex items-center justify-between mb-1">
        <h2 className="font-semibold">Advertising</h2>
        <Button size="sm" variant="outline" onClick={report}>Download report (CSV)</Button>
      </div>
      <p className="text-xs text-gray-600 mb-3">Ads fade in between the city photos. Only the landing page ad can be clicked. Login and sign-up show a small "Sponsored" label. Up to 3 live ads rotate at once (highest priority first).</p>
      {err && <p className="text-sm text-red-600 mb-2">{err}</p>}

      <div className="grid gap-2 sm:grid-cols-2 mb-2">
        <Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Ad title (for you)" className="h-9" />
        <Input value={form.advertiser} onChange={(e) => set("advertiser", e.target.value)} placeholder="Advertiser name (shown as Sponsored)" className="h-9" />
        <Input value={form.link_url} onChange={(e) => set("link_url", e.target.value)} placeholder="Link, https://... (landing page clicks)" className="h-9 sm:col-span-2" />
        <label className="text-xs text-gray-600">Start date<Input type="date" value={form.starts_on} onChange={(e) => set("starts_on", e.target.value)} className="h-9" /></label>
        <label className="text-xs text-gray-600">End date<Input type="date" value={form.ends_on} onChange={(e) => set("ends_on", e.target.value)} className="h-9" /></label>
        <label className="text-xs text-gray-600">Priority (higher shows first)<Input type="number" value={form.priority} onChange={(e) => set("priority", e.target.value)} className="h-9" /></label>
        <label className="text-xs text-gray-600 flex items-end gap-2 pb-2"><input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} /> Active</label>
      </div>
      <div className="flex flex-wrap gap-4 mb-2 text-sm">
        {PLACES.map(([k, label]) => (
          <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={form.placements.includes(k)} onChange={() => togglePlace(k)} /> {label}</label>
        ))}
      </div>
      <div className="flex items-center gap-3 mb-3">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} className="text-sm" />
        {form.image_url && <img src={form.image_url} alt="" className="h-14 w-24 object-cover rounded border" />}
      </div>
      <div className="flex gap-2 mb-5">
        <Button size="sm" disabled={busy} onClick={save}>{editing ? "Save changes" : "Add ad"}</Button>
        {editing && <Button size="sm" variant="ghost" onClick={() => { setEditing(null); setForm(EMPTY); }}>Cancel</Button>}
      </div>

      <div className="space-y-2">
        {ads.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-3 border rounded-lg p-2">
            <img src={a.image_url} alt="" className="h-14 w-24 object-cover rounded" />
            <div className="min-w-[140px] flex-1">
              <p className="text-sm font-medium">{a.title} <span className={`ml-1 text-[11px] px-2 py-0.5 rounded-full ${STATE_STYLE[a.state] || ""}`}>{a.state}</span></p>
              <p className="text-xs text-gray-600">{a.advertiser} · {(a.placements || []).join(", ")}{a.starts_on || a.ends_on ? ` · ${a.starts_on || "now"} to ${a.ends_on || "open"}` : ""}</p>
            </div>
            <div className="text-xs text-gray-700 text-right">
              <div>{a.views} views</div>
              <div>{a.clicks} clicks ({a.ctr}%)</div>
            </div>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => edit(a)}>Edit</Button>
              <Button size="sm" variant="outline" onClick={() => toggle(a)}>{a.active ? "Pause" : "Resume"}</Button>
              <Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove(a)}>Delete</Button>
            </div>
          </div>
        ))}
        {ads.length === 0 && !err && <p className="text-xs text-gray-500">No ads yet.</p>}
      </div>
    </div>
  );
}
