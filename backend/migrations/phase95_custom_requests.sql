-- Custom requests: a customer describes a job (with photos/videos), relevant providers apply, the customer chats and accepts.
-- Safe to run more than once.
create table if not exists custom_requests (
  id bigserial primary key,
  customer_auth_id text not null,
  customer_name text,
  category_id text,
  service_id text not null,
  service_name text,
  title text not null,
  details text,
  area text,
  budget numeric,
  needed_by date,
  media jsonb not null default '[]'::jsonb,   -- [{url, kind: image|video}] the mood board
  status text not null default 'open',        -- open | closed | cancelled
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists custom_requests_customer on custom_requests (customer_auth_id, status);
create index if not exists custom_requests_service on custom_requests (service_id, status, id desc);

create table if not exists custom_request_applications (
  id bigserial primary key,
  request_id bigint not null references custom_requests(id) on delete cascade,
  provider_auth_id text not null,
  provider_user_id integer,
  provider_name text,
  price numeric not null,
  message text,
  media jsonb not null default '[]'::jsonb,   -- optional sample photos from the provider
  status text not null default 'applied',     -- applied | accepted | declined | withdrawn
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (request_id, provider_auth_id)
);
create index if not exists custom_request_apps_provider on custom_request_applications (provider_auth_id, status);

create table if not exists custom_request_messages (
  id bigserial primary key,
  application_id bigint not null references custom_request_applications(id) on delete cascade,
  sender_auth_id text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists custom_request_msgs_app on custom_request_messages (application_id, id);
notify pgrst, 'reload schema';
