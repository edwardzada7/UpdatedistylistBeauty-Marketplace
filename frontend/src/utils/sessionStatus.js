/** Live state of a booking: confirmed -> checked_in -> in_session -> completed. Other statuses pass through. */
export function sessionState(b) {
  if (!b) return "unknown";
  if (b.status === "completed") return "completed";
  if (b.status !== "confirmed") return b.status || "unknown";
  if (b.session_started_at) return "in_session";
  if (b.checked_in_at) return "checked_in";
  return "confirmed";
}

export const SESSION_BADGE = {
  checked_in: { label: "Checked in", className: "bg-indigo-100 text-indigo-800 border-indigo-200" },
  in_session: { label: "In session", className: "bg-green-100 text-green-800 border-green-200" },
};
