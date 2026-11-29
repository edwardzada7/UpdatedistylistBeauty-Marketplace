import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { payoutAPI } from "@/services/api";

/** Add or change the saved payout bank account. The account name comes from the bank, not from the user. */
export default function PayoutAccountDialog({ open, onOpenChange, current, onSaved }) {
  const [banks, setBanks] = useState([]);
  const [bankCode, setBankCode] = useState("");
  const [number, setNumber] = useState("");
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [found, setFound] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setBankCode(current?.bank_code || "");
    setNumber(current?.account_number || "");
    setFound(null);
    setError("");
    payoutAPI.banks().then((r) => setBanks(r.data.banks || [])).catch(() => setError("Couldn't load the bank list. Please try again."));
  }, [open, current]);

  useEffect(() => {
    setFound(null);
    setError("");
    if (!bankCode || number.length !== 10) return undefined;
    let cancelled = false;
    setChecking(true);
    payoutAPI.resolve(bankCode, number)
      .then((r) => { if (!cancelled) setFound(r.data); })
      .catch((e) => { if (!cancelled) setError(typeof e?.response?.data?.detail === "string" ? e.response.data.detail : "Couldn't verify the account"); })
      .finally(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, [bankCode, number]);

  const save = async () => {
    setSaving(true);
    try {
      const r = await payoutAPI.saveAccount(bankCode, number);
      toast.success("Payout account saved");
      onSaved?.(r.data.account);
      onOpenChange(false);
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not save the account");
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{current ? "Change payout account" : "Add payout account"}</DialogTitle>
          <DialogDescription>Your withdrawals are paid to this account. We confirm the account name with your bank.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="payout-bank">Bank</Label>
            <select id="payout-bank" value={bankCode} onChange={(e) => setBankCode(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="payout-bank-select">
              <option value="">Select your bank</option>
              {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="payout-number">Account number</Label>
            <Input id="payout-number" inputMode="numeric" maxLength={10} value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="10-digit account number" data-testid="payout-number-input" />
          </div>
          {checking && <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Checking with your bank...</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}
          {found && (
            <div className="rounded-lg border bg-green-50 p-3 text-sm" data-testid="payout-resolved">
              <p className="flex items-center gap-2 font-medium text-green-800"><CheckCircle2 className="h-4 w-4" />{found.account_name}</p>
              {found.name_match === false && (
                <p className="mt-2 flex items-start gap-2 text-amber-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This name doesn't match the name on your ID verification. Payouts may be delayed for checks. Use an account in your own name.</p>
              )}
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={!found || saving} data-testid="payout-save-btn">{saving ? "Saving..." : "Save account"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
