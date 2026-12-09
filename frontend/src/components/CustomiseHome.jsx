import { useState } from "react";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_ORDER, HOME_SECTIONS } from "@/hooks/useDashboardPrefs";

const label = (k) => HOME_SECTIONS.find((s) => s.key === k)?.label || k;

/** "Customise home": turn sections on or off and move them up or down. Saved to the account. */
export default function CustomiseHome({ hidden, order, onSave }) {
  const [open, setOpen] = useState(false);
  const rows = ["today", ...order];
  const toggle = (k) => {
    const next = new Set(hidden);
    if (next.has(k)) next.delete(k); else next.add(k);
    onSave({ hidden: [...next], order });
  };
  const move = (k, dir) => {
    const i = order.indexOf(k);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    onSave({ hidden: [...hidden], order: next });
  };
  return (
    <>
      <div className="max-w-5xl mx-auto mb-3 flex justify-end">
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-purple-700 hover:underline" data-testid="customise-home-btn">
          <SlidersHorizontal className="h-4 w-4" />Customise home
        </button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Customise home</DialogTitle>
            <DialogDescription>Show or hide sections and move them up or down.</DialogDescription>
          </DialogHeader>
          <ul className="divide-y">
            {rows.map((k, idx) => (
              <li key={k} className="flex items-center gap-3 py-2">
                <input type="checkbox" checked={!hidden.has(k)} onChange={() => toggle(k)} className="h-4 w-4 accent-purple-600" aria-label={`Show ${label(k)}`} />
                <span className={`flex-1 text-sm font-medium ${hidden.has(k) ? "text-gray-400" : ""}`}>{label(k)}</span>
                {k === "today" ? (
                  <span className="text-xs text-gray-400">always on top</span>
                ) : (
                  <>
                    <Button type="button" size="sm" variant="ghost" disabled={idx <= 1} onClick={() => move(k, -1)} aria-label={`Move ${label(k)} up`}><ArrowUp className="h-4 w-4" /></Button>
                    <Button type="button" size="sm" variant="ghost" disabled={idx === rows.length - 1} onClick={() => move(k, 1)} aria-label={`Move ${label(k)} down`}><ArrowDown className="h-4 w-4" /></Button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onSave({ hidden: [], order: DEFAULT_ORDER })}>Reset</Button>
            <Button type="button" onClick={() => setOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
