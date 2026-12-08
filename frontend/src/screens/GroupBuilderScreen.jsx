import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import api, { providersAPI } from "@/services/api";
import { CURRENCY } from "@/utils/constants";

const GROUP_TYPES = [
  ["family", "Family"],
  ["friends", "Friends"],
  ["colleagues", "Colleagues"],
  ["bridal", "Bridal party"],
  ["birthday", "Birthday"],
  ["corporate", "Corporate event"],
  ["school", "School / graduation"],
  ["other", "Other"],
];
const MAX_MEMBERS = 15;
const selectClass = "w-full border rounded-md p-2 bg-background text-sm mb-2";

const LineAdder = ({ providers, onAdd, onClose }) => {
  const [providerId, setProviderId] = useState("");
  const [services, setServices] = useState([]);
  const [serviceId, setServiceId] = useState("");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [slot, setSlot] = useState("");
  const [busy, setBusy] = useState([]);

  useEffect(() => {
    setServices([]);
    setServiceId("");
    if (!providerId) return;
    providersAPI
      .getFullProfile(providerId)
      .then((r) => setServices(r.data?.services || []))
      .catch(() => toast.error("Could not load that provider's services"));
  }, [providerId]);

  const service = services.find((s) => String(s.id) === String(serviceId));
  const duration = service?.duration_minutes || 60;

  useEffect(() => {
    setSlots([]);
    setSlot("");
    if (!providerId || !service || !date) return;
    providersAPI
      .getAvailableSlots(providerId, date, duration)
      .then((r) => setSlots(r.data?.slots || []))
      .catch(() => toast.error("Could not load available times"));
    api
      .get(`/busy-times?date=${date}`)
      .then((r) => setBusy(r.data?.busy || []))
      .catch(() => setBusy([]));
  }, [providerId, service, date, duration]);

  const toMin = (t) => {
    const [h, m] = String(t).split(":");
    return Number(h) * 60 + Number(m);
  };
  const clashes = (t) => busy.some((b) => toMin(t) < toMin(b.end) + (b.home ? 30 : 0) && toMin(b.start) - (b.home ? 30 : 0) < toMin(t) + duration);

  const add = () => {
    const p = providers.find((x) => String(x.provider_id) === String(providerId));
    onAdd({
      provider_id: Number(providerId),
      provider_name: p?.display_name || p?.name || "Provider",
      service_ids: [Number(serviceId)],
      service_name: service?.sub_service_name || "Service",
      price: Number(service?.price || 0),
      booking_date: date,
      booking_time: slot,
      service_mode: "in_store",
    });
    onClose();
  };

  return (
    <div className="border rounded-md p-3 mt-2">
      <select className={selectClass} value={providerId} onChange={(e) => setProviderId(e.target.value)}>
        <option value="">Choose a provider</option>
        {providers.map((p) => (
          <option key={p.provider_id} value={p.provider_id}>
            {p.display_name || p.name}
          </option>
        ))}
      </select>
      {services.length > 0 && (
        <select className={selectClass} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          <option value="">Choose one service</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.sub_service_name} · {CURRENCY}
              {Number(s.price || 0).toLocaleString()}
            </option>
          ))}
        </select>
      )}
      {service && <Input type="date" className="mb-2" value={date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />}
      {slots.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {slots.map((t) => (
            <Button key={t} type="button" size="sm" variant={slot === t ? "default" : "outline"} disabled={clashes(t)} onClick={() => setSlot(t)}>
              {t}
            </Button>
          ))}
        </div>
      )}
      {slots.some(clashes) && <p className="text-xs text-muted-foreground mb-2">Greyed-out times clash with another booking you already have. Home visits can be added from the mobile app.</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={!slot} onClick={add}>
          Add service
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
};

