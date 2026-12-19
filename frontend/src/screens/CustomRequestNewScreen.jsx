import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import LocationPicker from "@/components/LocationPicker";
import MoodBoardPicker from "@/components/MoodBoardPicker";
import { SERVICE_CATALOG } from "@/utils/constants";
import { customRequestsAPI } from "@/services/api";
import { useAuth } from "@/contexts/AuthContext";

/** Customer: describe a job, attach a mood board, and send it to every provider who offers that service. */
export default function CustomRequestNewScreen() {
  const navigate = useNavigate();
  const { isProvider } = useAuth();
  // Providers answer requests; only customers post them.
  useEffect(() => { if (isProvider) navigate("/custom-requests", { replace: true }); }, [isProvider, navigate]);
  const categories = useMemo(() => Object.values(SERVICE_CATALOG), []);
  const [catId, setCatId] = useState(categories[0]?.id || "");
  const [svc, setSvc] = useState(null);
  const [sub, setSub] = useState(null);
  const [f, setF] = useState({ title: "", details: "", budget: "", needed_by: "" });
  const [loc, setLoc] = useState({});
  const [media, setMedia] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const services = Object.values(SERVICE_CATALOG[catId]?.services || {});

  const submit = async () => {
    if (!svc) return toast.error("Choose the service you need");
    if (svc.subs.length > 0 && !sub) return toast.error("Choose exactly what you need from the list");
    if (f.title.trim().length < 3) return toast.error("Give your request a short title");
    if (!loc.area_id) return toast.error("Choose your area from the list");
    setBusy(true);
    try {
      const r = await customRequestsAPI.create({
        service_id: svc.id, service_name: sub ? `${svc.name} · ${sub.name}`.slice(0, 120) : svc.name, category_id: catId, title: f.title.trim(), details: f.details.trim() || null,
        area_id: loc.area_id, address: (loc.location_address || "").trim() || null, budget: f.budget ? Number(f.budget) : null, needed_by: f.needed_by || null, media,
      });
      const n = r.data?.matched ?? 0;
      toast.success(n > 0 ? `Sent to ${n} provider${n === 1 ? "" : "s"}. Offers will appear on your request.` : "Request posted. Providers who join soon will see it.");
      navigate(`/custom-requests/${r.data.id}`, { replace: true });
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not send your request");
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <div className="max-w-2xl mx-auto p-4 space-y-4" data-testid="custom-request-new">
        <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-gray-600"><ArrowLeft className="h-4 w-4" /> Back</button>
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2"><Sparkles className="h-5 w-5 text-purple-600" /> Request (Custom)</h1>
          <p className="text-sm text-gray-600 mt-1">Tell us what you need. We send it to providers who offer that service. They reply with a price, you chat with them and accept the ones you like.</p>
        </div>

        <div className="rounded-xl border bg-white p-4 space-y-3">
          <p className="text-sm font-medium">1. What do you need?</p>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button key={c.id} type="button" onClick={() => { setCatId(c.id); setSvc(null); setSub(null); }} className={`rounded-full border px-3 py-1 text-sm ${catId === c.id ? "bg-purple-600 text-white border-purple-600" : "bg-white"}`}>{c.icon} {c.name}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2" data-testid="custom-service-chips">
            {services.map((s) => (
              <button key={s.id} type="button" onClick={() => { setSvc({ id: s.id, name: s.name, subs: s.subServices || [] }); setSub(null); }} className={`rounded-full border px-3 py-1 text-sm ${svc?.id === s.id ? "bg-pink-600 text-white border-pink-600" : "bg-gray-50"}`}>{s.icon} {s.name}</button>
            ))}
          </div>
          {svc && svc.subs.length > 0 && (
            <div data-testid="custom-sub-chips">
              <p className="text-xs text-gray-600 mb-1">What exactly? (same list providers use to add their services)</p>
              <div className="flex flex-wrap gap-2">
                {svc.subs.map((x) => (
                  <button key={x.id} type="button" onClick={() => setSub({ id: x.id, name: x.name })} className={`rounded-full border px-3 py-1 text-sm ${sub?.id === x.id ? "bg-green-600 text-white border-green-600" : "bg-white"}`}>{x.name}</button>
                ))}
              </div>
            </div>
          )}
          {svc && <p className="text-xs text-green-700">Selected: {svc.name}{sub ? ` · ${sub.name}` : ""}</p>}
        </div>

        <div className="rounded-xl border bg-white p-4 space-y-3">
          <p className="text-sm font-medium">2. Describe it</p>
          <Input value={f.title} onChange={set("title")} maxLength={90} placeholder="Short title, e.g. Bridal makeup for 4 people" data-testid="custom-title" />
          <Textarea value={f.details} onChange={set("details")} maxLength={2000} rows={5} placeholder="What do you want done? Style, number of people, anything the provider should know." data-testid="custom-details" />
          <div data-testid="custom-area">
            <p className="text-sm font-medium mb-1">Where do you need it?</p>
            <LocationPicker value={loc} onChange={setLoc} addressLabel="Street address (only the provider you accept will see this)" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className="text-xs text-gray-600">Budget (optional)</label><Input type="number" min="0" value={f.budget} onChange={set("budget")} placeholder="₦" /></div>
            <div><label className="text-xs text-gray-600">Needed by (optional)</label><Input type="date" value={f.needed_by} onChange={set("needed_by")} /></div>
          </div>
        </div>

        <div className="rounded-xl border bg-white p-4">
          <MoodBoardPicker items={media} setItems={setMedia} hint="Add up to 8 photos and 1 short video so providers see exactly what you have in mind." />
        </div>

        <p className="text-xs text-gray-500">Phone numbers, emails and links can’t be shared. Keep everything in iStylist so you stay protected.</p>
        <Button className="w-full h-12" onClick={submit} disabled={busy} data-testid="custom-submit">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send request to providers"}</Button>
      </div>
    </div>
  );
}
