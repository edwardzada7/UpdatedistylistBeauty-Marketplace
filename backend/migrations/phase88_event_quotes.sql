-- Event planner quote requests. Safe to run more than once.
create table if not exists event_quotes (
  id bigserial primary key,
  customer_auth_id text not null,
  customer_name text,
  provider_auth_id text not null,
  provider_user_id integer,
  event_type text not null,
  event_date date,
  venue text,
  guests integer,
  budget numeric,
  notes text,
  status text not null default 'requested',  -- requested | quoted | accepted | declined | cancelled
  quote_amount numeric,
  deposit_percent integer,
  quote_note text,
  quoted_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists event_quotes_provider on event_quotes (provider_auth_id, status);
create index if not exists event_quotes_customer on event_quotes (customer_auth_id, status);
notify pgrst, 'reload schema';

-- Allow the new provider type if the stylists table restricts provider_type values.
do $$ begin
  alter table stylists drop constraint if exists stylists_provider_type_check;
exception when others then null;
end $$;
