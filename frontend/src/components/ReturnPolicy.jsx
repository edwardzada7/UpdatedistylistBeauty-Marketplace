import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { profileExtrasAPI } from "@/services/api";

const daysText = (d) => (d > 0 ? `Return window: ${d} day${d === 1 ? "" : "s"} after delivery` : "No returns, except damaged or wrong items");

/** Shown to shoppers on a product page. */
export function ReturnPolicyView({ sellerAuthId }) {
  const [policy, setPolicy] = useState(null);
  useEffect(() => {
    if (!sellerAuthId) return;
    let live = true;
    profileExtrasAPI.returnPolicy(sellerAuthId).then((r) => live && setPolicy(r.data)).catch(() => {});
    return () => { live = false; };
  }, [sellerAuthId]);
  if (!policy) return null;
  return (
    <div className="mt-6 rounded-lg border bg-white p-3" data-testid="return-policy">
      <p className="flex items-center gap-2 text-sm font-semibold"><RotateCcw className="h-4 w-4 text-purple-600" /> Return policy</p>
      <p className="text-xs text-gray-500 mt-1">{daysText(policy.window_days)}</p>
      <p className="text-sm text-gray-700 mt-2 whitespace-pre-line">{policy.policy}</p>
    </div>
  );
}

/** Lets a provider set the policy shown on all their products. */
export function ReturnPolicyEditor() {
  const [text, setText] = useState("");
  const [days, setDays] = useState("7");
  const [isDefault, setIsDefault] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    profileExtrasAPI.myReturnPolicy().then((r) => {
      setText(r.data.is_default ? "" : r.data.policy);
      setDays(String(r.data.window_days));
      setIsDefault(r.data.is_default);
    }).catch(() => {});
  }, []);
  const save = async () => {
    const n = parseInt(days, 10);
    if (Number.isNaN(n) || n < 0 || n > 30) { toast.error("Return window must be 0 to 30 days"); return; }
    setSaving(true);
    try {
      const r = await profileExtrasAPI.setReturnPolicy({ policy: text, window_days: n });
      setIsDefault(r.data.is_default);
      toast.success("Return policy saved");
    } catch (e) {
      toast.error(e?.friendlyMessage || "Could not save your return policy");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mb-4 rounded-lg border bg-white p-4 space-y-3" data-testid="return-policy-editor">
      <p className="flex items-center gap-2 font-semibold"><RotateCcw className="h-4 w-4 text-purple-600" /> Your return policy</p>
      <p className="text-xs text-gray-500">Shoppers see this on every product you sell. {isDefault ? "You are using the iStylist default until you save your own." : ""}</p>
      <div className="flex items-center gap-2">
        <label className="text-sm" htmlFor="return-days">Return window (days, 0 = no returns)</label>
        <Input id="return-days" type="number" min="0" max="30" value={days} onChange={(e) => setDays(e.target.value)} className="w-20" />
      </div>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1500} placeholder="Leave empty to use the default policy. Example: Returns accepted within 7 days if the item is damaged or wrong. Unused items only." />
      <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving..." : "Save return policy"}</Button>
    </div>
  );
}
