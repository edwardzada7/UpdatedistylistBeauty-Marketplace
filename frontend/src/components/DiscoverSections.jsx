import { useEffect, useMemo, useState } from "react";
import ProviderBadges, { isNewAccount } from "@/components/ProviderBadges";
import { useNavigate } from "react-router-dom";
import { Clock, Flame, MapPin, Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import PersonAvatar, { PersonVerified } from "@/components/PersonAvatar";
import { avatarOf } from "@/utils/profile";
import { providersAPI, servicesAPI } from "@/services/api";

const rank = (p) => (p.is_verified ? 3 : 0) + (p.is_pro ? 1 : 0) + (p.rating || 0);

function ProviderChip({ p, note, onOpen }) {
  return (
    <Card className="min-w-[150px] w-[150px] shrink-0 cursor-pointer hover:shadow-md" onClick={() => onOpen(p)}>
      <CardContent className="p-3 flex flex-col items-center text-center gap-1">
        <PersonAvatar id={p.user_id} src={avatarOf(p)} name={p.user_name || p.business_name} size={56} />
        <div className="flex items-center gap-1 max-w-full">
          <span className="text-sm font-semibold truncate">{p.display_name || p.user_name || p.name}</span>
          <PersonVerified verified={p.is_verified} />
        </div>
        <ProviderBadges provider={p} className="justify-center" />
        <span className="text-xs text-gray-500">{p.rating ? `${Number(p.rating).toFixed(1)} \u2605` : isNewAccount(p.created_at) ? "New on iStylist" : "No reviews yet"}</span>
        {note && <span className="text-xs font-medium text-green-600">{note}</span>}
      </CardContent>
    </Card>
  );
}

/** Popular services, Available now and Near you rows for the user home page. Empty rows are hidden. */
export default function DiscoverSections({ providers, recent = [], areaId }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState({});
  const [popular, setPopular] = useState([]);
  const ids = useMemo(() => providers.slice(0, 150).map((p) => p.provider_auth_id).filter(Boolean).join(","), [providers]);

  useEffect(() => {
    if (!ids) return;
    let live = true;
    providersAPI.openNow(ids).then((r) => live && setOpen(r.data?.open || {})).catch(() => {});
    return () => { live = false; };
  }, [ids]);

  useEffect(() => {
    let live = true;
    servicesAPI.popular(8).then((r) => live && setPopular(r.data?.services || [])).catch(() => {});
    return () => { live = false; };
  }, []);

  const availableNow = useMemo(() => providers.filter((p) => open[p.provider_auth_id]).sort((a, b) => rank(b) - rank(a)).slice(0, 10), [providers, open]);
  const nearYou = useMemo(() => (areaId ? providers.filter((p) => p.area_id === areaId).sort((a, b) => rank(b) - rank(a)).slice(0, 10) : []), [providers, areaId]);
  const goTo = (p) => navigate(`/providers/${p.user_id}`);
  const Title = ({ icon: Icon, children }) => (
    <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-3"><Icon className="h-5 w-5 text-purple-600" />{children}</h3>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6 mb-8" data-testid="discover-sections">
      {popular.length > 0 && (
        <section>
          <Title icon={Flame}>Popular services</Title>
          <div className="flex flex-wrap gap-2">
            {popular.map((s) => (
              <button key={s.name} type="button" onClick={() => navigate(`/providers?q=${encodeURIComponent(s.name)}`)}
                className="rounded-full border bg-white px-4 py-1.5 text-sm font-medium text-gray-700 hover:border-purple-400">
                {s.name}
              </button>
            ))}
          </div>
        </section>
      )}
      {availableNow.length > 0 && (
        <section>
          <Title icon={Clock}>Available now</Title>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {availableNow.map((p) => <ProviderChip key={p.user_id} p={p} note={`Open until ${open[p.provider_auth_id]?.closes_at}`} onOpen={goTo} />)}
          </div>
        </section>
      )}
      {recent.length > 0 && (
        <section>
          <Title icon={Sparkles}>Recently joined</Title>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {recent.map((p) => <ProviderChip key={p.user_id} p={p} note={p.area_name || undefined} onOpen={goTo} />)}
          </div>
        </section>
      )}
      {nearYou.length > 0 && (
        <section>
          <Title icon={MapPin}>{nearYou[0].area_name ? `Near you \u00b7 ${nearYou[0].area_name}` : "Near you"}</Title>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {nearYou.map((p) => <ProviderChip key={p.user_id} p={p} onOpen={goTo} />)}
          </div>
        </section>
      )}
    </div>
  );
}
