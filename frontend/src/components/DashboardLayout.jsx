import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { profileExtrasAPI } from "@/services/api";

// Default order of the dashboard cards, and the names shown while customizing.
export const DASHBOARD_CARDS = [
  ["queue", "Today's queue"], ["events", "Upcoming events"], ["wallet", "Wallet & earnings"], ["transactions", "Recent transactions"],
  ["services", "My services"], ["availability", "Availability"], ["staff", "Staff"], ["feed", "Feed"], ["promote", "Promote & Pro"],
  ["shopphotos", "Shop photos"], ["orders", "Shop orders"], ["growth", "Level & rewards"], ["shop", "My shop"],
  ["myevents", "My events"], ["bookings", "Bookings"], ["stats", "Quick stats"],
];
const DEFAULT_ORDER = DASHBOARD_CARDS.map(([id]) => id);
const NAMES = Object.fromEntries(DASHBOARD_CARDS);

const Ctx = createContext(null);

/** Orders a saved list over the defaults: saved ids first (in their order), then any card not mentioned. */
const fullOrder = (saved) => {
  const known = (saved || []).filter((id) => DEFAULT_ORDER.includes(id));
  return [...known, ...DEFAULT_ORDER.filter((id) => !known.includes(id))];
};

export function DashboardLayoutProvider({ children }) {
  const [order, setOrder] = useState(DEFAULT_ORDER);
  const [hidden, setHidden] = useState([]);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    profileExtrasAPI.getPrefs().then((r) => {
      const lay = r.data?.dashboard_layout || {};
      setOrder(fullOrder(lay.order));
      setHidden((lay.hidden || []).filter((id) => DEFAULT_ORDER.includes(id)));
    }).catch(() => {});
  }, []);

  const persist = useCallback((nextOrder, nextHidden) => {
    profileExtrasAPI.setPrefs({ dashboard_layout: { order: nextOrder, hidden: nextHidden } }).catch(() => toast.error("Could not save your layout"));
  }, []);

  const move = useCallback((id, dir) => {
    setOrder((prev) => {
      const i = prev.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      persist(next, hidden);
      return next;
    });
  }, [hidden, persist]);

  const toggle = useCallback((id) => {
    setHidden((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      persist(order, next);
      return next;
    });
  }, [order, persist]);

  const reset = useCallback(() => {
    setOrder(DEFAULT_ORDER);
    setHidden([]);
    persist(DEFAULT_ORDER, []);
    toast.success("Dashboard reset");
  }, [persist]);

  const value = useMemo(() => ({ order, hidden, editing, setEditing, move, toggle, reset }), [order, hidden, editing, move, toggle, reset]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** "Customize" button; in customize mode also Reset and Done. */
export function CustomizeBar() {
  const c = useContext(Ctx);
  if (!c) return null;
  return (
    <div style={{ order: -1 }} className="flex items-center justify-end gap-2" data-testid="customize-bar">
      {c.editing ? (
        <>
          <span className="mr-auto text-xs text-gray-500">Use the arrows to move a card, or hide it.</span>
          <Button size="sm" variant="ghost" onClick={c.reset}><RotateCcw className="h-4 w-4 mr-1" />Reset</Button>
          <Button size="sm" onClick={() => c.setEditing(false)} data-testid="customize-done">Done</Button>
        </>
      ) : (
        <Button size="sm" variant="outline" onClick={() => c.setEditing(true)} data-testid="customize-btn"><SlidersHorizontal className="h-4 w-4 mr-1" />Customize</Button>
      )}
    </div>
  );
}

/** One dashboard card. Placed by the saved order, hidden if the provider hid it (shown dimmed while customizing). */
export function Block({ id, children }) {
  const c = useContext(Ctx);
  if (!c) return <>{children}</>;
  if (React.Children.toArray(children).length === 0) return null;
  const isHidden = c.hidden.includes(id);
  if (isHidden && !c.editing) return null;
  const idx = c.order.indexOf(id);
  return (
    <div style={{ order: idx + 1 }} className={c.editing ? "rounded-xl ring-2 ring-purple-200 p-1" : undefined} data-testid={`dash-block-${id}`}>
      {c.editing && (
        <div className="flex items-center justify-between px-2 py-1 text-sm">
          <span className="font-medium">{NAMES[id]}</span>
          <span className="flex items-center gap-1">
            <Button size="icon" variant="ghost" className="h-8 w-8" disabled={idx <= 0} onClick={() => c.move(id, -1)} aria-label={`Move ${NAMES[id]} up`}><ArrowUp className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" disabled={idx >= c.order.length - 1} onClick={() => c.move(id, 1)} aria-label={`Move ${NAMES[id]} down`}><ArrowDown className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => c.toggle(id)} aria-label={isHidden ? `Show ${NAMES[id]}` : `Hide ${NAMES[id]}`}>{isHidden ? <EyeOff className="h-4 w-4 text-gray-400" /> : <Eye className="h-4 w-4" />}</Button>
          </span>
        </div>
      )}
      <div className={isHidden ? "opacity-40 pointer-events-none" : undefined}>{children}</div>
    </div>
  );
}
