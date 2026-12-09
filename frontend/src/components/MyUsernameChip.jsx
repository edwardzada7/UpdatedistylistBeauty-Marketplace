import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "@/services/api";

/** Small "@username" under the greeting once a username is chosen; updates the moment one is claimed. */
export default function MyUsernameChip() {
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
    <button type="button" onClick={() => navigate("/profile")} className="mb-2 inline-block rounded-full bg-purple-50 px-3 py-0.5 text-sm font-semibold text-purple-700 hover:bg-purple-100" data-testid="my-username-chip">@{name}</button>
  );
}
