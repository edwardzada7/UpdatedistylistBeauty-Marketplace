import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { presenceAPI } from "@/services/api";
import { setSelfShowStatus } from "@/components/PresenceDot";

/** Settings card: show my online status to other people (on by default). */
export default function PresenceToggle() {
  const [on, setOn] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    presenceAPI.getSettings().then((r) => { setOn(r.data?.show_status !== false); setSelfShowStatus(r.data?.show_status !== false); }).catch(() => {}).finally(() => setLoaded(true));
  }, []);
  const change = async (next) => {
    setSaving(true);
    const prev = on;
    setOn(next);
    try {
      await presenceAPI.setSettings(next);
      setSelfShowStatus(next);
      toast.success(next ? "Your online status is visible" : "Your online status is hidden");
    } catch (e) {
      setOn(prev);
      toast.error(e.response?.data?.detail || "Could not save this setting");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card data-testid="presence-toggle-card">
      <CardHeader><CardTitle className="text-lg">Online status</CardTitle></CardHeader>
      <CardContent>
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-gray-600">Show when I'm online or away. If you turn this off, nobody sees your status.</p>
          <Switch checked={on} onCheckedChange={change} disabled={!loaded || saving} aria-label="Show my online status" />
        </div>
      </CardContent>
    </Card>
  );
}
