import { useEffect, useState } from "react";
import { feesAPI } from "@/services/api";

const money = (n) => `₦${Number(n || 0).toLocaleString()}`;

/** "You receive ₦X after iStylist's fee of ₦Y". Shows nothing when there is no fee. Customers still pay the listed price. */
export default function YouReceiveHint({ amount, kind = "job" }) {
  const [p, setP] = useState(null);
  const value = Number(amount);

  useEffect(() => {
    if (!(value > 0)) { setP(null); return undefined; }
    let cancelled = false;
    const t = setTimeout(() => {
      feesAPI.preview(value, kind).then((r) => !cancelled && setP(r.data)).catch(() => !cancelled && setP(null));
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [value, kind]);

  if (!p || !(p.fee > 0) || p.amount !== value) return null;
  const vatText = p.vat > 0 ? (p.vat_mode === "added" ? ` + ${money(p.vat)} VAT on the fee` : ` incl. ${money(p.vat)} VAT`) : "";
  return (
    <p className="text-xs text-gray-600" data-testid="you-receive-hint">
      You receive <b>{money(p.provider_net)}</b> after iStylist&apos;s fee of {money(p.fee)}{vatText}.
    </p>
  );
}
