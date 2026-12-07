import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminEmailAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Dashboard card: can the server send email (guest tickets, group invites, shop receipts)? Send a test and see why not. */
export default function AdminEmailCheck({ adminKey }) {
  const [status, setStatus] = useState(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!adminKey) return;
    adminEmailAPI.status(adminKey).then((r) => setStatus(r.data)).catch(() => setStatus({ failed: true }));
  }, [adminKey]);

  const send = async () => {
    if (!to.trim()) return toast.error("Type an email address to test with");
    try {
      setBusy(true);
      const r = await adminEmailAPI.test(adminKey, to.trim());
      setResult(r.data);
    } catch (e) {
      setResult({ ok: false, detail: e?.response?.data?.detail?.[0]?.msg || e?.response?.data?.detail || "The test could not run" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-6 rounded-xl border bg-white p-4" data-testid="admin-email-check">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold">Email check</h2>
        {status && !status.failed && (
          <span className={`text-xs px-2 py-0.5 rounded-full ${status.configured ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>{status.configured ? `Set up (${status.provider})` : "Not set up"}</span>
        )}
      </div>
      {status?.failed && <p className="text-sm text-red-600">Could not read the email settings.</p>}
      {status && !status.failed && (
        <>
          <p className="text-xs text-gray-600 mb-2">Sending as: {status.sender}</p>
          {!status.configured && <p className="text-sm text-red-700 mb-2">Guest tickets, group invitations and shop receipts cannot be emailed yet. In Railway add RESEND_API_KEY and EMAIL_FROM, then redeploy.</p>}
          <div className="flex gap-2">
            <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Send a test to..." className="h-9" />
            <Button size="sm" onClick={send} disabled={busy}>{busy ? "Sending..." : "Send test"}</Button>
          </div>
          {result && <p className={`text-sm mt-2 ${result.ok ? "text-green-700" : "text-red-700"}`}>{result.ok ? "Sent. Check that inbox (and spam)." : "Not sent. "}{!result.ok && result.detail}</p>}
        </>
      )}
    </div>
  );
}
