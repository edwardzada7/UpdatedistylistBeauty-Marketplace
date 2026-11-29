import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safetyAPI } from "@/services/api";

/** Emergency contact setup + how the safety tools work. */
export default function SafetyScreen() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", phone: "", email: "" });
  const [em, setEm] = useState("112");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    safetyAPI.getContact().then((r) => {
      setEm(r.data.emergency_number || "112");
      if (r.data.contact) setForm({ name: r.data.contact.name || "", phone: r.data.contact.phone || "", email: r.data.contact.email || "" });
    }).catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await safetyAPI.saveContact(form);
      toast.success("Emergency contact saved");
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Enter a name and phone number");
    } finally { setSaving(false); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <div className="bg-white border-b px-4 py-3 flex items-center gap-3 sticky top-0 z-10">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-lg font-bold">Safety</h1>
      </div>
      <div className="max-w-xl mx-auto p-4 space-y-4">
        <div className="bg-white rounded-xl border p-4 space-y-2 text-sm text-gray-700">
          <p className="font-semibold flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-green-600" />How safety works</p>
          <p>On any active booking you'll see a Safety box with an SOS button. Pressing it sends your location and booking details to the iStylist safety team and to your emergency contact by email. The other person in the booking is not told.</p>
          <p>For home-service visits, providers check in with "I'm safe". If there is no check-in, our safety team calls them.</p>
          <p>In immediate danger, always call <b>{em}</b>.</p>
        </div>
        <div className="bg-white rounded-xl border p-4 space-y-3">
          <p className="font-semibold">Emergency contact</p>
          <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Mum, or a close friend" /></div>
          <div><Label>Phone number</Label><Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="080..." /></div>
          <div><Label>Email (so they get the alert)</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="optional but recommended" /></div>
          <p className="text-xs text-gray-500">We can only alert your contact by email for now. Add their email so they hear about an SOS straight away.</p>
          <Button className="w-full" onClick={save} disabled={saving}>{saving ? "Saving..." : "Save contact"}</Button>
        </div>
      </div>
    </div>
  );
}
