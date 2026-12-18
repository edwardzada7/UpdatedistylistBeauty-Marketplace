-- Tips: a thank-you paid from the customer's wallet straight to the provider's wallet (no commission), with a note and an optional staff member. Safe to run more than once.
create table if not exists tips (
  id bigserial primary key,
  customer_auth_id text not null,
  customer_name text,
  provider_auth_id text not null,
  booking_id bigint,
  quote_id bigint,
  amount numeric not null,
  note text,
  staff_id bigint,
  staff_name text,
  status text not null default 'pending',   -- pending | paid | failed
  created_at timestamptz not null default now()
);
create unique index if not exists tips_one_per_booking on tips (booking_id) where booking_id is not null and status <> 'failed';
create unique index if not exists tips_one_per_quote on tips (quote_id) where quote_id is not null and status <> 'failed';
create index if not exists tips_provider on tips (provider_auth_id, id desc);
create index if not exists tips_customer on tips (customer_auth_id, id desc);
notify pgrst, 'reload schema';
