import { useEffect, useState } from "react";
import { Download, Loader2, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { feesAPI } from "@/services/api";
import { currencySymbol } from "@/utils/money";

const CURRENCY = currencySymbol();
const money = (n) => `${CURRENCY}${Number(n || 0).toLocaleString()}`;

/** Monthly earnings statement for providers: sales, iStylist fee, VAT on the fee, and what they received. */
export default function EarningsStatementCard() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    feesAPI.myStatement(month).then((r) => !cancelled && setData(r.data)).catch(() => !cancelled && setData({ error: true }));
    return () => { cancelled = true; };
  }, [month]);

  const shift = (delta) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const downloadCsv = () => {
    if (!data || data.error) return;
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["Date", "Item", "Sale", "iStylist fee", "VAT on fee", "You received"]]
      .concat((data.lines || []).map((l) => [l.date, l.ref, l.gross, l.fee, l.vat, l.net]));
    const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `istylist-earnings-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const t = data?.totals;
  return (
    <Card data-testid="earnings-statement-card">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <ReceiptText className="h-4 w-4 text-purple-600" />
          Earnings statement
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => shift(-1)}>Previous</Button>
          <span className="font-medium" data-testid="statement-month">{month}</span>
          <Button variant="outline" size="sm" onClick={() => shift(1)}>Next</Button>
        </div>
        {data === null ? <Loader2 className="h-5 w-5 animate-spin" /> : data.error ? <p className="text-gray-500">Could not load your statement.</p> : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">Sales</p><p className="font-semibold">{money(t.gross)}</p></div>
              <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">iStylist fee</p><p className="font-semibold">{money(t.fee)}</p></div>
              <div className="rounded-lg bg-gray-50 p-2"><p className="text-xs text-gray-500">VAT on the fee</p><p className="font-semibold">{money(t.vat)}</p></div>
              <div className="rounded-lg bg-green-50 p-2"><p className="text-xs text-gray-500">You received</p><p className="font-semibold text-green-700">{money(t.net)}</p></div>
            </div>
            {data.lines.length === 0 ? <p className="text-gray-500">Nothing completed in this month yet.</p> : (
              <>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setOpen((o) => !o)}>{open ? "Hide" : "Show"} {data.lines.length} line{data.lines.length === 1 ? "" : "s"}</Button>
                  <Button variant="outline" size="sm" onClick={downloadCsv} data-testid="statement-csv"><Download className="h-4 w-4 mr-1" /> Download CSV</Button>
                </div>
                {open && (
                  <ul className="space-y-1">
                    {data.lines.map((l, i) => (
                      <li key={`${l.ref}-${i}`} className="rounded-lg border p-2 text-xs">
                        <div className="flex justify-between"><span className="font-medium">{l.ref}</span><span className="text-gray-500">{l.date}</span></div>
                        <p className="text-gray-600">Sale {money(l.gross)} · fee {money(l.fee)}{l.vat ? ` · VAT ${money(l.vat)}${l.vat_mode === "added" ? " (on top)" : " (included)"}` : ""} · received {money(l.net)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
