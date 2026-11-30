import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safetyAPI } from "@/services/api";

/** Add or change the emergency contact without leaving the page. Calls onSaved() after saving. */
export default function EmergencyContactDialog({ open, onOpenChange, onSaved }) {
  const [form, setForm] = useState({ name: "", phone: "", email: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    safetyAPI.getContact().then((r) => {
      const c = r.data?.contact;
      if (c) setForm({ name: c.name || "", phone: c.phone || "", email: c.email || "" });
    }).catch(() => {});
  }, [open]);

  const save = async () => {
    if (form.name.trim().length < 2 || form.phone.trim().length < 7) {
      toast.error("Enter your contact's name and phone number");
      return;
    }
    setSaving(true);
    try {
      await safetyAPI.saveContact(form);
      toast.success("Emergency contact saved");
      onOpenChange(false);
      if (onSaved) onSaved();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not save. Check the name and phone number.");
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="emergency-contact-dialog">
        <DialogHeader>
          <DialogTitle>Emergency contact</DialogTitle>
          <DialogDescription>If you press SOS, we send your location and details to this person by email and to the iStylist safety team.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Mum, or a close friend" /></div>
          <div><Label>Phone number</Label><Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="080..." /></div>
          <div><Label>Email (so they get the alert)</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Recommended" /></div>
          <p className="text-xs text-gray-500">Alerts reach your contact by email, so add their email.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving} data-testid="emergency-contact-save">{saving ? "Saving..." : "Save contact"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
