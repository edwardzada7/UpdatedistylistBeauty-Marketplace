import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { adminStaffAPI } from "@/services/api";
import { ROLE_LABELS } from "@/constants/adminAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const ROLE_HELP = {
  finance: "Withdrawals, payouts, earnings, financial settings",
  support: "Look up users and bookings, disputes, no-shows, reports, tickets",
  verification: "ID checks (KYC) and certificates",
  content: "Ads, reserved usernames, legal text, themes, broadcasts, events, shop content",
};
const errText = (e, fallback) => {
  const d = e?.response?.data?.detail;
  return typeof d === "string" ? d : d?.[0]?.msg || fallback;
};

/** Owner only: add staff, choose their role, switch access off, and read the audit log. */
export default function AdminStaff({ adminKey }) {
  const [staff, setStaff] = useState([]);
  const [roles, setRoles] = useState(["finance", "support", "verification", "content"]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("support");
  const [log, setLog] = useState(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    if (!adminKey) return;
    adminStaffAPI.list(adminKey).then((r) => { setStaff(r.data.staff || []); setRoles(r.data.roles || roles); setErr(""); }).catch((e) => setErr(errText(e, "Could not load staff")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminKey]);
  useEffect(load, [load]);

  const add = async () => {
    if (!email.trim()) return;
    try { await adminStaffAPI.add(adminKey, email.trim(), role); toast.success("Staff member saved"); setEmail(""); load(); } catch (e) { toast.error(errText(e, "Could not add")); }
  };
  const change = async (s, body) => {
    try { await adminStaffAPI.update(adminKey, s.id, body); load(); } catch (e) { toast.error(errText(e, "Could not update")); }
  };
  const showLog = async () => {
    try { const r = await adminStaffAPI.audit(adminKey, 100); setLog(r.data.entries || []); } catch (e) { toast.error(errText(e, "Could not load the log")); }
  };

  return (
    <div className="mb-6 rounded-xl border bg-white p-4" data-testid="admin-staff">
      <div className="flex items-center justify-between mb-1">
        <h2 className="font-semibold">Staff and roles</h2>
        <Button size="sm" variant="outline" onClick={showLog}>Activity log</Button>
      </div>
      <p className="text-xs text-gray-600 mb-3">Staff sign in with their own iStylist email and password (Admin login, "Staff sign in"). They must already have an account in the app. Only you, with the owner key, can manage staff.</p>
      {err && <p className="text-sm text-red-600 mb-2">{err}</p>}

      <div className="flex flex-wrap gap-2 mb-1">
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their account email" className="h-9 max-w-xs" />
        <select value={role} onChange={(e) => setRole(e.target.value)} className="h-9 rounded-md border px-2 text-sm">
          {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>)}
        </select>
        <Button size="sm" onClick={add}>Add / update</Button>
      </div>
      <p className="text-xs text-gray-500 mb-3">{ROLE_HELP[role]}</p>

      <div className="space-y-2 mb-2">
        {staff.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-2 border rounded-lg p-2">
            <div className="flex-1 min-w-[160px]">
              <p className="text-sm font-medium">{s.name || s.email}</p>
              <p className="text-xs text-gray-600">{s.email}</p>
            </div>
            <select value={s.role} onChange={(e) => change(s, { role: e.target.value })} className="h-8 rounded-md border px-2 text-sm">
              {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>)}
            </select>
            <Button size="sm" variant="outline" onClick={() => change(s, { active: !s.active })}>{s.active ? "Remove access" : "Restore access"}</Button>
            {!s.active && <span className="text-xs text-red-600">No access</span>}
          </div>
        ))}
        {staff.length === 0 && !err && <p className="text-xs text-gray-500">No staff yet.</p>}
      </div>

      {log && (
        <div className="mt-3 max-h-72 overflow-auto border rounded-lg">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-left"><tr><th className="p-2">When</th><th className="p-2">Who</th><th className="p-2">Action</th><th className="p-2">Result</th></tr></thead>
            <tbody>
              {log.map((l) => (
                <tr key={l.id} className="border-t">
                  <td className="p-2 whitespace-nowrap">{new Date(l.created_at).toLocaleString()}</td>
                  <td className="p-2">{l.actor} <span className="text-gray-500">({ROLE_LABELS[l.role] || l.role})</span></td>
                  <td className="p-2 font-mono">{l.method} {l.path.replace("/api/admin/", "")}</td>
                  <td className="p-2">{l.status}</td>
                </tr>
              ))}
              {log.length === 0 && <tr><td className="p-2 text-gray-500" colSpan={4}>Nothing recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
