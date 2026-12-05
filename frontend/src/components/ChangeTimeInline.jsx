import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { providersAPI } from "@/services/api";

/** Pick another open time for an unpaid group booking. */
const ChangeTimeInline = ({ providerUserId, duration, onConfirm, onClose }) => {
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [slot, setSlot] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSlots([]);
    setSlot("");
    if (!date || !providerUserId) return;
    providersAPI
      .getAvailableSlots(providerUserId, date, duration || 60)
      .then((r) => setSlots(r.data?.slots || []))
      .catch(() => toast.error("Could not load available times"));
  }, [date, providerUserId, duration]);

  const confirm = async () => {
    setSaving(true);
    try {
      await onConfirm(date, slot);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border rounded-md p-3 mt-2">
      <Input type="date" className="mb-2" value={date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
      {date && slots.length === 0 && <p className="text-xs text-muted-foreground mb-2">No open times that day.</p>}
      <div className="flex flex-wrap gap-2 mb-2">
        {slots.map((t) => (
          <Button key={t} type="button" size="sm" variant={slot === t ? "default" : "outline"} onClick={() => setSlot(t)}>
            {t}
          </Button>
        ))}
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={!slot || saving} onClick={confirm}>
          Move to this time
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
};

export default ChangeTimeInline;
