import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { customRequestsAPI } from "@/services/api";
import PayoutAccountDialog from "@/components/PayoutAccountDialog";

const money = (n) => `₦${Number(n || 0).toLocaleString()}`;
const APP_LABEL = { applied: "Offer sent", accepted: "Accepted", declined: "Not chosen", withdrawn: "Withdrawn" };
const REQ_LABEL = { open: "Open", closed: "Closed", cancelled: "Cancelled" };

function Row({ onClick, title, sub, badge, unread }) {
  return (
    <button type="button" onClick={onClick} className="w-full text-left rounded-xl border bg-white p-4 mb-3 hover:shadow-sm" data-testid="custom-row">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="font-semibold truncate">{title}</p><p className="text-sm text-gray-600">{sub}</p></div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-xs rounded-full bg-purple-50 text-purple-700 px-2 py-1 whitespace-nowrap">{badge}</span>
          {unread > 0 && <span className="text-[11px] rounded-full bg-pink-600 text-white px-2 py-0.5">{unread} new</span>}
        </div>
      </div>
    </button>
  );
}

/** Customers: their requests. Providers: requests for their services and the offers they sent. */
export default function CustomRequestsScreen() {
  const navigate = useNavigate();
  const { isProvider } = useAuth();
  const [tab, setTab] = useState(isProvider ? "inbox" : "mine");
  const [rows, setRows] = useState(null);
  const [meta, setMeta] = useState({});
  const [payoutOpen, setPayoutOpen] = useState(false);

  const load = useCallback(async () => {
    setRows(null);
    try {
      if (tab === "inbox") { const r = await customRequestsAPI.inbox(); setRows(r.data?.requests || []); setMeta(r.data || {}); }
      else if (tab === "applied") { const r = await customRequestsAPI.applied(); setRows(r.data || []); }
      else { const r = await customRequestsAPI.mine(); setRows(r.data || []); }
    } catch { setRows([]); }
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const tabs = isProvider ? [["inbox", "Requests for you"], ["applied", "My offers"]] : [["mine", "My requests"]];
  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      <div className="max-w-2xl mx-auto p-4" data-testid="custom-requests">
        <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-gray-600 mb-3"><ArrowLeft className="h-4 w-4" /> Back</button>
        <div className="flex items-center justify-between gap-2 mb-1">
          <h1 className="text-xl font-bold">Custom requests</h1>
          {!isProvider && <Button size="sm" onClick={() => navigate("/custom-request/new")} data-testid="custom-new"><Plus className="h-4 w-4 mr-1" /> New request</Button>}
        </div>
        <p className="text-sm text-gray-600 mb-4">{isProvider ? "Customers post what they need. Apply with your price, chat, and get chosen." : "Post what you need and providers send you offers. Chat with them, then accept the ones you like."}</p>
        {tabs.length > 1 && (
          <div className="flex gap-2 flex-wrap mb-4">
            {tabs.map(([k, l]) => <Button key={k} size="sm" variant={tab === k ? "default" : "outline"} onClick={() => setTab(k)}>{l}</Button>)}
          </div>
        )}
        {isProvider && tab === "inbox" && meta.has_payout_account === false && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="payout-needed">
            Add your payout account details before you apply. Payments are paid out to that account.
            <div className="mt-2"><Button size="sm" onClick={() => setPayoutOpen(true)}>Add account details</Button></div>
          </div>
        )}
        <PayoutAccountDialog open={payoutOpen} onOpenChange={setPayoutOpen} current={null} onSaved={() => { setPayoutOpen(false); load(); }} />
        {rows === null ? <Loader2 className="h-6 w-6 animate-spin mx-auto mt-10" /> : rows.length === 0 ? (
          <p className="text-center text-gray-500 mt-10">
            {tab === "inbox" ? (meta.services?.length ? "No open requests for your services right now." : "Switch on services in My Services to see requests for them.")
              : tab === "applied" ? "You have not sent any offers yet." : "You have not posted a request yet. Tap New request to start."}
          </p>
        ) : tab === "mine" ? rows.map((r) => (
          <Row key={r.id} onClick={() => navigate(`/custom-requests/${r.id}`)} title={r.title} sub={`${r.service_name || "Service"} · ${r.applicant_count} offer${r.applicant_count === 1 ? "" : "s"}${r.accepted_count ? ` · ${r.accepted_count} accepted` : ""}`} badge={REQ_LABEL[r.status] || r.status} unread={r.unread} />
        )) : tab === "inbox" ? rows.map((r) => (
          <Row key={r.id} onClick={() => navigate(`/custom-requests/${r.id}`)} title={r.title} sub={`${r.service_name || "Service"}${r.area ? ` · ${r.area}` : ""}${r.budget ? ` · budget ${money(r.budget)}` : ""}`}
            badge={r.my_application ? (APP_LABEL[r.my_application.status] || "Applied") : "New"} unread={r.my_application?.unread} />
        )) : rows.map((a) => (
          <Row key={a.id} onClick={() => navigate(`/custom-requests/${a.request_id}`)} title={a.request.title} sub={`${money(a.price)} · ${a.request.service_name || "Service"}`} badge={APP_LABEL[a.status] || a.status} unread={a.unread} />
        ))}
      </div>
    </div>
  );
}
