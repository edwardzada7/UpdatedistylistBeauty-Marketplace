import { useCallback, useEffect, useState } from "react";
import ScreenshotGallery from "@/components/ScreenshotGallery";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { feedbackAPI } from "@/services/api";
import { ADMIN_KEY_STORAGE } from "@/constants/adminAuth";

const STATUS = ["new", "seen", "done"];

export default function AdminFeedbackScreen() {
  const navigate = useNavigate();
  const [key, setKey] = useState("");
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [filters, setFilters] = useState({ status: "", category: "", role: "", max_rating: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const k = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    if (!k) { navigate("/admin", { replace: true }); return; }
    setKey(k);
  }, [navigate]);

  const load = useCallback(async () => {
    if (!key) return;
    setLoading(true);
    setError(null);
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const [list, sum] = await Promise.all([feedbackAPI.admin.list(key, params), feedbackAPI.admin.summary(key)]);
      setRows(list.data || []);
      setSummary(sum.data || null);
    } catch (err) {
      setError(err?.response?.data?.detail || "Could not load feedback.");
    } finally {
      setLoading(false);
    }
  }, [key, filters]);
  useEffect(() => { load(); }, [load]);

  const mark = async (id, status) => {
    try {
      await feedbackAPI.admin.update(key, id, { status });
      setRows((rs) => rs.map((r) => (r.id === id ? { ...r, status } : r)));
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not update.");
    }
  };

  const sel = (field, options) => (
    <select value={filters[field]} onChange={(e) => setFilters((f) => ({ ...f, [field]: e.target.value }))} className="border rounded-lg px-2 py-1 text-sm bg-white">
      {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
    </select>
  );

  return (
    <div className="min-h-screen bg-gray-50 p-4 max-w-4xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={() => navigate("/admin/dashboard")} aria-label="Back"><ArrowLeft className="h-5 w-5" /></Button>
        <h1 className="text-xl font-semibold">Feedback</h1>
      </div>
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          {[["New", summary.new], ["Average rating", summary.average_rating ?? "-"], ["Customers", summary.average_customer ?? "-"], ["Providers", summary.average_provider ?? "-"]].map(([l, v]) => (
            <div key={l} className="bg-white rounded-xl border p-3"><p className="text-xs text-gray-500">{l}</p><p className="text-xl font-bold">{v}</p></div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2 mb-4">
        {sel("status", [["", "Any status"], ["new", "New"], ["seen", "Seen"], ["done", "Done"]])}
        {sel("category", [["", "Any category"], ["bug", "Bug"], ["idea", "Idea"], ["payment", "Payment"], ["other", "Other"]])}
        {sel("role", [["", "Customers and providers"], ["customer", "Customers"], ["provider", "Providers"]])}
        {sel("max_rating", [["", "Any rating"], ["2", "Low (1-2 stars)"], ["3", "3 stars or less"]])}
      </div>
      {loading ? <p className="text-gray-500">Loading...</p> : error ? <p className="text-red-600">{error}</p> : rows.length === 0 ? <p className="text-gray-500">No feedback yet.</p> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.id} className="bg-white rounded-xl border p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                <span className="font-semibold text-gray-800">{r.user?.name || "User"}</span>
                <span>{r.role || ""}</span>
                <span>{r.kind}{r.category ? ` · ${r.category}` : ""}{r.ref_type ? ` · ${r.ref_type} #${r.ref_id}` : ""}</span>
                <span>{new Date(r.created_at).toLocaleString()}</span>
                {r.rating ? <span className="inline-flex items-center gap-0.5 text-yellow-600"><Star className="h-3 w-3 fill-yellow-400" />{r.rating}</span> : null}
              </div>
              {r.message && <p className="mt-2 text-sm whitespace-pre-wrap">{r.message}</p>}
              <ScreenshotGallery urls={r.attachment_urls} />
              {r.user?.email && <p className="mt-1 text-xs text-gray-400">{r.user.email}</p>}
              <div className="mt-3 flex gap-2">
                {STATUS.map((st) => (
                  <button key={st} onClick={() => mark(r.id, st)} className={`rounded-full border px-3 py-0.5 text-xs ${r.status === st ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-700"}`}>{st}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
