import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import MoodBoardPicker from "@/components/MoodBoardPicker";
import ReportButton from "@/components/ReportButton";
import BlockButton from "@/components/BlockButton";
import { customRequestsAPI } from "@/services/api";
import YouReceiveHint from "@/components/YouReceiveHint";
import PayoutAccountDialog from "@/components/PayoutAccountDialog";

const money = (n) => `₦${Number(n || 0).toLocaleString()}`;
const errText = (e, fallback) => { const d = e?.response?.data?.detail; return typeof d === "string" ? d : fallback; };
const expiryText = (r) => {
  if (r.status === "cancelled") return "Cancelled";
  if (r.expired) return "Expired";
  if (r.status !== "open") return "Closed";
  if (!r.expires_at) return "";
  const days = Math.ceil((new Date(r.expires_at).getTime() - Date.now()) / 86400000);
  return days <= 0 ? "Expires today" : `Expires in ${days} day${days === 1 ? "" : "s"}`;
};
const APP_LABEL = { applied: "Offer sent", accepted: "Accepted", declined: "Not chosen", withdrawn: "Withdrawn" };

function Gallery({ items }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="flex gap-2 overflow-x-auto mt-2" data-testid="custom-gallery">
      {items.map((m) => (
        <a key={m.url} href={m.url} target="_blank" rel="noreferrer" className="shrink-0">
          {m.kind === "video" ? <video src={m.url} controls className="h-28 w-40 rounded-lg object-cover bg-black" /> : <img src={m.url} alt="Mood board" className="h-28 w-28 rounded-lg object-cover" />}
        </a>
      ))}
    </div>
  );
}

