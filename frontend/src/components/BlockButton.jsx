import { useState } from "react";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/contexts/AuthContext";

// Block the person behind a provider profile or shop product. Same `user_blocks` list the mobile app uses,
// so a block made here also applies in the app (manage it under Profile > Blocked Users).
export default function BlockButton({ targetAuthId, label = "user" }) {
  const { userData } = useAuth();
  const me = userData?.auth_id;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!me || !targetAuthId || me === targetAuthId) return null;

  const block = async () => {
    setBusy(true);
    try {
      const { error } = await supabase.from("user_blocks").upsert(
        { blocker_auth_id: me, blocked_auth_id: String(targetAuthId) },
        { onConflict: "blocker_auth_id,blocked_auth_id", ignoreDuplicates: true },
      );
      if (error) throw error;
      toast.success(`This ${label} is blocked. You can unblock them in the mobile app under Profile > Blocked Users.`);
      setOpen(false);
    } catch (e) {
      toast.error(e?.message || "Could not block. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="block-button"><Ban className="h-4 w-4 mr-1" />Block {label}</Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Block this {label}?</AlertDialogTitle>
            <AlertDialogDescription>You will no longer see their posts or products, and they cannot message you.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={block} disabled={busy}>{busy ? "Blocking..." : "Block"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
