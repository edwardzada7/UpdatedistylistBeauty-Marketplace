-- Custom requests phase 2: expiry, and paying/booking an accepted offer through the event payment engine. Safe to run more than once.
alter table custom_requests add column if not exists expires_at timestamptz;
update custom_requests set expires_at = created_at + interval '14 days' where expires_at is null;
alter table custom_request_applications add column if not exists quote_id bigint;
alter table event_quotes add column if not exists source text;
alter table event_quotes add column if not exists custom_request_id bigint;
alter table event_quotes add column if not exists custom_application_id bigint;
create index if not exists event_quotes_custom_app on event_quotes (custom_application_id);
notify pgrst, 'reload schema';
