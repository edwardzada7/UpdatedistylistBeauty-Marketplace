import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import StarRating from "@/components/StarRating";
import { feedbackAPI } from "@/services/api";

// "How was it?" card, shown once per finished booking or delivered shop order. Hides itself after an answer.
export default function RatingPrompt({ refType, refId, kind, role = "customer", title = "How was your experience with iStylist?" }) {
  const [state, setState] = useState("loading");
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    feedbackAPI.given(refType, String(refId)).then((r) => { if (alive) setState(r.data?.given ? "hidden" : "ask"); }).catch(() => { if (alive) setState("hidden"); });
    return () => { alive = false; };
  }, [refType, refId]);

  if (state === "loading" || state === "hidden") return null;
  if (state === "done") return <p className="text-sm text-green-700 bg-green-50 rounded-lg p-3 mt-3">Thank you for your feedback.</p>;

  const submit = async () => {
    if (!rating) { toast.error("Tap a star first."); return; }
    setBusy(true);
    try {
      await feedbackAPI.send({ kind, rating, message: message.trim() || null, ref_type: refType, ref_id: String(refId), role });
      setState("done");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not send feedback. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-yellow-50 border border-yellow-100 rounded-xl p-4 mt-3" data-testid="rating-prompt">
      <p className="font-semibold text-sm">{title}</p>
      <div className="mt-2"><StarRating value={rating} onChange={setRating} /></div>
      {rating > 0 && (
        <>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} rows={2} placeholder={rating <= 3 ? "What could we do better?" : "Anything you'd like to tell us? (optional)"} className="mt-3 w-full rounded-lg border p-2 text-sm" />
          <Button size="sm" className="mt-2" onClick={submit} disabled={busy}>{busy ? "Sending..." : "Send"}</Button>
        </>
      )}
    </div>
  );
}
