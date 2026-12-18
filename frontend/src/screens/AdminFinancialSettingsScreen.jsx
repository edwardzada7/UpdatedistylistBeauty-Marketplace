import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Loader2, Save, Settings as SettingsIcon, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { settingsAPI } from "@/services/api";
import { Switch } from "@/components/ui/switch";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";
import { currencySymbol } from "@/utils/money";

const CURRENCY = currencySymbol();

export default function AdminFinancialSettingsScreen() {
  const navigate = useNavigate();
  const [adminKey] = useState(() => sessionStorage.getItem(ADMIN_KEY_STORAGE) || "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // form state
  const [feePercentage, setFeePercentage] = useState("0");
  const [minWithdrawal, setMinWithdrawal] = useState("0");
  const [maxWithdrawal, setMaxWithdrawal] = useState(""); // empty = no max
  const [shopCommissionPercentage, setShopCommissionPercentage] = useState("0");
  const [feeFlat, setFeeFlat] = useState("0");
  const [bookingCommission, setBookingCommission] = useState("0");
  const [vatEnabled, setVatEnabled] = useState(false);
  const [vatPercentage, setVatPercentage] = useState("7.5");
  const [vatMode, setVatMode] = useState("inclusive");
  const [summaryMonth, setSummaryMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    if (!adminKey) {
      navigate("/admin", { replace: true });
    }
  }, [adminKey, navigate]);

  const load = useCallback(async () => {
    if (!adminKey) return;
    try {
      setLoading(true);
      const res = await settingsAPI.adminGetFinancial(adminKey);
      const wf = res.data?.withdrawal_fee || {};
      setFeePercentage(String(wf.fee_percentage ?? 0));
      setFeeFlat(String(wf.fee_flat ?? 0));
      setBookingCommission(String(wf.booking_commission_percentage ?? 0));
      setMinWithdrawal(String(wf.min_withdrawal ?? 0));
      setVatEnabled(!!wf.vat_enabled);
      setVatPercentage(String(wf.vat_percentage ?? 7.5));
      setVatMode(wf.vat_mode === "added" ? "added" : "inclusive");
      setMaxWithdrawal(wf.max_withdrawal == null ? "" : String(wf.max_withdrawal));
      setShopCommissionPercentage(String(res.data?.shop?.commission_percentage ?? wf.shop_commission_percentage ?? 0));
    } catch (err) {
      if (err?.response?.status === 401) {
        sessionStorage.removeItem(ADMIN_KEY_STORAGE);
        navigate("/admin", { replace: true });
        return;
      }
      toast.error(err?.response?.data?.detail || "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, [adminKey, navigate]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!adminKey) return;
    setSummary(null);
    settingsAPI.feesSummary(adminKey, summaryMonth).then((r) => setSummary(r.data)).catch(() => setSummary({ error: true }));
  }, [adminKey, summaryMonth]);

  const handleSave = async () => {
    const feePct = parseFloat(feePercentage);
    const minW = parseFloat(minWithdrawal);
    const maxW = maxWithdrawal === "" ? 0 : parseFloat(maxWithdrawal);
    const shopPct = parseFloat(shopCommissionPercentage);
    const flat = parseFloat(feeFlat);
    const bookingPct = parseFloat(bookingCommission);
    if (isNaN(flat) || flat < 0) {
      toast.error("Flat withdrawal fee must be 0 or greater");
      return;
    }
    if (isNaN(bookingPct) || bookingPct < 0 || bookingPct > 100) {
      toast.error("Booking commission must be between 0 and 100");
      return;
    }
    // Client-side validation
    if (isNaN(feePct) || feePct < 0 || feePct > 100) {
      toast.error("Fee percentage must be between 0 and 100");
      return;
    }
    if (isNaN(minW) || minW < 0) {
      toast.error("Minimum withdrawal must be 0 or greater");
      return;
    }
    if (maxWithdrawal !== "" && (isNaN(maxW) || maxW < 0)) {
      toast.error("Maximum withdrawal must be 0 or greater (leave blank for no limit)");
      return;
    }
    if (maxWithdrawal !== "" && maxW > 0 && maxW < minW) {
      toast.error("Maximum cannot be less than minimum");
      return;
    }
    if (isNaN(shopPct) || shopPct < 0 || shopPct > 100) {
      toast.error("Shop commission percentage must be between 0 and 100");
      return;
    }
    const vatPct = parseFloat(vatPercentage);
    if (isNaN(vatPct) || vatPct < 0 || vatPct > 30) {
      toast.error("VAT rate must be between 0 and 30");
      return;
    }

    setSaving(true);
    try {
      await settingsAPI.adminUpdateFinancial(adminKey, {
        fee_percentage: feePct,
        fee_flat: flat,
        booking_commission_percentage: bookingPct,
        min_withdrawal: minW,
        max_withdrawal: maxW,
        enabled: true,
        shop_commission_percentage: shopPct,
        vat_enabled: vatEnabled,
        vat_percentage: vatPct,
        vat_mode: vatMode,
      });
      toast.success("Financial settings saved");
      await load();
    } catch (err) {
      if (err?.response?.status === 503) {
        toast.error("Run phase7_withdrawal_fees.sql migration in Supabase first.");
      } else {
        toast.error(err?.response?.data?.detail || "Failed to save settings");
      }
    } finally {
      setSaving(false);
    }
  };

  // Live preview using ₦10,000 as example
  // Live preview: always reflects what is typed in the form (not only what was saved)
  const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const previewGross = 10000;
  const previewPct = num(feePercentage);
  const previewFlat = num(feeFlat);
  const previewFee = Math.min(previewGross, Math.round((previewGross * (previewPct / 100) + previewFlat) * 100) / 100);
  const previewNet = Math.round((previewGross - previewFee) * 100) / 100;
  const bookingPct = num(bookingCommission);
  const bookingCut = Math.round(previewGross * (bookingPct / 100) * 100) / 100;
  const shopPctPreview = num(shopCommissionPercentage);
  const shopCut = Math.round(previewGross * (shopPctPreview / 100) * 100) / 100;
  const minW = num(minWithdrawal);
  const maxW = num(maxWithdrawal);
  const money = (n) => `${CURRENCY}${n.toLocaleString()}`;

  // Same maths as the backend (vat_fees.compute_fee): VAT only ever applies to iStylist's fee
  const vatRate = num(vatPercentage) / 100;
  const exFee = Math.round(previewGross * (bookingPct / 100) * 100) / 100;
  const exVat = vatEnabled && exFee > 0 && vatRate > 0
    ? Math.round((vatMode === "added" ? exFee * vatRate : (exFee * vatRate) / (1 + vatRate)) * 100) / 100
    : 0;
  const exProvider = Math.max(0, Math.round((previewGross - exFee - (vatMode === "added" ? exVat : 0)) * 100) / 100);
  const shiftMonth = (delta) => {
    const [y, m] = summaryMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setSummaryMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b">
        <div className="container mx-auto px-4 py-4 flex items-center gap-4">
          <Button variant="ghost" size="sm" onClick={() => navigate("/admin/dashboard")} data-testid="back-to-admin-btn">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-2">
            <SettingsIcon className="h-5 w-5 text-purple-600" />
            <h1 className="text-xl font-bold">Financial Settings</h1>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 max-w-2xl">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
          </div>
        ) : (
          <div className="space-y-6">
            <Card data-testid="financial-settings-card">
              <CardHeader>
                <CardTitle className="text-base">Withdrawal Fees</CardTitle>
                <CardDescription>
                  Configure how providers are charged on payout requests.
                  Changes apply to <strong>new</strong> withdrawal requests only.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <Label htmlFor="fee-pct">Withdrawal Fee (%)</Label>
                  <Input
                    id="fee-pct"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={feePercentage}
                    onChange={(e) => setFeePercentage(e.target.value)}
                    className="mt-2"
                    data-testid="fee-percentage-input"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Applied to the gross withdrawal amount. 0% disables the fee.
                  </p>
                </div>

                <div>
                  <Label htmlFor="fee-flat">Flat Withdrawal Fee ({CURRENCY})</Label>
                  <Input
                    id="fee-flat"
                    type="number"
                    step="10"
                    min="0"
                    value={feeFlat}
                    onChange={(e) => setFeeFlat(e.target.value)}
                    className="mt-2"
                    data-testid="fee-flat-input"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Fixed amount charged on every withdrawal (for example 100). It is added to the percentage above; use 0% above if you only want the flat fee.
                  </p>
                </div>

                <div>
                  <Label htmlFor="booking-commission">Booking Commission (%)</Label>
                  <Input
                    id="booking-commission"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={bookingCommission}
                    onChange={(e) => setBookingCommission(e.target.value)}
                    className="mt-2"
                    data-testid="booking-commission-input"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Your cut of every booking when it completes: the provider is paid the rest. Applies only to bookings completed after you save. 0 = no commission.
                  </p>
                </div>

                <div>
                  <Label htmlFor="min-w">Minimum Withdrawal Amount ({CURRENCY})</Label>
                  <Input
                    id="min-w"
                    type="number"
                    step="100"
                    min="0"
                    value={minWithdrawal}
                    onChange={(e) => setMinWithdrawal(e.target.value)}
                    className="mt-2"
                    data-testid="min-withdrawal-input"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Requests below this amount are rejected. Set to 0 to disable.
                  </p>
                </div>

                <div>
                  <Label htmlFor="max-w">Maximum Withdrawal Amount ({CURRENCY}) — optional</Label>
                  <Input
                    id="max-w"
                    type="number"
                    step="100"
                    min="0"
                    value={maxWithdrawal}
                    placeholder="Leave blank for no maximum"
                    onChange={(e) => setMaxWithdrawal(e.target.value)}
                    className="mt-2"
                    data-testid="max-withdrawal-input"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Cap individual withdrawal requests. Blank or 0 means no maximum.
                  </p>
                </div>

                <div>
                  <Label htmlFor="shop-commission">Shop Commission (%)</Label>
                  <Input
                    id="shop-commission"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={shopCommissionPercentage}
                    onChange={(e) => setShopCommissionPercentage(e.target.value)}
                    className="mt-2"
                    data-testid="shop-commission-input"
                  />
                  <p className="text-xs text-gray-500 mt-1">Saved rate only. It is not yet deducted from shop payouts.</p>
                </div>

                <div className="flex items-start gap-2 p-3 bg-amber-50 rounded-lg text-amber-800 text-sm">
                  <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <p>
                    These settings affect provider payouts.
                    They do <strong>not</strong> change existing wallet balances,
                    booking flows or Flutterwave funding.
                  </p>
                </div>

                <Button
                  onClick={handleSave}
                  disabled={saving}
                  className="w-full bg-purple-600 hover:bg-purple-700"
                  data-testid="save-financial-settings-btn"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4 mr-2" />
                      Save Settings
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card data-testid="vat-settings-card">
              <CardHeader>
                <CardTitle className="text-base">VAT on iStylist fees</CardTitle>
                <CardDescription>
                  VAT applies only to iStylist's own commission, never to the provider's price, and customers keep paying the listed price. Off by default. Please confirm your VAT status and treatment with an accountant before switching it on.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="vat-enabled">Charge VAT on the iStylist fee</Label>
                  <Switch id="vat-enabled" checked={vatEnabled} onCheckedChange={setVatEnabled} data-testid="vat-enabled" />
                </div>
                <div>
                  <Label htmlFor="vat-rate">VAT rate (%)</Label>
                  <Input id="vat-rate" type="number" min="0" max="30" step="0.1" value={vatPercentage} onChange={(e) => setVatPercentage(e.target.value)} disabled={!vatEnabled} className="max-w-[140px]" data-testid="vat-rate" />
                </div>
                <div className="space-y-2" role="radiogroup" aria-label="How VAT is applied">
                  <label className="flex items-start gap-2 text-sm cursor-pointer">
                    <input type="radio" name="vat-mode" checked={vatMode === "inclusive"} onChange={() => setVatMode("inclusive")} disabled={!vatEnabled} className="mt-1" />
                    <span><b>Fee already includes VAT.</b> The provider still receives the price minus the commission. iStylist keeps the commission minus the VAT.</span>
                  </label>
                  <label className="flex items-start gap-2 text-sm cursor-pointer">
                    <input type="radio" name="vat-mode" checked={vatMode === "added"} onChange={() => setVatMode("added")} disabled={!vatEnabled} className="mt-1" />
                    <span><b>Add VAT on top of the fee.</b> VAT is charged on the commission and taken from the provider as well.</span>
                  </label>
                </div>
                <div className="rounded-lg bg-gray-50 p-3 text-sm space-y-1" data-testid="vat-example">
                  <p className="font-medium">Example: a {money(previewGross)} booking at {bookingPct}% commission</p>
                  <p>iStylist fee: {money(exFee)}</p>
                  <p>VAT on the fee: {vatEnabled ? money(exVat) : "not charged"}{vatEnabled && exVat > 0 ? (vatMode === "added" ? " (extra, taken from the provider)" : " (included in the fee)") : ""}</p>
                  <p className="font-semibold">Provider receives: {money(exProvider)}</p>
                </div>
                <p className="text-xs text-gray-500">Press Save Settings above to apply. Only payouts made after you save use the new setting.</p>
              </CardContent>
            </Card>

            <Card data-testid="fees-summary-card">
              <CardHeader>
                <CardTitle className="text-base">Fees and VAT summary</CardTitle>
                <CardDescription>iStylist fees earned and VAT to remit, from completed bookings and released job payments.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => shiftMonth(-1)}>Previous</Button>
                  <span className="font-medium" data-testid="summary-month">{summaryMonth}</span>
                  <Button variant="outline" size="sm" onClick={() => shiftMonth(1)}>Next</Button>
                </div>
                {summary === null ? <Loader2 className="h-5 w-5 animate-spin" /> : summary.error ? <p className="text-gray-500">Could not load the summary.</p> : (
                  <div className="space-y-1">
                    <p>Bookings: {summary.bookings.count} completed · fees {money(summary.bookings.fees)} · VAT {money(summary.bookings.vat)}</p>
                    <p>Jobs and events: {summary.jobs.count} payments · fees {money(summary.jobs.fees)} · VAT {money(summary.jobs.vat)}</p>
                    <p className="font-semibold pt-1">Total fees: {money(summary.total_fees)}</p>
                    <p className="font-semibold">VAT to remit: {money(summary.total_vat)}</p>
                    {!summary.settings?.vat_enabled && summary.total_vat === 0 ? <p className="text-xs text-gray-500">VAT is switched off, so none was recorded.</p> : null}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card data-testid="financial-preview-card">
              <CardHeader>
                <CardTitle className="text-base">Live Preview</CardTitle>
                <CardDescription>
                  Updates as you type. Examples use {money(10000)}. Nothing is saved until you press Save.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="space-y-1">
                  <p className="font-semibold text-gray-900">1. A provider withdraws {money(previewGross)}</p>
                  <div className="flex justify-between">
                    <span className="text-gray-600">
                      Withdrawal fee{previewPct > 0 || previewFlat > 0 ? ` (${[previewPct > 0 ? `${previewPct}%` : "", previewFlat > 0 ? `${money(previewFlat)} flat` : ""].filter(Boolean).join(" + ")})` : " (none)"}:
                    </span>
                    <span className="font-semibold text-amber-700" data-testid="preview-fee-amount">{money(previewFee)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-gray-200">
                    <span className="text-gray-900 font-medium">Provider receives:</span>
                    <span className="font-bold text-purple-700">{money(previewNet)}</span>
                  </div>
                  <p className="text-xs text-gray-500">
                    {minW > 0 ? `Minimum ${money(minW)}. ` : "No minimum. "}
                    {maxW > 0 ? `Maximum ${money(maxW)}.` : "No maximum."}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="font-semibold text-gray-900">2. A customer books a {money(10000)} service</p>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Your booking commission ({bookingPct}%):</span>
                    <span className="font-semibold text-green-700">{money(bookingCut)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-gray-200">
                    <span className="text-gray-900 font-medium">Provider earns:</span>
                    <span className="font-bold text-purple-700">{money(previewGross - bookingCut)}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="font-semibold text-gray-900">3. A customer buys a {money(10000)} shop item</p>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Shop commission ({shopPctPreview}%):</span>
                    <span className="font-semibold text-green-700">{money(shopCut)}</span>
                  </div>
                  <p className="text-xs text-gray-500">Shop payouts are made manually for now, so deduct this amount when you pay the seller.</p>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
