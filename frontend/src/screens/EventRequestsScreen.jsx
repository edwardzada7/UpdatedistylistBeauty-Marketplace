import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Loader2, PartyPopper } from "lucide-react";
import TipDialog from "@/components/TipDialog";
import YouReceiveHint from "@/components/YouReceiveHint";
import { tipsAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import api from "@/services/api";

const money = (n) => `₦${Number(n || 0).toLocaleString()}`;
const LABEL = { requested: "Waiting for quote", quoted: "Quote received", accepted: "Accepted", declined: "Declined", cancelled: "Cancelled" };
const PROVIDER_LABEL = { requested: "New request", quoted: "Quote sent", accepted: "Accepted", declined: "Declined", cancelled: "Cancelled" };

const PAY_LABEL = { due: "To pay", paid: "Paid, held safely", released: "Released to planner", refunded: "Refunded" };

/** Chat about this one event request. Its own thread, separate from booking chat. */
function QuoteChat({ q, planner, startOpen, unread, onRead }) {
  const [open, setOpen] = useState(!!startOpen);
  const [msgs, setMsgs] = useState([]);
  const [meId, setMeId] = useState(null);
  const [canSend, setCanSend] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);
  const load = useCallback(async () => {
    try {
      const r = await api.get(`/event-quotes/${q.id}/messages`);
      setMsgs(r.data?.messages || []); setMeId(r.data?.me || null); setCanSend(r.data?.open !== false);
      if (onRead) onRead(q.id);
    } catch { /* keep what we have */ }
  }, [q.id, onRead]);
  useEffect(() => {
    if (!open) return undefined;
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [open, load]);
  useEffect(() => { if (open && endRef.current) endRef.current.scrollIntoView({ block: "nearest" }); }, [msgs, open]);
  const send = async (e) => {
    if (e) e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try { await api.post(`/event-quotes/${q.id}/messages`, { body }); setText(""); await load(); }
    catch (err) { const d = err?.response?.data?.detail; toast.error(typeof d === "string" ? d : "Could not send the message"); } finally { setSending(false); }
  };
  return (
    <div className="mt-3" data-testid="event-chat">
      <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>
        {open ? "Hide messages" : `Message ${planner ? "client" : "planner"}${unread > 0 ? ` (${unread} new)` : ""}`}
      </Button>
      {open && (
        <div className="mt-2 rounded-lg border bg-gray-50 p-3">
          <div className="max-h-64 overflow-y-auto space-y-2" data-testid="event-chat-thread">
            {msgs.length === 0 && <p className="text-xs text-gray-500">No messages yet. Ask a question about the event here.</p>}
            {msgs.map((m) => (
              <div key={m.id} className={`flex ${m.sender_auth_id === meId ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${m.sender_auth_id === meId ? "bg-purple-600 text-white" : "bg-white border"}`}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p className={`text-[10px] mt-1 ${m.sender_auth_id === meId ? "text-purple-200" : "text-gray-400"}`}>{new Date(m.created_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          {canSend ? (
            <form onSubmit={send} className="mt-2 flex gap-2">
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Write a message" className="flex-1 rounded-md border px-3 py-2 text-sm" data-testid="event-chat-input" />
              <Button size="sm" type="submit" disabled={sending || !text.trim()}>Send</Button>
            </form>
          ) : <p className="mt-2 text-xs text-gray-500">This request is closed, so you can no longer send messages.</p>}
          <p className="mt-1 text-[11px] text-gray-400">Phone numbers, emails and links can’t be shared. Keep everything in iStylist so you stay protected.</p>
        </div>
      )}
    </div>
  );
}

const fmtDate = (v) => { try { return new Date(v).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch { return ""; } };

// Downloads an .ics file so the event lands in the phone/computer calendar.
function addToCalendar(q) {
  if (!q.event_date) return;
  const d = String(q.event_date).replace(/-/g, "");
  const next = new Date(`${q.event_date}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  const end = next.toISOString().slice(0, 10).replace(/-/g, "");
  const esc = (t) => String(t || "").replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//iStylist//Events//EN", "BEGIN:VEVENT", `UID:event-quote-${q.id}@istylist.online`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${esc(q.event_type)} (iStylist)`, q.venue ? `LOCATION:${esc(q.venue)}` : "", "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = `event-${q.id}.ics`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Payments({ q, planner, reload }) {
  const { userData } = useAuth();
  const [tipOpen, setTipOpen] = useState(false);
  const [tipSent, setTipSent] = useState(false);
  const jobDoneForTip = !!q.delivered_at || (rows || []).some((r) => r.status === "released");
  useEffect(() => {
    if (planner || !jobDoneForTip) return;
    tipsAPI.info({ quote_id: q.id }).then((r) => setTipSent(!!r.data?.already)).catch(() => {});
  }, [planner, jobDoneForTip, q.id]);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = useCallback(async () => {
    try { const r = await api.get(`/event-quotes/${q.id}/payments`); setRows(r.data || []); } catch { setRows([]); }
  }, [q.id]);
  useEffect(() => { load(); }, [load]);
  const pay = async (p) => {
    const email = userData?.email;
    if (!email) return toast.error("Your account has no email address");
    setBusy(p.id);
    try {
      const r = await api.post(`/event-quotes/payments/${p.id}/pay`, { email, redirect_url: `${window.location.origin}/event-requests?pid=${p.id}` });
      window.location.href = r.data.authorization_url;
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not start the payment"); setBusy(null); }
  };
  const release = async (p) => {
    if (!window.confirm(`Release ₦${Number(p.amount).toLocaleString()} to the planner? Only do this when you are happy with what was delivered.`)) return;
    setBusy(p.id);
    try { await api.post(`/event-quotes/payments/${p.id}/release`); toast.success("Released to the planner"); await load(); reload(); }
    catch (e) { toast.error(e?.response?.data?.detail || "Could not release"); } finally { setBusy(null); }
  };
  const markDelivered = async () => {
    const note = window.prompt("Mark this event as delivered? The client is asked to release payment. Add a note for them (optional):", "");
    if (note === null) return;
    setBusy("deliver");
    try { await api.post(`/event-quotes/${q.id}/delivered`, { note: note || null }); toast.success("Marked as delivered. The client has been notified."); reload(); }
    catch (e) { toast.error(e?.response?.data?.detail || "Could not mark as delivered"); } finally { setBusy(null); }
  };
  const reportProblem = async () => {
    const note = window.prompt("What went wrong? Automatic release stops and iStylist will look into it.", "");
    if (!note || note.trim().length < 3) return;
    setBusy("dispute");
    try { await api.post(`/event-quotes/${q.id}/dispute`, { note: note.trim() }); toast.success("Reported. Payments are on hold while iStylist looks into it."); reload(); }
    catch (e) { toast.error(e?.response?.data?.detail || "Could not send the report"); } finally { setBusy(null); }
  };
  if (!rows || rows.length === 0) return null;
  const anyPaid = rows.some((r) => r.status === "paid");
  const jobDone = !!q.delivered_at || rows.some((r) => r.status === "released");
  const pct = Number(rows[0]?.commission_percent ?? 7);
  return (
    <div className="mt-3 rounded-lg border p-3 space-y-2" data-testid="event-payments">
      <p className="text-sm font-medium">Payments</p>
      <p className="text-xs text-gray-500">{planner ? `The client pays into iStylist. Money is released to your wallet when the client confirms (a ${pct}% iStylist fee applies on release, as for bookings).` : "You pay into iStylist, which holds the money. Release it to the planner when you are happy; support can help if there is a problem."}</p>
      {rows.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
          <span>{p.label}: <b>₦{Number(p.amount).toLocaleString()}</b> <span className="text-xs text-gray-500">· {PAY_LABEL[p.status] || p.status}</span></span>
          {!planner && p.status === "due" && <Button size="sm" disabled={busy === p.id} onClick={() => pay(p)}>Pay now</Button>}
          {!planner && p.status === "paid" && <Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => release(p)}>Release</Button>}
        </div>
      ))}
      {q.disputed_at ? (
        <p className="text-xs rounded-md bg-red-50 text-red-700 p-2" data-testid="event-disputed">A problem was reported on {fmtDate(q.disputed_at)}. Held payments are paused while iStylist looks into it.</p>
      ) : q.delivered_at ? (
        <p className="text-xs rounded-md bg-green-50 text-green-800 p-2" data-testid="event-delivered">
          Marked as delivered on {fmtDate(q.delivered_at)}.{q.delivery_note ? ` “${q.delivery_note}”` : ""}{anyPaid && q.auto_release_at ? ` Held payments are released to the planner automatically on ${fmtDate(q.auto_release_at)} unless the client reports a problem.` : ""}
        </p>
      ) : anyPaid && q.auto_release_at ? (
        <p className="text-xs text-gray-500">If the client does nothing, held payments are released to the planner on {fmtDate(q.auto_release_at)}.</p>
      ) : null}
      {!planner && jobDone && <TipDialog open={tipOpen} onOpenChange={setTipOpen} quoteId={q.id} total={Number(q.quote_amount) || 0} onSent={() => setTipSent(true)} />}
      <div className="flex flex-wrap gap-2 pt-1">
        {planner && !q.delivered_at && anyPaid && <Button size="sm" disabled={busy === "deliver"} onClick={markDelivered} data-testid="event-mark-delivered">Mark event as delivered</Button>}
        {!planner && anyPaid && !q.disputed_at && <Button size="sm" variant="ghost" className="text-red-600" disabled={busy === "dispute"} onClick={reportProblem} data-testid="event-report-problem">Report a problem</Button>}
        {!planner && jobDone && !tipSent && <Button size="sm" variant="outline" onClick={() => setTipOpen(true)} data-testid="event-tip">Say thanks with a tip</Button>}
        {!planner && jobDone && tipSent && <span className="text-xs text-green-700 self-center">Tip sent. Thank you!</span>}
        {q.event_date && <Button size="sm" variant="ghost" onClick={() => addToCalendar(q)} data-testid="event-add-calendar">Add to calendar</Button>}
      </div>
    </div>
  );
}

function QuoteForm({ q, onDone }) {
  const [amount, setAmount] = useState(q.quote_amount || "");
  const [deposit, setDeposit] = useState(q.deposit_percent ?? 30);
  const [note, setNote] = useState(q.quote_note || "");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!(Number(amount) > 0)) return toast.error("Enter the quote amount");
    setBusy(true);
    try {
      await api.post(`/event-quotes/${q.id}/quote`, { amount: Number(amount), deposit_percent: deposit === "" ? null : Number(deposit), note: note || null });
      toast.success("Quote sent"); onDone();
    } catch (e) { toast.error(e?.response?.data?.detail || "Could not send"); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      <div className="grid grid-cols-2 gap-2">
        <Input type="number" min="0" placeholder="Total price (₦)" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Input type="number" min="0" max="100" placeholder="Deposit %" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
      </div>
      <YouReceiveHint amount={amount} kind="job" />
      <Textarea rows={2} maxLength={1500} placeholder="What is included, payment plan, validity" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button size="sm" onClick={send} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : q.status === "quoted" ? "Update quote" : "Send quote"}</Button>
    </div>
  );
}

/** Event requests: customers see the ones they sent; event planners see their inbox and reply with a quote. */
export default function EventRequestsScreen() {
  const navigate = useNavigate();
  const { isProvider, providerData } = useAuth();
  const [params, setParams] = useSearchParams();
  const asProvider = params.get("as") === "provider";
  const planner = !!isProvider && (providerData?.provider_type === "event_planner" || asProvider);
  const [rows, setRows] = useState(null);
  const [kind, setKind] = useState("all");
  const [noAcct, setNoAcct] = useState(false);
  useEffect(() => { if (planner) api.get("/payout/account").then((r) => setNoAcct(!r.data?.account)).catch(() => {}); }, [planner]);
  const [busyId, setBusyId] = useState(null);
  const focusId = Number(params.get("quote")) || null;
  const openChat = params.get("chat") === "1";
  const [unread, setUnread] = useState({});
  const loadUnread = useCallback(async () => { try { const r = await api.get("/event-quotes/messages/unread"); setUnread(r.data || {}); } catch { /* badge is optional */ } }, []);
  useEffect(() => { loadUnread(); }, [loadUnread]);
  const markRead = useCallback((id) => setUnread((u) => (u[id] ? { ...u, [id]: 0 } : u)), []);

  const load = useCallback(async () => {
    try { const r = await api.get(planner ? "/event-quotes/provider" : "/event-quotes/mine"); setRows(r.data || []); }
    catch { setRows([]); }
  }, [planner]);
  useEffect(() => { load(); }, [load]);

  // Back from Paystack: confirm the payment that was just made
  useEffect(() => {
    const pid = params.get("pid");
    if (!pid) return;
    api.post(`/event-quotes/payments/${pid}/verify`)
      .then((r) => toast[r.data?.status === "paid" ? "success" : "info"](r.data?.message || "Payment checked"))
      .catch((e) => toast.error(e?.response?.data?.detail || "Could not check the payment"))
      .finally(() => { const keep = params.get("quote"); setParams(keep ? { quote: keep, ...(params.get("chat") ? { chat: params.get("chat") } : {}) } : {}, { replace: true }); load(); });
  }, [params, setParams, load]);

  // Opened from a notification: bring that quote into view
  useEffect(() => {
    if (!focusId || !rows) return;
    const el = document.getElementById(`event-request-${focusId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId, rows]);

  const act = async (q, path, msg) => {
    setBusyId(q.id);
    try { await api.post(`/event-quotes/${q.id}/${path}`); toast.success(msg); await load(); }
    catch (e) { toast.error(e?.response?.data?.detail || "Something went wrong"); } finally { setBusyId(null); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <div className="max-w-2xl mx-auto p-4">
        {planner && noAcct && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="payout-needed">
            Add your payout account details before you send quotes. Deposits and released payments are paid out to that account.
            <div className="mt-2"><Button size="sm" onClick={() => navigate("/wallet")}>Add account details</Button></div>
          </div>
        )}
        <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-gray-600 mb-3"><ArrowLeft className="h-4 w-4" /> Back</button>
        <h1 className="text-xl font-bold mb-1">{planner ? "Event requests" : "My event requests"}</h1>
        <p className="text-sm text-gray-600 mb-4">{planner ? "Reply to each request with a price. When a client accepts, the deposit and balance are paid into iStylist and released to you when the client confirms." : "Quotes you asked event planners for. Accept one to confirm the planner."}</p>
        {!planner && (
          <div className="mb-4">
            <Button onClick={() => navigate("/providers?type=event_planner")} data-testid="requests-new-quote"><PartyPopper className="h-4 w-4 mr-2" /> Request an event quote</Button>
            <p className="mt-2 text-xs text-gray-500">Choose a planner and send your details. Their quote will show up on this page.</p>
          </div>
        )}
        {rows && rows.some((x) => x.source === "custom_request") && rows.some((x) => x.source !== "custom_request") && (
          <div className="flex gap-2 mb-3" data-testid="request-kind-filter">
            {[["all", "All"], ["event", "Event requests"], ["custom", "Custom requests"]].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setKind(k)} className={`px-3 py-1.5 rounded-full border text-xs font-semibold ${kind === k ? "bg-purple-600 text-white border-purple-600" : "bg-white text-gray-700"}`}>{label}</button>
            ))}
          </div>
        )}
        {rows === null ? <Loader2 className="h-6 w-6 animate-spin mx-auto mt-10" /> : rows.length === 0 ? (
          <p className="text-center text-gray-500 mt-10">{planner ? "No requests yet." : "You have not asked for any quotes yet. Tap Request an event quote above to get started."}</p>
        ) : rows.filter((x) => kind === "all" || (kind === "custom") === (x.source === "custom_request")).map((q) => (
          <div key={q.id} id={`event-request-${q.id}`} className={`rounded-xl border bg-white p-4 mb-3 ${q.id === focusId ? "ring-2 ring-purple-500" : ""}`} data-testid="event-request">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold"><span className={`mr-2 text-[10px] font-bold rounded-full px-2 py-0.5 align-middle ${q.source === "custom_request" ? "bg-purple-50 text-purple-700" : "bg-teal-50 text-teal-700"}`}>{q.source === "custom_request" ? "CUSTOM REQUEST" : "EVENT REQUEST"}</span>{q.event_type}{q.event_date ? ` · ${q.event_date}` : ""}</p>
                <p className="text-sm text-gray-600">{planner ? (q.customer_name || "Client") : (q.provider_name || "Planner")}{q.venue ? ` · ${q.venue}` : ""}</p>
              </div>
              <span className="text-xs rounded-full bg-amber-50 text-amber-700 px-2 py-1 whitespace-nowrap">{(planner ? PROVIDER_LABEL : LABEL)[q.status] || q.status}</span>
            </div>
            <p className="text-sm text-gray-600 mt-2">{q.guests ? `${q.guests} guests` : ""}{q.guests && q.budget ? " · " : ""}{q.budget ? `Budget ${money(q.budget)}` : ""}</p>
            {q.notes && <p className="text-sm mt-1">{q.notes}</p>}
            {q.quote_amount != null && (
              <div className="mt-3 rounded-lg bg-green-50 p-3 text-sm">
                <p>Quote: <b>{money(q.quote_amount)}</b>{q.deposit_percent != null ? ` · deposit ${q.deposit_percent}% (${money(q.quote_amount * q.deposit_percent / 100)})` : ""}</p>
                {q.quote_note && <p className="mt-1 text-gray-700">{q.quote_note}</p>}
              </div>
            )}
            {!planner && q.status === "quoted" && (
              <div className="flex gap-2 mt-3">
                <Button size="sm" disabled={busyId === q.id} onClick={() => act(q, "accept", "Quote accepted")}>Accept quote</Button>
                <Button size="sm" variant="outline" disabled={busyId === q.id} onClick={() => act(q, "decline", "Quote declined")}>Decline</Button>
              </div>
            )}
            {!planner && q.status === "requested" && <Button size="sm" variant="outline" className="mt-3" disabled={busyId === q.id} onClick={() => act(q, "cancel", "Request cancelled")}>Cancel request</Button>}
            {planner && (q.status === "requested" || q.status === "quoted") && (
              <>
                <QuoteForm q={q} onDone={load} />
                <Button size="sm" variant="ghost" className="mt-2" disabled={busyId === q.id} onClick={async () => { setBusyId(q.id); try { await api.post(`/event-quotes/${q.id}/decline?who=provider`); toast.success("Declined"); await load(); } catch (e) { toast.error(e?.response?.data?.detail || "Could not decline"); } finally { setBusyId(null); } }}>Decline request</Button>
              </>
            )}
            {["requested", "quoted", "accepted"].includes(q.status) && <QuoteChat q={q} planner={planner} startOpen={openChat && q.id === focusId} unread={unread[q.id] || 0} onRead={markRead} />}
            {q.status === "accepted" && <Payments q={q} planner={planner} reload={load} />}
          </div>
        ))}
      </div>
    </div>
  );
}
