import { useState, useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import api from "@/services/api";
import LoadingSpinner from "@/components/LoadingSpinner";

export const PENDING_INVITE_KEY = "istylist_pending_group_invite";

/** Public page opened from the invitation email. No sign-in needed. */
export default function GroupInviteScreen() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState("");

  useEffect(() => {
    api
      .get(`/group-invites/${token}`)
      .then((r) => {
        setInfo(r.data);
        if (r.data?.invite_status === "accepted" || r.data?.invite_status === "declined") setAnswered(r.data.invite_status);
      })
      .catch((e) => setError(e?.response?.data?.detail || "This invitation link is not valid"));
  }, [token]);

  const respond = async (action) => {
    setBusy(true);
    try {
      await api.post(`/group-invites/${token}/respond`, { action });
      setAnswered(action === "accept" ? "accepted" : "declined");
      toast.success(action === "accept" ? "You're in. See you there!" : "Invitation declined");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not send your answer");
    } finally {
      setBusy(false);
    }
  };

  const remember = () => {
    try {
      localStorage.setItem(PENDING_INVITE_KEY, token);
    } catch {
      /* storage unavailable: the person can still sign up, they just won't be linked automatically */
    }
  };

  if (!info && !error) return <LoadingSpinner fullScreen />;

  return (
    <div className="min-h-screen bg-gradient-to-br from-pink-50 via-purple-50 to-indigo-50 p-4 flex items-start justify-center">
      <div className="w-full max-w-md mt-8">
        <h1 className="text-2xl font-bold text-center mb-4">iStylist</h1>
        {error ? (
          <Card><CardContent className="p-6 text-center">{error}</CardContent></Card>
        ) : (
          <Card>
            <CardContent className="p-6">
              <p className="text-sm text-gray-600">Hi {info.member_name},</p>
              <h2 className="text-lg font-semibold mb-1">{info.organiser_name || "Someone"} invited you to {info.title}</h2>
              <p className="text-xs text-gray-500 capitalize mb-3">{info.group_type} group booking</p>
              <ul className="divide-y text-sm mb-4">
                {info.lines.map((l) => (
                  <li key={`${l.provider_name}-${l.booking_date}-${l.booking_time}`} className="py-2 flex justify-between gap-2">
                    <span>{l.provider_name}</span>
                    <span className="text-gray-600">{l.booking_date} · {String(l.booking_time).slice(0, 5)}</span>
                  </li>
                ))}
              </ul>

              {info.expired ? (
                <p className="text-sm text-amber-700">This invitation has expired. Ask {info.organiser_name || "the organiser"} to send a new one.</p>
              ) : answered ? (
                <div>
                  <p className="font-medium mb-3">{answered === "accepted" ? "You accepted this invitation." : "You declined this invitation."}</p>
                  {answered === "accepted" && !info.linked && (
                    <p className="text-sm text-gray-600 mb-3">Create a free account to see your session in the app, get reminders and message your provider.</p>
                  )}
                </div>
              ) : (
                <div className="flex gap-2 mb-4">
                  <Button className="flex-1" disabled={busy} onClick={() => respond("accept")}>Accept</Button>
                  <Button className="flex-1" variant="outline" disabled={busy} onClick={() => respond("decline")}>Decline</Button>
                </div>
              )}

              {!info.expired && answered !== "declined" && !info.linked && (
                <div className="flex flex-col gap-2">
                  <Button asChild variant="default"><Link to="/signup" onClick={remember}>Sign up (free)</Link></Button>
                  <Button asChild variant="ghost"><Link to="/login" onClick={remember}>I already have an account</Link></Button>
                  <p className="text-xs text-gray-500 text-center">Or just close this page to continue as a guest. Your answer is already saved, and {info.organiser_name || "the organiser"} handles the payment.</p>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
