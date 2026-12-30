import { useAuth } from "@/contexts/AuthContext";

const SET = { wave: "hair", waiting: "hair", rushing: "hair", sad: "hair", shopping: "suit", beauty: "suit", celebrate: "suit", booked: "suit" };

/** Male or female mascot: the user's profile gender if known, else a stable pick from their id. */
function autoGender(u) {
  const g = String(u?.gender || "").toLowerCase();
  if (g.startsWith("m")) return "male";
  if (g.startsWith("f") || g === "woman") return "female";
  const id = String(u?.auth_id || "");
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 2 === 0 ? "female" : "male";
}

/** iStylist mascot emoji. expression: wave | shopping | beauty | celebrate | booked | waiting | rushing | sad (named after the artwork) */
export default function Mascot({ expression = "wave", gender, size = 96, className = "" }) {
  const { userData } = useAuth();
  const g = gender || autoGender(userData);
  return (
    <img
      src={`/mascot/${g}_${SET[expression] || "hair"}_${expression}.webp`}
      width={size}
      height={size}
      alt=""
      loading="lazy"
      className={className}
    />
  );
}
