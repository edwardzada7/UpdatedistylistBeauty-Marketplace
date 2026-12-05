import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Plus, Users, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import api from "@/services/api";
import { CURRENCY } from "@/utils/constants";
import BottomNavigation, { BottomNavSpacer } from "@/components/BottomNavigation";
import LoadingSpinner from "@/components/LoadingSpinner";
import ChangeTimeInline from "@/components/ChangeTimeInline";

const GroupsScreen = () => {
  const navigate = useNavigate();
  const [groups, setGroups] = useState([]);
  const [invites, setInvites] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [moving, setMoving] = useState(null);

  const load = useCallback(async () => {
    try {
      const [g, i, s] = await Promise.all([
        api.get("/groups").then((r) => r.data).catch(() => []),
        api.get("/groups/invites").then((r) => r.data).catch(() => []),
        api.get("/groups/my-sessions").then((r) => r.data).catch(() => []),
      ]);
      setGroups(Array.isArray(g) ? g : []);
      setInvites(Array.isArray(i) ? i : []);
      setSessions(Array.isArray(s) ? s : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const respond = async (id, accept) => {
    setBusyId(id);
    try {
      await api.post(`/groups/${id}/respond`, { action: accept ? "accept" : "decline" });
      toast.success(accept ? "You joined the group" : "Invitation declined");
      await load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not answer the invitation");
    } finally {
      setBusyId(null);
    }
  };

  const payShare = async (id) => {
    setBusyId(id);
    try {
      await api.post(`/groups/${id}/pay-my-share`);
      toast.success("Your share is paid");
      await load();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(d?.error ? `${d.error}. Need ${CURRENCY}${Number(d.needed).toLocaleString()}, have ${CURRENCY}${Number(d.available).toLocaleString()}` : d || "Payment failed");
    } finally {
      setBusyId(null);
    }
  };

  const lineAction = async (s, kind, body) => {
    try {
      await api.post(`/groups/${s.group_id}/lines/${s.booking_id}/${kind}`, body);
      toast.success(kind === "cancel" ? "You opted out of this session" : "Time changed");
      await load();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not update");
      throw e;
    }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="min-h-screen bg-background p-4 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="text-xl font-semibold">Group bookings</h1>
        </div>
        <Button onClick={() => navigate("/groups/new")}>
          <Plus className="h-4 w-4 mr-1" /> New group
        </Button>
      </div>

      {invites.length > 0 && (
        <section className="mb-6">
          <h2 className="font-medium mb-2">Invitations</h2>
          {invites.map((i) => (
            <Card key={i.group_id || i.id} className="mb-2">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{i.title}</p>
                  <p className="text-sm text-muted-foreground">From {i.organiser_name || "someone"}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={busyId === (i.group_id || i.id)} onClick={() => respond(i.group_id || i.id, true)}>
                    <Check className="h-4 w-4 mr-1" /> Accept
                  </Button>
                  <Button size="sm" variant="outline" disabled={busyId === (i.group_id || i.id)} onClick={() => respond(i.group_id || i.id, false)}>
                    <X className="h-4 w-4 mr-1" /> Decline
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      <section className="mb-6">
        <h2 className="font-medium mb-2">Groups I organise</h2>
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No groups yet. Book family, friends, colleagues or a bridal party in one go.</p>
        ) : (
          groups.map((g) => (
            <Card key={g.id} className="mb-2 cursor-pointer" onClick={() => navigate(`/groups/${g.id}`)}>
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Users className="h-5 w-5" />
                  <div>
                    <p className="font-medium">{g.title}</p>
                    <p className="text-sm text-muted-foreground capitalize">
                      {g.group_type || "group"} · {g.progress?.label || g.status}
                    </p>
                  </div>
                </div>
                <span className="font-medium">
                  {CURRENCY}
                  {Number(g.total_amount || 0).toLocaleString()}
                </span>
              </CardContent>
            </Card>
          ))
        )}
      </section>

      {sessions.length > 0 && (
        <section>
          <h2 className="font-medium mb-2">Booked for me</h2>
          {sessions.filter((s) => s.status !== "canceled").map((s) => (
            <Card key={s.booking_id} className="mb-2">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{s.provider_name}</p>
                    <p className="text-sm text-muted-foreground">
                      {s.party} · {s.booking_date} {s.booking_time} · {s.status}
                    </p>
                    <p className="text-xs text-muted-foreground">Booked by {s.booked_by}</p>
                  </div>
                  {s.amount_due != null && (
                    <Button size="sm" disabled={busyId === s.group_id} onClick={() => payShare(s.group_id)}>
                      Pay my share {CURRENCY}
                      {Number(s.amount_due).toLocaleString()}
                    </Button>
                  )}
                </div>
                {s.amount_due != null && (
                  <div className="flex gap-2 mt-2">
                    <Button size="sm" variant="outline" onClick={() => setMoving(moving === s.booking_id ? null : s.booking_id)}>
                      Pick another time
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => lineAction(s, "cancel").catch(() => {})}>
                      Opt out
                    </Button>
                  </div>
                )}
                {moving === s.booking_id && (
                  <ChangeTimeInline
                    providerUserId={s.provider_user_id}
                    duration={s.duration}
                    onConfirm={(d, t) => lineAction(s, "reschedule", { booking_date: d, booking_time: t })}
                    onClose={() => setMoving(null)}
                  />
                )}
              </CardContent>
            </Card>
          ))}
        </section>
      )}
      <BottomNavSpacer />
      <BottomNavigation />
    </div>
  );
};

export default GroupsScreen;