/** One chat per applicant. Phone numbers, emails and links are blocked by the server. */
function Chat({ app, startOpen, onRead }) {
  const [open, setOpen] = useState(!!startOpen);
  const [msgs, setMsgs] = useState([]);
  const [meId, setMeId] = useState(null);
  const [canSend, setCanSend] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef(null);
  const load = useCallback(async () => {
    try {
      const r = await customRequestsAPI.messages(app.id);
      setMsgs(r.data?.messages || []); setMeId(r.data?.me || null); setCanSend(r.data?.open !== false);
      if (onRead) onRead();
    } catch { /* keep what we have */ }
  }, [app.id, onRead]);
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
    try { await customRequestsAPI.sendMessage(app.id, body); setText(""); await load(); }
    catch (err) { toast.error(errText(err, "Could not send the message")); } finally { setSending(false); }
  };
  return (
    <div className="mt-3" data-testid="custom-chat">
      <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>{open ? "Hide messages" : `Chat${app.unread > 0 ? ` (${app.unread} new)` : ""}`}</Button>
      {open && (
        <div className="mt-2 rounded-lg border bg-gray-50 p-3">
          <div className="max-h-64 overflow-y-auto space-y-2">
            {msgs.length === 0 && <p className="text-xs text-gray-500">No messages yet. Ask a question here.</p>}
            {msgs.map((m) => (
              <div key={m.id} className={`flex ${m.sender_auth_id === meId ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${m.sender_auth_id === meId ? "bg-purple-600 text-white" : "bg-white border"}`}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          {canSend ? (
            <form onSubmit={send} className="mt-2 flex gap-2">
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Write a message" className="flex-1 rounded-md border px-3 py-2 text-sm" data-testid="custom-chat-input" />
              <Button size="sm" type="submit" disabled={sending || !text.trim()}>Send</Button>
            </form>
          ) : <p className="mt-2 text-xs text-gray-500">This conversation is closed.</p>}
          <p className="mt-1 text-[11px] text-gray-400">Phone numbers, emails and links can’t be shared. Keep everything in iStylist so you stay protected.</p>
        </div>
      )}
    </div>
  );
}

function RequestCard({ r }) {
  return (
    <div className="rounded-xl border bg-white p-4" data-testid="custom-request-card">
      <div className="flex items-start justify-between gap-2">
        <div><p className="font-semibold">{r.title}</p><p className="text-sm text-gray-600">{r.service_name || "Service"}{r.area ? ` · ${r.area}` : ""}</p>{r.address ? <p className="text-xs text-gray-500 mt-0.5">Address: {r.address}</p> : null}</div>
        <span className="text-xs rounded-full bg-purple-50 text-purple-700 px-2 py-1">{r.status === "open" && !r.expired ? "Open" : r.expired ? "Expired" : "Closed"}</span>
      </div>
      {expiryText(r) && <p className="text-xs text-gray-500 mt-1" data-testid="custom-expiry">{expiryText(r)}</p>}
      <p className="text-sm text-gray-600 mt-2">{r.budget ? `Budget ${money(r.budget)}` : ""}{r.budget && r.needed_by ? " · " : ""}{r.needed_by ? `${r.needed_by}${r.needed_time ? ` at ${String(r.needed_time).slice(0, 5)}` : ""}` : ""}</p>
      {r.details && <p className="text-sm mt-2 whitespace-pre-wrap">{r.details}</p>}
      <Gallery items={r.media} />
    </div>
  );
}

export default function CustomRequestDetailScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const openChat = sp.get("chat") === "1";
  const [data, setData] = useState(null);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [form, setForm] = useState({ price: "", message: "" });
  const [media, setMedia] = useState([]);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try { const r = await customRequestsAPI.get(id); setData(r.data); }
    catch (e) { toast.error(errText(e, "Could not open this request")); setData({ error: true }); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const act = async (key, fn, okText) => {
    setBusy(key);
    try { await fn(); if (okText) toast.success(okText); await load(); }
    catch (e) { toast.error(errText(e, "Could not complete")); } finally { setBusy(null); }
  };

  const apply = async () => {
    const price = Number(form.price);
    if (!price || price <= 0) return toast.error("Enter your price");
    await act("apply", async () => { await customRequestsAPI.apply(id, { price, message: form.message.trim() || null, media }); setEditing(false); }, "Offer sent");
  };

  const payAndBook = async (a) => {
    const price = Number(a.price);
    const when = data?.request?.needed_by ? ` on ${data.request.needed_by}${data.request.needed_time ? ` at ${String(data.request.needed_time).slice(0, 5)}` : ""}` : "";
    const text = `Book ${a.provider_name || "this provider"} for ${money(price)}${when}? This becomes a normal booking: you pay to confirm it, and you can reschedule or cancel it from My bookings under the provider's booking rules.`;
    if (!window.confirm(text)) return;
    setBusy(`p${a.id}`);
    try { const r = await customRequestsAPI.bookOffer(a.id); navigate(`/bookings/${r.data.booking_id}`); }
    catch (e) { toast.error(errText(e, "Could not start the booking")); setBusy(null); }
  };

  if (data === null) return <Loader2 className="h-6 w-6 animate-spin mx-auto mt-16" />;
  if (data.error) return <div className="p-6 text-center"><Button onClick={() => navigate("/custom-requests")}>Back to requests</Button></div>;
  const r = data.request;
  const customer = data.role === "customer";
  const mine = !customer ? data.applications?.[0] : null;
  const showForm = !customer && (data.can_apply && (!mine || editing || mine.status !== "applied"));

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <div className="max-w-2xl mx-auto p-4 space-y-4" data-testid="custom-request-detail">
        <button type="button" onClick={() => navigate("/custom-requests")} className="flex items-center gap-1 text-sm text-gray-600"><ArrowLeft className="h-4 w-4" /> Custom requests</button>
        <RequestCard r={r} />

        {customer && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Offers ({data.applications.length})</h2>
              {(r.expired || r.status === "closed") && r.status !== "cancelled" && <Button size="sm" disabled={busy === "extend"} onClick={() => act("extend", () => customRequestsAPI.extend(id), "Request reopened for 7 more days")} data-testid="custom-extend">Extend 7 days</Button>}
              {r.status === "open" && !r.expired && <Button size="sm" variant="outline" disabled={busy === "close"} onClick={() => { if (window.confirm("Close this request? Providers will stop seeing it.")) act("close", () => customRequestsAPI.close(id), "Request closed"); }}>Close request</Button>}
            </div>
            {data.applications.length === 0 && <p className="text-sm text-gray-500">No offers yet. Providers who offer this service have been told. You will be notified when someone applies.</p>}
            {data.applications.map((a) => (
              <div key={a.id} className={`rounded-xl border bg-white p-4 ${a.status === "accepted" ? "ring-2 ring-green-500" : ""}`} data-testid="custom-applicant">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-semibold">{a.provider_name || "Provider"}</p><p className="text-lg font-bold text-purple-700">{money(a.price)}</p></div>
                  <span className="text-xs rounded-full bg-amber-50 text-amber-700 px-2 py-1">{APP_LABEL[a.status] || a.status}</span>
                </div>
                {a.message && <p className="text-sm mt-2 whitespace-pre-wrap">{a.message}</p>}
                <Gallery items={a.media} />
                <div className="flex flex-wrap gap-2 mt-3">
                  {a.provider_user_id && <Button size="sm" variant="ghost" onClick={() => navigate(`/provider/${a.provider_user_id}`)}>View profile</Button>}
                  {r.status === "open" && !r.expired && a.status !== "accepted" && <Button size="sm" disabled={busy === `a${a.id}`} onClick={() => act(`a${a.id}`, () => customRequestsAPI.accept(id, a.id), "Provider accepted")} data-testid="custom-accept">Accept</Button>}
                  {a.status === "applied" && <Button size="sm" variant="outline" disabled={busy === `d${a.id}`} onClick={() => act(`d${a.id}`, () => customRequestsAPI.decline(id, a.id), "Offer declined")}>Decline</Button>}
                  {a.status === "accepted" && !a.quote_id && !a.booking_id && <Button size="sm" disabled={busy === `p${a.id}`} onClick={() => payAndBook(a)} data-testid="custom-pay-book">Book</Button>}
                  {a.status === "accepted" && a.booking_id && <Button size="sm" onClick={() => navigate(`/bookings/${a.booking_id}`)} data-testid="custom-view-booking">View booking</Button>}
                  {a.status === "accepted" && a.quote_id && <Button size="sm" onClick={() => navigate(`/event-requests?quote=${a.quote_id}`)} data-testid="custom-view-job">View job &amp; payment</Button>}
                  {a.status === "accepted" && !a.quote_id && a.provider_user_id && <Button size="sm" variant="ghost" onClick={() => navigate(`/provider/${a.provider_user_id}`)} data-testid="custom-book">Book {a.provider_name || "provider"} instead</Button>}
                  {a.provider_auth_id && <ReportButton targetType="provider" targetId={a.provider_auth_id} label="Report" compact />}
                  {a.provider_auth_id && <BlockButton targetAuthId={a.provider_auth_id} label="provider" />}
                </div>
                {a.status === "accepted" && !a.quote_id && <p className="text-xs text-green-700 mt-2">Accepted. Chat to agree the details, then tap Pay &amp; book. Your deposit goes to the provider and the balance is held until the job is done.</p>}
                {a.status === "accepted" && a.quote_id && <p className="text-xs text-green-700 mt-2">Booked. Pay and track the job under My event requests.</p>}
                {a.status !== "declined" && <Chat app={a} startOpen={openChat && data.applications.length === 1} />}
              </div>
            ))}
          </>
        )}

        {!customer && (
          <>
            {data.has_payout_account === false && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="payout-needed">
                Add your payout account details before you apply.
                <div className="mt-2"><Button size="sm" onClick={() => setPayoutOpen(true)}>Add account details</Button></div>
                <PayoutAccountDialog open={payoutOpen} onOpenChange={setPayoutOpen} current={null} onSaved={() => { setPayoutOpen(false); load(); }} />
              </div>
            )}
            {mine && !showForm && (
              <div className="rounded-xl border bg-white p-4" data-testid="custom-my-offer">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-semibold">Your offer</p><p className="text-lg font-bold text-purple-700">{money(mine.price)}</p></div>
                  <span className="text-xs rounded-full bg-amber-50 text-amber-700 px-2 py-1">{APP_LABEL[mine.status] || mine.status}</span>
                </div>
                {mine.message && <p className="text-sm mt-2 whitespace-pre-wrap">{mine.message}</p>}
                <Gallery items={mine.media} />
                {mine.status === "accepted" && <p className="text-xs text-green-700 mt-2">You were chosen. Chat to agree the details. The customer will book you in iStylist so you are paid safely.</p>}
                {mine.status === "applied" && r.status === "open" && (
                  <div className="flex gap-2 mt-3">
                    <Button size="sm" variant="outline" onClick={() => { setForm({ price: String(mine.price), message: mine.message || "" }); setMedia(mine.media || []); setEditing(true); }}>Edit offer</Button>
                    <Button size="sm" variant="outline" disabled={busy === "withdraw"} onClick={() => { if (window.confirm("Withdraw your offer?")) act("withdraw", () => customRequestsAPI.withdraw(id), "Offer withdrawn"); }}>Withdraw</Button>
                  </div>
                )}
                {mine.status === "accepted" && mine.quote_id && <Button size="sm" className="mt-3" onClick={() => navigate(`/event-requests?as=provider&quote=${mine.quote_id}`)} data-testid="custom-open-job">Open job</Button>}
                {["applied", "accepted"].includes(mine.status) && <Chat app={mine} startOpen={openChat} />}
              </div>
            )}
            {showForm && (
              <div className="rounded-xl border bg-white p-4 space-y-3" data-testid="custom-apply-form">
                <p className="font-semibold">{mine && mine.status === "applied" ? "Edit your offer" : "Apply with your price"}</p>
                <div><label className="text-xs text-gray-600">Your price (₦)</label><Input type="number" min="0" value={form.price} onChange={(e) => setForm((x) => ({ ...x, price: e.target.value }))} data-testid="custom-price" /></div>
                <YouReceiveHint amount={form.price} kind="job" />
                <div><label className="text-xs text-gray-600">Message to the customer</label><Textarea rows={4} maxLength={1500} value={form.message} onChange={(e) => setForm((x) => ({ ...x, message: e.target.value }))} placeholder="Say how you would do it and when you are free." /></div>
                <MoodBoardPicker items={media} setItems={setMedia} maxPhotos={4} allowVideo={false} label="Sample photos (optional)" hint="Show past work that matches this request." />
                <div className="flex gap-2">
                  <Button onClick={apply} disabled={busy === "apply" || data.has_payout_account === false} data-testid="custom-apply">{busy === "apply" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send offer"}</Button>
                  {editing && <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>}
                </div>
                <p className="text-[11px] text-gray-400">Phone numbers, emails and links can’t be shared.</p>
              </div>
            )}
            {!mine && !showForm && (r.status !== "open" || r.expired) && <p className="text-sm text-gray-500">{r.expired ? "This request has expired and is no longer taking offers." : "This request is closed."}</p>}
            {r.customer_auth_id && (
              <div className="flex flex-wrap gap-2 pt-2">
                <ReportButton targetType="customer" targetId={r.customer_auth_id} label="Report this request" compact />
                <BlockButton targetAuthId={r.customer_auth_id} label="customer" />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
