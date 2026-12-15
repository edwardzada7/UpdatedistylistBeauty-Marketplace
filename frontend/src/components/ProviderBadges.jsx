import { Building2, User, Clapperboard, Users, PartyPopper } from "lucide-react";

export function providerKind(p) {
  if (!p || (!p.provider_type && !p.account_type)) return null; // unknown: show nothing rather than guess
  if (p.provider_type === "creator") return "creator";
  if (p.provider_type === "event_planner") return "event_planner";
  if (p.provider_type === "business" || p.account_type === "business") return "business";
  return "individual";
}

const KIND = {
  individual: { label: "Independent Pro", Icon: User, cls: "bg-purple-50 text-purple-700" },
  business: { label: "Business", Icon: Building2, cls: "bg-blue-50 text-blue-700" },
  creator: { label: "Creator", Icon: Clapperboard, cls: "bg-pink-50 text-pink-700" },
  event_planner: { label: "Event Planner", Icon: PartyPopper, cls: "bg-amber-50 text-amber-700" },
};

function genderLabel(p) {
  const list = (p?.available_genders?.length ? p.available_genders : p?.gender ? [p.gender] : [])
    .map((g) => String(g).toLowerCase())
    .filter((g) => g === "male" || g === "female");
  const uniq = [...new Set(list)];
  if (!uniq.length) return null;
  if (uniq.length === 2) return "Male & Female";
  return uniq[0] === "male" ? "Male" : "Female";
}

/** Account type (Independent Professional / Business / Creator) and gender, shown on every provider card. */
export default function ProviderBadges({ provider, className = "" }) {
  const k = providerKind(provider);
  const kind = k ? KIND[k] : null;
  const gender = genderLabel(provider);
  if (!kind && !gender) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`} data-testid="provider-badges">
      {kind && (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${kind.cls}`} data-testid="provider-type-badge">
          <kind.Icon className="h-3 w-3" />{kind.label}
        </span>
      )}
      {gender && (
        <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600" data-testid="provider-gender-badge">
          <Users className="h-3 w-3" />{gender}
        </span>
      )}
    </div>
  );
}

/** "New" only when the account really is new (created in the last 30 days). */
export function isNewAccount(createdAt) {
  const t = createdAt ? new Date(createdAt).getTime() : NaN;
  return Number.isFinite(t) && Date.now() - t <= 30 * 86400000;
}
