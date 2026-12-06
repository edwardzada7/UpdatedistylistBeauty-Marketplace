import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import api from "@/services/api";

const errText = (e, fallback) => {
  const d = e?.response?.data?.detail;
  return typeof d === "string" ? d : fallback;
};

/** Brief + deliverables + approval for a Content Creator booking. Renders nothing for other bookings. */
export default function CreatorProject({ bookingId, onChanged }) {
  const [data, setData] = useState(null);
  const [brief, setBrief] = useState({ brief: "", reference_link: "", deadline: "" });
  const [links, setLinks] = useState("");
  const [note, setNote] = useState("");
  const [revNote, setRevNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/bookings/${bookingId}/creator-project`);
      setData(r.data);
      if (r.data?.brief) setBrief({ brief: r.data.brief.brief || "", reference_link: r.data.brief.reference_link || "", deadline: r.data.brief.deadline || "" });
    } catch {
      setData(null);
    }
  }, [bookingId]);

  useEffect(() => { load(); }, [load]);

  if (!data || !data.is_creator) return null;

  const run = async (fn, okMsg) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r?.data) setData(r.data);
      if (okMsg) toast.success(r?.data?.message || okMsg);
      onChanged?.();
    } catch (e) {
      toast.error(errText(e, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const latest = data.deliverables[data.deliverables.length - 1];
  const asLinks = () => links.split(/\s+/).map((x) => x.trim()).filter(Boolean);

  return (
    <Card data-testid="creator-project">
      <CardHeader className="pb-2"><CardTitle className="text-base">Content project</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        {/* Brief */}
        <div className="space-y-2">
          <p className="font-medium">Brief</p>
          {data.can_edit_brief ? (
            <>
              <Textarea rows={4} value={brief.brief} onChange={(e) => setBrief({ ...brief, brief: e.target.value })} placeholder="What do you need? Style, mood, products, platforms, anything the creator should know." />
              <Input value={brief.reference_link} onChange={(e) => setBrief({ ...brief, reference_link: e.target.value })} placeholder="Reference link (optional), e.g. https://..." />
              <div className="flex items-center gap-2">
                <span className="text-gray-500 shrink-0">Needed by</span>
                <Input type="date" value={brief.deadline} onChange={(e) => setBrief({ ...brief, deadline: e.target.value })} />
              </div>
              <Button size="sm" disabled={busy || brief.brief.trim().length < 5} onClick={() => run(() => api.put(`/bookings/${bookingId}/brief`, { brief: brief.brief, reference_link: brief.reference_link || null, deadline: brief.deadline || null }), "Brief saved")}>
                {data.brief ? "Update brief" : "Send brief to creator"}
              </Button>
            </>
          ) : data.brief ? (
            <div className="rounded-md bg-gray-50 p-3 space-y-1">
              <p className="whitespace-pre-wrap">{data.brief.brief}</p>
              {data.brief.reference_link && <p><a className="text-purple-700 underline break-all" href={data.brief.reference_link} target="_blank" rel="noreferrer">Reference link</a></p>}
              {data.brief.deadline && <p className="text-gray-600">Needed by {data.brief.deadline}</p>}
            </div>
          ) : (
            <p className="text-gray-500">The client has not added a brief yet.</p>
          )}
        </div>

        {/* Deliverables */}
        <div className="space-y-2">
          <p className="font-medium">Delivered work</p>
          {data.deliverables.length === 0 && <p className="text-gray-500">Nothing delivered yet.</p>}
          {data.deliverables.map((d, i) => (
            <div key={d.id} className="rounded-md border p-3 space-y-1">
              <p className="text-xs text-gray-500">Delivery {i + 1} · {d.status.replace("_", " ")}</p>
              {(d.links || []).map((l) => <p key={l}><a className="text-purple-700 underline break-all" href={l} target="_blank" rel="noreferrer">{l}</a></p>)}
              {d.note && <p className="text-gray-700">{d.note}</p>}
              {d.review_note && <p className="text-amber-700">Client asked: {d.review_note}</p>}
            </div>
          ))}
        </div>

        {data.can_submit && (
          <div className="space-y-2">
            <p className="font-medium">{latest ? "Submit the revised work" : "Submit your finished work"}</p>
            <Textarea rows={3} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="Paste links to the files (Google Drive, Dropbox, WeTransfer...). One per line." />
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to the client (optional)" />
            <Button size="sm" disabled={busy || asLinks().length === 0} onClick={() => run(() => api.post(`/bookings/${bookingId}/deliverables`, { links: asLinks(), note: note || null }).then((r) => { setLinks(""); setNote(""); return r; }), "Work submitted")}>Submit for review</Button>
          </div>
        )}

        {data.can_review && latest && (
          <div className="space-y-2 rounded-md bg-purple-50 p-3">
            <p className="font-medium">Happy with the work?</p>
            <p className="text-gray-600">Approving releases the payment to the creator. Revisions used: {data.revisions_used} of {data.revisions_included}.</p>
            <Button size="sm" disabled={busy} onClick={() => run(() => api.post(`/bookings/${bookingId}/deliverables/${latest.id}/review`, { action: "approve" }), "Approved")}>Approve and release payment</Button>
            {data.revisions_used < data.revisions_included && (
              <>
                <Textarea rows={2} value={revNote} onChange={(e) => setRevNote(e.target.value)} placeholder="What should change?" />
                <Button size="sm" variant="outline" disabled={busy || !revNote.trim()} onClick={() => run(() => api.post(`/bookings/${bookingId}/deliverables/${latest.id}/review`, { action: "revision", note: revNote }).then((r) => { setRevNote(""); return r; }), "Revision requested")}>Ask for a revision</Button>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
