import { useState, useEffect, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import api from "@/services/api";
import { CURRENCY } from "@/utils/constants";
import LoadingSpinner from "@/components/LoadingSpinner";
import ChangeTimeInline from "@/components/ChangeTimeInline";

const GroupDetailScreen = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/groups/${id}`);
      setGroup(r.data);
    } catch {
      toast.error("Could not load this group");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (path, okMsg) => {
    setBusy(true);
    try {
      await api.post(`/groups/${id}/${path}`);
      toast.success(okMsg);
      await load();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(d?.error ? `${d.error}. Need ${CURRENCY}${Number(d.needed).toLocaleString()}, have ${CURRENCY}${Number(d.available).toLocaleString()}` : d || "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const lineAction = async (bookingId, kind, body) => {
    try {
      const r = await api.post(`/groups/${id}/lines/${bookingId}/${kind}`, body);
      setGroup(r.data);
      toast.success(kind === "cancel" ? "Removed from the group" : "Time changed");
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not update");
      throw e;
    }
  };

  const guestLink = (m) => m.invite_link;
  const copyLink = async (m) => {
    try {
      await navigator.clipboard.writeText(guestLink(m));
      toast.success("Invitation link copied");
    } catch {
      window.prompt("Copy this invitation link", guestLink(m));
    }
  };
  const whatsappLink = (m) => {
    const num = String(m.whatsapp || "").replace(/\D/g, "");
    const msg = `Hi ${m.name}, you have been invited to "${group.title || "a group booking"}" on iStylist. Accept or decline here: ${guestLink(m)}`;
    return `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
  };
  const resend = async (m) => {
    try {
      const r = await api.post(`/groups/${id}/members/${m.id}/resend-invite`);
      if (r.data?.email_sent) toast.success(`Invitation emailed to ${m.email}`);
      else toast.error("The email could not be sent. Use Copy link or WhatsApp instead.");
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not resend");
    }
  };

  if (loading) return <LoadingSpinner />;
  if (!group) return <p className="p-4">Group not found.</p>;

  const lines = group.members.flatMap((m) => m.lines).filter((l) => l.status !== "canceled");
  const unpaidTotal = lines.filter((l) => l.status === "pending_payment").reduce((s, l) => s + Number(l.amount || 0), 0);
  const canCancel = lines.length > 0 && lines.every((l) => l.status === "pending_payment" || l.status === "canceled") && group.status !== "canceled";

  return (
    <div className="min-h-screen bg-background p-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={() => navigate("/groups")} aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-xl font-semibold">{group.title}</h1>
          <p className="text-sm text-muted-foreground capitalize">
            {group.group_type || "group"} · {group.progress?.label || group.status}
          </p>
        </div>
      </div>

      {group.members.map((m) => (
        <Card key={m.id} className="mb-3">
          <CardContent className="p-4">
            <p className="font-medium">
              {m.name}
              {!m.member_auth_id && m.email ? (
                <span className="ml-2 text-xs text-muted-foreground">
                  {m.email} · {m.whatsapp} · {m.invite_status === "accepted" ? "guest accepted" : m.invite_status === "declined" ? "declined" : "waiting for reply"}
                </span>
              ) : null}
              {!m.member_auth_id && m.invite_link && m.invite_status === "invited" ? (
                <span className="block mt-1 space-x-2">
                  <Button size="sm" variant="outline" onClick={() => resend(m)}>Resend email</Button>
                  <Button size="sm" variant="outline" onClick={() => copyLink(m)}>Copy link</Button>
                  <Button size="sm" variant="outline" asChild><a href={whatsappLink(m)} target="_blank" rel="noreferrer">WhatsApp</a></Button>
                </span>
              ) : null}
              {m.member_auth_id ? (
                <span className="ml-2 text-xs text-muted-foreground">
                  {m.invite_status === "accepted" ? "joined" : m.invite_status === "declined" ? "declined" : "invited"}
                </span>
              ) : null}
            </p>
            {m.lines.filter((l) => l.status !== "canceled").map((l) => (
              <div key={l.booking_id} className="text-sm mt-2">
              <div className="flex justify-between">
                <span>
                  {l.provider_name} · {l.booking_date} {l.booking_time}
                  <span className="ml-2 text-muted-foreground">
                    {l.status === "pending_payment" ? "unpaid" : l.status}
                    {l.paid_by_member ? " (paid by member)" : ""}
                  </span>
                </span>
                <span>
                  {CURRENCY}
                  {Number(l.amount).toLocaleString()}
                </span>
              </div>
              {l.status === "pending_payment" && (
                <div className="flex gap-2 mt-1">
                  <Button type="button" size="sm" variant="outline" onClick={() => setMoving(moving === l.booking_id ? null : l.booking_id)}>
                    Pick another time
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => lineAction(l.booking_id, "cancel").catch(() => {})}>
                    Remove
                  </Button>
                </div>
              )}
              {moving === l.booking_id && (
                <ChangeTimeInline
                  providerUserId={l.provider_user_id}
                  duration={l.duration}
                  onConfirm={(d, t) => lineAction(l.booking_id, "reschedule", { booking_date: d, booking_time: t })}
                  onClose={() => setMoving(null)}
                />
              )}
              </div>
            ))}
          </CardContent>
        </Card>
      ))}

      <div className="flex justify-between font-medium my-4">
        <span>Total</span>
        <span>
          {CURRENCY}
          {Number(group.total_amount).toLocaleString()}
        </span>
      </div>

      {unpaidTotal > 0 && (
        <Button className="w-full mb-2" disabled={busy} onClick={() => run("pay-with-wallet", "Group paid")}>
          Pay the unpaid rest from my wallet ({CURRENCY}
          {unpaidTotal.toLocaleString()})
        </Button>
      )}
      {unpaidTotal > 0 && <p className="text-xs text-muted-foreground mb-3">Members who have joined can also pay their own share from their wallet.</p>}
      {canCancel && (
        <Button variant="outline" className="w-full" disabled={busy} onClick={() => run("cancel", "Group cancelled")}>
          Cancel this group
        </Button>
      )}
    </div>
  );
};

export default GroupDetailScreen;
