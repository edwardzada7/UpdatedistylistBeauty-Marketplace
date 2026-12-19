-- A custom request can ask for several services at once. service_id stays the first one; service_ids lists all (parent services).
alter table custom_requests add column if not exists service_ids text[] not null default '{}';
create index if not exists custom_requests_service_ids on custom_requests using gin (service_ids);
notify pgrst, 'reload schema';
