-- Chat between a client and an event planner about ONE event quote. Separate from booking chat. Safe to run more than once.
create table if not exists event_quote_messages (
  id bigserial primary key,
  quote_id bigint not null,
  sender_auth_id text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists event_quote_messages_quote on event_quote_messages (quote_id, id);
create index if not exists event_quote_messages_unread on event_quote_messages (quote_id, read_at);
notify pgrst, 'reload schema';
