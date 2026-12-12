import { useState } from "react";
import ScreenshotPicker from "@/components/ScreenshotPicker";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import StarRating from "@/components/StarRating";
import { useAuth } from "@/contexts/AuthContext";
import { feedbackAPI } from "@/services/api";

const CATEGORIES = [["idea", "Idea"], ["bug", "Something is broken"], ["payment", "Payment or wallet"], ["other", "Other"]];

export default function FeedbackScreen() {
  const navigate = useNavigate();
  const { isProvider } = useAuth();
  const [category, setCategory] = useState("idea");
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [shots, setShots] = useState([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (!message.trim() && !rating) { toast.error("Please write a message or tap a star."); return; }
    setBusy(true);
    try {
      await feedbackAPI.send({ kind: "general", category, rating: rating || null, message: message.trim() || null, attachment_urls: shots, role: isProvider ? "provider" : "customer" });
      setSent(true);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not send feedback. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background p-4 max-w-xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></Button>
        <h1 className="text-xl font-semibold">Send feedback</h1>
      </div>
      {sent ? (
        <div className="bg-green-50 rounded-xl p-6 text-center">
          <p className="font-semibold text-green-800">Thank you! We read every message.</p>
          <Button className="mt-4" onClick={() => navigate(-1)}>Done</Button>
        </div>
      ) : (
        <div className="bg-white rounded-xl border p-4 space-y-4">
          <p className="text-sm text-gray-600">Tell us what is working, what is not, and what you would like us to add.</p>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setCategory(k)} className={`rounded-full border px-3 py-1 text-sm ${category === k ? "bg-pink-600 text-white border-pink-600" : "bg-white text-gray-700"}`}>{label}</button>
            ))}
          </div>
          <div>
            <p className="text-sm font-medium mb-1">How is iStylist for you so far? (optional)</p>
            <StarRating value={rating} onChange={setRating} />
          </div>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000} placeholder="Your message" className="w-full rounded-lg border p-3 text-sm" data-testid="feedback-message" />
          <ScreenshotPicker urls={shots} setUrls={setShots} />
          <Button className="w-full bg-pink-600 hover:bg-pink-700" onClick={submit} disabled={busy}>{busy ? "Sending..." : "Send feedback"}</Button>
        </div>
      )}
    </div>
  );
}
