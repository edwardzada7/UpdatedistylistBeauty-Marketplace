import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "@/services/api";

/** Shows a provider how their @username looks to clients, with a shortcut to change it. */
export default function UsernameShowcase({ displayName }) {
  const navigate = useNavigate();
  const [name, setName] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get("/username/me").then((r) => { if (alive) setName(r.data?.username || null); }).catch(() => {});
    const onChange = (e) => { if (alive) setName(e.detail || null); };
    window.addEventListener("istylist:username", onChange);
    return () => { alive = false; window.removeEventListener("istylist:username", onChange); };
  }, []);
  if (!name) return null;
  return (
    <div className="rounded-xl border bg-white p-3" data-testid="username-showcase">
      <p className="text-xs text-gray-500 mb-1">This is how clients see you</p>
      <p className="font-semibold text-gray-900 truncate">{displayName}</p>
      <p className="text-sm font-medium text-purple-600">@{name}</p>
      <button type="button" onClick={() => navigate("/profile")} className="text-sm text-purple-600 mt-1 underline">Change username</button>
    </div>
  );
}
