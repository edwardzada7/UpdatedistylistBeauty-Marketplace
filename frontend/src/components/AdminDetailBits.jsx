import { Badge } from "@/components/ui/badge";

/** Small building blocks the admin detail dialogs share. */
export function KV({ label, children }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="flex gap-2 text-sm">
      <span className="text-gray-500 shrink-0 w-28">{label}</span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

export function Section({ title, children }) {
  return (
    <div className="rounded-md border p-3 space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</p>
      {children}
    </div>
  );
}

export function PersonBlock({ title, p }) {
  if (!p) return <Section title={title}><p className="text-sm text-gray-500">Account not found.</p></Section>;
  return (
    <Section title={title}>
      <KV label="Name">{p.name} {p.role ? <Badge variant="outline" className="ml-1 capitalize">{p.role === "stylist" ? "provider" : p.role}</Badge> : null}</KV>
      <KV label="Business">{p.business_name}</KV>
      <KV label="Email">{p.email}</KV>
      <KV label="Phone">{p.phone}</KV>
      <KV label="Location">{[p.location_address, p.city, p.country].filter(Boolean).join(", ")}</KV>
      <KV label="Joined">{p.created_at ? new Date(p.created_at).toLocaleDateString() : null}</KV>
      {p.note ? <KV label="Note">{p.note}</KV> : null}
      <KV label="Auth ID"><span className="font-mono text-[10px]">{p.auth_id}</span></KV>
    </Section>
  );
}

export function Photos({ urls = [] }) {
  if (!urls.length) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      {urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="w-full h-40 object-cover rounded-md border" loading="lazy" /></a>
      ))}
    </div>
  );
}

export const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;