const GroupBuilderScreen = () => {
  const navigate = useNavigate();
  const keyRef = useRef(1);
  const [title, setTitle] = useState("");
  const [groupType, setGroupType] = useState("friends");
  const [members, setMembers] = useState([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [linked, setLinked] = useState(null);
  const [results, setResults] = useState([]);
  const [providers, setProviders] = useState([]);
  const [addingFor, setAddingFor] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    providersAPI
      .getWithServices({})
      .then((r) => setProviders(Array.isArray(r.data) ? r.data : r.data?.providers || []))
      .catch(() => setProviders([]));
  }, []);

  useEffect(() => {
    if (linked || name.trim().length < 3) {
      setResults([]);
      return undefined;
    }
    const t = setTimeout(() => {
      api
        .get(`/groups/search-users?q=${encodeURIComponent(name.trim())}`)
        .then((r) => setResults(r.data || []))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(t);
  }, [name, linked]);

  const addMember = () => {
    if (!name.trim()) return;
    if (!linked) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.trim())) return toast.error("Enter their email so we can send the invitation");
      if (whatsapp.replace(/\D/g, "").length < 7) return toast.error("Enter their WhatsApp number");
    }
    if (members.length >= MAX_MEMBERS) {
      toast.error(`A group can have at most ${MAX_MEMBERS} people`);
      return;
    }
    setMembers((m) => [...m, { key: keyRef.current++, name: name.trim(), member_auth_id: linked?.auth_id || null, email: linked ? "" : email.trim(), whatsapp: linked ? "" : whatsapp.trim(), lines: [] }]);
    setName("");
    setEmail("");
    setWhatsapp("");
    setLinked(null);
  };

  const addLine = (key, line) => setMembers((ms) => ms.map((m) => (m.key === key ? { ...m, lines: [...m.lines, line] } : m)));
  const removeLine = (key, idx) => setMembers((ms) => ms.map((m) => (m.key === key ? { ...m, lines: m.lines.filter((_, i) => i !== idx) } : m)));

  const total = members.reduce((s, m) => s + m.lines.reduce((a, l) => a + l.price, 0), 0);
  const ready = title.trim().length >= 2 && members.length > 0 && members.every((m) => m.lines.length > 0);

  const submit = async () => {
    setSaving(true);
    try {
      const body = {
        title: title.trim(),
        group_type: groupType,
        members: members.map((m) => ({
          name: m.name,
          member_auth_id: m.member_auth_id || undefined,
          email: m.email || undefined,
          whatsapp: m.whatsapp || undefined,
          lines: m.lines.map((l) => ({
            provider_id: l.provider_id,
            service_ids: l.service_ids,
            booking_date: l.booking_date,
            booking_time: l.booking_time,
            service_mode: "in_store",
          })),
        })),
      };
      const r = await api.post("/groups", body);
      toast.success("Group created. Pay now or let members pay their own share.");
      navigate(`/groups/${r.data.id}`);
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Could not create the group");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-background p-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={() => navigate("/groups")} aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1 className="text-xl font-semibold">New group</h1>
      </div>

      <Input placeholder="Group name, e.g. Ada's wedding" value={title} onChange={(e) => setTitle(e.target.value)} className="mb-2" />
      <select className={selectClass} value={groupType} onChange={(e) => setGroupType(e.target.value)}>
        {GROUP_TYPES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>

      <div className="flex gap-2 mb-1">
        <Input
          placeholder="Add a person (type a name or @username; pick their account if they have one)"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setLinked(null);
          }}
        />
        <Button type="button" onClick={addMember}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {results.map((r) => (
        <button
          key={r.auth_id}
          type="button"
          className="block w-full text-left border rounded-md p-2 mb-1 text-sm"
          onClick={() => {
            setLinked(r);
            setName(r.name);
            setResults([]);
          }}
        >
          {r.name}{r.username ? ` @${r.username}` : ""} (has an account)
        </button>
      ))}
      {name.trim().length > 0 && !linked && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-1">
          <Input type="email" placeholder="Their email (required)" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input type="tel" placeholder="Their WhatsApp number (required)" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
        </div>
      )}
      <p className="text-xs text-muted-foreground mb-4">People with an account can accept, see their session and pay their own share. Anyone without one gets an email invitation to accept, decline, sign up or continue as a guest. Up to {MAX_MEMBERS} people.</p>

      {members.map((m) => (
        <Card key={m.key} className="mb-3">
          <CardContent className="p-4">
            <p className="font-medium">
              {m.name}
              {m.member_auth_id ? <span className="ml-2 text-xs text-muted-foreground">has an account</span> : <span className="ml-2 text-xs text-muted-foreground">{m.email} · {m.whatsapp}</span>}
            </p>
            {m.lines.map((l, i) => (
              <div key={`${l.provider_id}-${l.booking_time}-${i}`} className="flex justify-between items-center text-sm mt-2">
                <span>
                  {l.service_name} · {l.provider_name} · {l.booking_date} {l.booking_time}
                </span>
                <span className="flex items-center gap-2">
                  {CURRENCY}
                  {l.price.toLocaleString()}
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove service" onClick={() => removeLine(m.key, i)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </span>
              </div>
            ))}
            {addingFor === m.key ? (
              <LineAdder providers={providers} onAdd={(line) => addLine(m.key, line)} onClose={() => setAddingFor(null)} />
            ) : (
              <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setAddingFor(m.key)}>
                <Plus className="h-4 w-4 mr-1" /> Add a service
              </Button>
            )}
          </CardContent>
        </Card>
      ))}

      <div className="flex justify-between font-medium my-4">
        <span>Total</span>
        <span>
          {CURRENCY}
          {total.toLocaleString()}
        </span>
      </div>
      <Button className="w-full" disabled={!ready || saving} onClick={submit}>
        {saving ? "Creating..." : "Create group"}
      </Button>
    </div>
  );
};

export default GroupBuilderScreen;
