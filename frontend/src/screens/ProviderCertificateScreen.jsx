import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import api from "@/services/api";
import { supabase } from "@/lib/supabaseClient";

const LABEL = { not_submitted: "Not submitted", pending: "Pending review", approved: "Approved", rejected: "Rejected", expired: "Expired" };
const TONE = { approved: "bg-green-100 text-green-800", pending: "bg-amber-100 text-amber-800", rejected: "bg-red-100 text-red-800", expired: "bg-red-100 text-red-800", not_submitted: "bg-gray-100 text-gray-700" };

/** A provider submits a professional certificate for review (unlocks consultations and the Certified badge). */
export default function ProviderCertificateScreen() {
  const navigate = useNavigate();
  const { userData } = useAuth();
  const authId = userData?.auth_id;
  const [status, setStatus] = useState("not_submitted");
  const [cert, setCert] = useState(null);
  const [specialty, setSpecialty] = useState("");
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("");
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!authId) return;
    try {
      const r = await api.get(`/providers/${authId}/certification`);
      setStatus(r.data?.status || "not_submitted");
      const c = r.data?.certification;
      setCert(c);
      if (c) { setSpecialty(c.specialty || ""); setName(c.certification_name || ""); setExpiry(c.expiry_date || ""); }
    } catch {
      toast.error("Could not load your certificate");
    } finally {
      setLoading(false);
    }
  }, [authId]);
  useEffect(() => { load(); }, [load]);

  const canEdit = ["not_submitted", "rejected", "expired"].includes(status);

  const submit = async () => {
    if (!specialty.trim() || !name.trim()) return toast.error("Enter your specialty and certification name");
    if (!file && !cert?.certificate_url) return toast.error("Upload your certificate first");
    setSaving(true);
    try {
      let url = cert?.certificate_url;
      if (file) {
        if (file.size > 5 * 1024 * 1024) throw new Error("Please choose a file smaller than 5MB");
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `providers/${authId}/certificates/certificate-${Date.now()}.${ext}`;
        const up = await supabase.storage.from("profile-images").upload(path, file, { contentType: file.type || "image/jpeg", upsert: true });
        if (up.error) throw up.error;
        url = supabase.storage.from("profile-images").getPublicUrl(path).data.publicUrl;
      }
      const r = await api.post(`/providers/${authId}/certification`, { specialty: specialty.trim(), certification_name: name.trim(), certificate_url: url, expiry_date: expiry || null });
      setCert(r.data);
      setStatus("pending");
      setFile(null);
      toast.success("Submitted. We will review your certificate.");
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : e?.message || "Could not submit");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b"><div className="container mx-auto px-4 py-3 flex items-center gap-3"><Button variant="ghost" size="sm" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button><h1 className="text-xl font-bold">Professional certificate</h1></div></header>
      <div className="container mx-auto px-4 py-6 max-w-xl space-y-4">
        <p className="text-sm text-gray-600">Upload a certificate that proves your training. Once approved you get a Certified badge and can offer paid consultations.</p>
        {loading ? <p className="text-sm text-gray-500">Loading…</p> : (
          <>
            <span className={`inline-block text-xs font-semibold rounded-full px-3 py-1 ${TONE[status] || TONE.not_submitted}`}>{LABEL[status] || status}</span>
            {status === "rejected" && cert?.rejection_reason && <p className="text-sm text-red-700">Reason: {cert.rejection_reason}</p>}
            <div className="space-y-1"><Label>Specialty</Label><Input value={specialty} disabled={!canEdit} onChange={(e) => setSpecialty(e.target.value)} placeholder="e.g. Hair colour, Skin care" /></div>
            <div className="space-y-1"><Label>Certification name</Label><Input value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} placeholder="e.g. City and Guilds Level 3" /></div>
            <div className="space-y-1"><Label>Expiry date (optional)</Label><Input type="date" value={expiry} disabled={!canEdit} onChange={(e) => setExpiry(e.target.value)} /></div>
            <div className="space-y-1">
              <Label>Certificate (image or PDF, up to 5MB)</Label>
              {cert?.certificate_url && <p className="text-sm"><a className="text-purple-700 underline" href={cert.certificate_url} target="_blank" rel="noreferrer">View uploaded certificate</a></p>}
              {canEdit && <Input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />}
            </div>
            {canEdit && <Button className="w-full" onClick={submit} disabled={saving}>{saving ? "Submitting..." : "Submit for review"}</Button>}
          </>
        )}
      </div>
    </div>
  );
}
