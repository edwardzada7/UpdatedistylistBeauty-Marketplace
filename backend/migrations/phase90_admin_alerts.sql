-- Admin alerts feed (what needs your attention). Safe to run more than once.
create table if not exists admin_alerts (
  id bigserial primary key,
  kind text not null,          -- dropship_order | event_payment | report | support | feedback | withdrawal
  title text not null,
  message text,
  link text,                   -- admin page to open, e.g. /admin/dropship
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists admin_alerts_unread on admin_alerts (read, created_at desc);
notify pgrst, 'reload schema';
