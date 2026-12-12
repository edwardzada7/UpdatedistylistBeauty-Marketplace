-- Flat-rate travel destinations: a provider lists places they travel to (e.g. Lagos 800, Abuja 1500).
-- Safe to run more than once.
create table if not exists provider_travel_rates (
  id bigserial primary key,
  provider_user_id integer not null,
  destination text not null,
  fee numeric not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists provider_travel_rates_uniq
  on provider_travel_rates (provider_user_id, lower(destination));
create index if not exists provider_travel_rates_provider
  on provider_travel_rates (provider_user_id);
