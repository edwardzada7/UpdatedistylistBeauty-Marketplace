import { useEffect, useState } from "react";
import api from "@/services/api";

/** "@username" under a person's name (renders nothing if they have not claimed one). */
export default function UsernameTag({ authId, className = "" }) {
  const [name, setName] = useState(null);
  useEffect(() => {
    if (!authId) return;
    let alive = true;
    api.get(`/username/of/${authId}`).then((r) => { if (alive) setName(r.data?.username || null); }).catch(() => {});
    return () => { alive = false; };
  }, [authId]);
  if (!name) return null;
  return <p className={`text-sm text-gray-500 -mt-1 mb-1 ${className}`} data-testid="username-tag">@{name}</p>;
}
