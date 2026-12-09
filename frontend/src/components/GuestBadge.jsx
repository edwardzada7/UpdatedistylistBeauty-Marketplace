import { User } from "lucide-react";

/** Small pill that says the person is checking out / booking as a guest (no account). */
export default function GuestBadge({ label = "Guest checkout", className = "" }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-800 ${className}`} data-testid="guest-badge">
      <User className="h-3 w-3" />{label}
    </span>
  );
}
