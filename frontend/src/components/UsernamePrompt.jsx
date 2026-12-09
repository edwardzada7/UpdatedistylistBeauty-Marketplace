import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "@/services/api";
import { Button } from "@/components/ui/button";

const KEY = "istylist_username_prompt_dismissed";

/** Gentle one-line nudge for accounts that have not claimed an @username yet. */
export default function UsernamePrompt() {
  const navigate = useNavigate();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let dismissed = false;
    try { dismissed = localStorage.getItem(KEY) === "1"; } catch (_) { /* ignore */ }
    const onChange = (e) => { if (e.detail) setShow(false); };
    window.addEventListener("istylist:username", onChange);
    if (!dismissed) api.get("/username/me").then((r) => setShow(!r.data?.username)).catch(() => {});
    return () => window.removeEventListener("istylist:username", onChange);
  }, []);
  if (!show) return null;
  const dismiss = () => { try { localStorage.setItem(KEY, "1"); } catch (_) { /* ignore */ } setShow(false); };
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-purple-50 px-3 py-2 text-sm" data-testid="username-prompt">
      <span className="text-purple-900">Pick your @username so people can find you.</span>
      <span className="flex gap-2">
        <Button size="sm" onClick={() => navigate("/profile")}>Choose</Button>
        <Button size="sm" variant="ghost" onClick={dismiss}>Not now</Button>
      </span>
    </div>
  );
}
