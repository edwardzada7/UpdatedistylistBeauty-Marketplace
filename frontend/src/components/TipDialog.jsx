import { useEffect, useState } from "react";
import { Loader2, Heart } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { tipsAPI } from "@/services/api";

const money = (n) => `₦${Number(n || 0).toLocaleString()}`;
const PERCENTS = [5, 10, 15];
const FIXED = [500, 1000, 2000];

/**
 * "Say thanks with a tip". Pass bookingId or quoteId, and `total` (the booking or job amount) so the % chips show amounts.
 * The tip comes out of the customer's wallet and goes 100% to the provider, with a note and an optional staff member.
 */
export default function TipDialog({ open, onOpenChange, bookingId, quoteId, total, onSent }) {
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [staffId, setStaffId] = useState("");
  const [busy, setBusy] = useState(false);
  const [lowFunds, setLowFunds] = useState(false);

  useEffect(() => {
    if (!open) return;
    setInfo(null); setAmount(""); setNote(""); setLowFunds(false);
    tipsAPI.info({ booking_id: bookingId, quote_id: quoteId })
      .then((r) => { setInfo(r.data); setStaffId(r.data?.assigned_staff_id ? String(r.data.assigned_staff_id) : ""); })
      .catch(() => setInfo({ eligible: false, reason: "Could not load the tip details. Please try again." }));
  }, [open, bookingId, quoteId]);

  const send = async () => {
    const value = Number(amount);
    if (!value || value < (info?.min || 100)) return toast.error(`The smallest tip is ${money(info?.min || 100)}`);
    setBusy(true); setLowFunds(false);
    try {
      await tipsAPI.send({ booking_id: bookingId || undefined, quote_id: quoteId || undefined, amount: value, note: note.trim() || undefined, staff_id: staffId ? Number(staffId) : undefined });
      toast.success("Tip sent. Thank you!");
      onSent && onSent();
      onOpenChange(false);
    } catch (e) {
      const d = e?.response?.data?.detail;
      if (e?.response?.status === 402) setLowFunds(true);
      toast.error(typeof d === "string" ? d : "Could not send the tip");
    } finally { setBusy(false); }
  };

  const chips = [
    ...(total ? PERCENTS.map((p) => ({ key: `p${p}`, label: `${p}% · ${money(Math.round((total * p) / 100))}`, value: Math.round((total * p) / 100) })) : []),
    ...FIXED.map((v) => ({ key: `f${v}`, label: money(v), value: v })),
  ].filter((c) => c.value >= (info?.min || 100));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="tip-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Heart className="h-4 w-4 text-pink-500" /> Say thanks with a tip</DialogTitle>
          <DialogDescription>{info?.provider_name ? `100% goes to ${info.provider_name}. It comes out of your wallet.` : "100% goes to the provider. It comes out of your wallet."}</DialogDescription>
        </DialogHeader>
        {info === null ? <Loader2 className="h-5 w-5 animate-spin mx-auto my-6" /> : !info.eligible ? (
          <p className="text-sm text-gray-600 py-4" data-testid="tip-unavailable">{info.reason || "Tipping is not available right now."}</p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {chips.map((c) => <Button key={c.key} type="button" size="sm" variant={Number(amount) === c.value ? "default" : "outline"} onClick={() => setAmount(String(c.value))}>{c.label}</Button>)}
            </div>
            <div>
              <label className="text-xs text-gray-600">Amount (₦)</label>
              <Input type="number" min={info.min} max={info.max} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`Other amount, from ${money(info.min)}`} data-testid="tip-amount" />
            </div>
            {info.staff?.length > 0 && (
              <div>
                <label className="text-xs text-gray-600">Who is this for?</label>
                <select className="w-full border rounded-md h-10 px-2 text-sm bg-white" value={staffId} onChange={(e) => setStaffId(e.target.value)} data-testid="tip-staff">
                  <option value="">Whole team / anyone</option>
                  {info.staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.role ? ` · ${s.role}` : ""}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className="text-xs text-gray-600">Add a note (optional)</label>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={3} placeholder="e.g. For Amaka, thank you for the lovely braids" data-testid="tip-note" />
              <p className="text-[11px] text-gray-500 mt-1">{info.staff?.length ? "Use the note to say who should receive it if it is for someone specific. " : ""}No phone numbers or links.</p>
            </div>
            {lowFunds && (
              <div className="rounded-md bg-amber-50 border border-amber-300 p-2 text-sm text-amber-900">
                Your wallet balance is too low. <Button size="sm" className="ml-2" onClick={() => navigate("/wallet")}>Top up wallet</Button>
              </div>
            )}
            <Button className="w-full" disabled={busy} onClick={send} data-testid="tip-send">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : `Send tip${Number(amount) ? ` · ${money(amount)}` : ""}`}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
