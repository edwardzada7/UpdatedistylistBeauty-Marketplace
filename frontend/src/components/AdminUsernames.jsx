import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { adminUsernameAPI } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const errText = (e, fallback) => {
  const d = e?.response?.data?.detail;
  return typeof d === "string" ? d : d?.[0]?.msg || fallback;
};

/** Dashboard card: protect @usernames from being claimed, and give an official name to an account. */
export default function AdminUsernames({ adminKey }) {
  const [rows, setRows] = useState([]);
  const [builtIn, setBuiltIn] = useState(0);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [email, setEmail] = useState("");
  const [uname, setUname] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    if (!adminKey) return;
    adminUsernameAPI.list(adminKey).then((r) => { setRows(r.data.reserved || []); setBuiltIn(r.data.built_in_count || 0); setErr(""); }).catch((e) => setErr(errText(e, "Could not load")));
  }, [adminKey]);
  useEffect(load, [load]);

  const reserve = async () => {
    if (!name.trim()) return;
    try {
      const r = await adminUsernameAPI.reserve(adminKey, name.trim(), note.trim());
      toast.success(r.data.already_used_by ? `Reserved. Note: @${r.data.name} is already used by ${r.data.already_used_by}` : `@${r.data.name} reserved`);
      setName(""); setNote(""); load();
    } catch (e) { toast.error(errText(e, "Could not reserve")); }
  };
  const remove = async (n) => {
    try { await adminUsernameAPI.remove(adminKey, n); load(); } catch (e) { toast.error(errText(e, "Could not remove")); }
  };
  const assign = async () => {
    if (!email.trim() || !uname.trim()) return;
    try {
      const r = await adminUsernameAPI.assign(adminKey, email.trim(), uname.trim());
      toast.success(`@${r.data.username} given to ${email.trim()}`);
      setEmail(""); setUname("");
    } catch (e) { toast.error(errText(e, "Could not assign")); }
  };

  return (
    <div className="mb-6 rounded-xl border bg-white p-4" data-testid="admin-usernames">
      <h2 className="font-semibold mb-1">Reserved @usernames</h2>
      <p className="text-xs text-gray-600 mb-3">{builtIn} names are already protected by the app (brand, staff, support, payments, and look-alikes). Add more here. Nobody can claim a reserved name.</p>
      {err && <p className="text-sm text-red-600 mb-2">{err}</p>}
      <div className="flex gap-2 mb-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="@name to reserve" className="h-9" />
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="h-9" />
        <Button size="sm" onClick={reserve}>Reserve</Button>
      </div>
      <div className="flex flex-wrap gap-2 mb-4">
        {rows.map((r) => (
          <span key={r.name} className="inline-flex items-center gap-1 text-xs bg-gray-100 rounded-full px-2 py-1" title={r.note || ""}>
            @{r.name}
            <button type="button" aria-label={`Unreserve ${r.name}`} onClick={() => remove(r.name)} className="text-gray-500 hover:text-red-600">x</button>
          </span>
        ))}
        {rows.length === 0 && !err && <span className="text-xs text-gray-500">No names added yet.</span>}
      </div>
      <p className="text-sm font-medium mb-1">Give an official name to an account</p>
      <div className="flex gap-2">
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Account email" className="h-9" />
        <Input value={uname} onChange={(e) => setUname(e.target.value)} placeholder="@username" className="h-9" />
        <Button size="sm" onClick={assign}>Assign</Button>
      </div>
    </div>
  );
}
