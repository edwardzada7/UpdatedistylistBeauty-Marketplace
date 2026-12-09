import { useEffect, useState } from "react";
import { toast } from "sonner";
import api from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Claim or change your @username (3-20 letters, numbers, dots, underscores; one change every 30 days). */
const UsernameCard = () => {
  const [current, setCurrent] = useState(null);
  const [after, setAfter] = useState(null);
  const [value, setValue] = useState("");
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get("/username/me").then((r) => {
      setCurrent(r.data?.username || null);
      setAfter(r.data?.can_change_after || null);
      setValue(r.data?.username || "");
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const n = value.trim().replace(/^@/, "").toLowerCase();
    if (!n || n === current) { setStatus(null); return undefined; }
    const t = setTimeout(() => {
      api.get("/username/check", { params: { name: n } }).then((r) => setStatus(r.data)).catch(() => setStatus(null));
    }, 400);
    return () => clearTimeout(t);
  }, [value, current]);

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.post("/username/claim", { username: value });
      setCurrent(r.data.username);
      // Tell the prompt / dashboard card on the page so they update at once.
      try { window.dispatchEvent(new CustomEvent("istylist:username", { detail: r.data.username })); } catch (_) { /* ignore */ }
      api.get("/username/me").then((m) => setAfter(m.data?.can_change_after || null)).catch(() => setAfter(null));
      toast.success(`You are now @${r.data.username}`);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not save your username");
    } finally {
      setSaving(false);
    }
  };

  const locked = !!after;
  return (
    <div className="mb-3 rounded-xl border border-gray-200 bg-white p-4" data-testid="username-card">
      <p className="text-sm font-semibold text-gray-900">Your @username</p>
      <p className="text-xs text-gray-500 mb-2">People can find you by it. You can change it once every 30 days.</p>
      <div className="flex gap-2">
        <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="@yourname" maxLength={21} disabled={locked} />
        <Button onClick={save} disabled={saving || locked || !value.trim() || value.trim().replace(/^@/, "").toLowerCase() === current || (status && !status.available)}>
          {current ? "Change" : "Claim"}
        </Button>
      </div>
      {status && <p className={`text-xs mt-1 ${status.available ? "text-green-600" : "text-red-600"}`}>{status.available ? "Available" : status.reason}</p>}
      {locked && <p className="text-xs text-gray-500 mt-1">You can change it again after {String(after).slice(0, 10)}.</p>}
    </div>
  );
};

export default UsernameCard;
