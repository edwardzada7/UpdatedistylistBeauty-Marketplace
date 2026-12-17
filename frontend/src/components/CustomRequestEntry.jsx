import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardList, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { customRequestsAPI } from "@/services/api";

/** Customer entry: a clear "Request (Custom)" button with a one-line explanation. */
export function CustomRequestBanner({ className = "" }) {
  const navigate = useNavigate();
  return (
    <div className={`rounded-xl border border-purple-200 bg-gradient-to-r from-purple-50 to-pink-50 p-4 ${className}`} data-testid="custom-request-banner">
      <div className="flex items-center gap-3">
        <div className="p-3 bg-purple-100 rounded-full"><Sparkles className="h-5 w-5 text-purple-600" /></div>
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-gray-900">Need something specific?</h3>
          <p className="text-sm text-gray-600">Describe it, add photos, and providers send you offers. You pick who you like.</p>
        </div>
      </div>
      <div className="flex gap-2 mt-3">
        <Button onClick={() => navigate("/custom-request/new")} data-testid="request-custom">Request (Custom)</Button>
        <Button variant="outline" onClick={() => navigate("/custom-requests")} data-testid="my-custom-requests">My requests</Button>
      </div>
    </div>
  );
}

/** Provider tile: open custom requests for the services they offer. */
export function CustomRequestTile() {
  const navigate = useNavigate();
  const [n, setN] = useState(null);
  useEffect(() => { customRequestsAPI.inbox().then((r) => setN((r.data?.requests || []).filter((x) => !x.my_application).length)).catch(() => setN(null)); }, []);
  return (
    <button type="button" onClick={() => navigate("/custom-requests")} className="w-full text-left rounded-xl border bg-white p-4 mb-4 hover:shadow-md transition-all" data-testid="provider-custom-requests">
      <div className="flex items-center gap-4">
        <div className="p-3 bg-pink-100 rounded-full"><ClipboardList className="h-5 w-5 text-pink-600" /></div>
        <div className="flex-1">
          <h3 className="font-semibold text-gray-900">Custom requests{n > 0 ? <span className="ml-2 text-xs rounded-full bg-pink-600 text-white px-2 py-0.5">{n} new</span> : null}</h3>
          <p className="text-sm text-gray-500">Customers post jobs with photos. Apply with your price and win new clients.</p>
        </div>
      </div>
    </button>
  );
}
