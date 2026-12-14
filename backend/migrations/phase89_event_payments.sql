-- Event quote payments: deposit and balance milestones for accepted event quotes. Safe to run more than once.
create table if not exists event_quote_payments (
  id bigserial primary key,
  quote_id bigint not null,
  label text not null,                      -- Deposit | Balance | Full payment
  amount numeric not null,
  status text not null default 'due',       -- due | paid (held by iStylist) | released (to the planner) | refunded
  reference text,
  processed boolean not null default false,
  commission numeric,
  paid_at timestamptz,
  released_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists event_quote_payments_uniq on event_quote_payments (quote_id, label);
create index if not exists event_quote_payments_status on event_quote_payments (status);
notify pgrst, 'reload schema';
