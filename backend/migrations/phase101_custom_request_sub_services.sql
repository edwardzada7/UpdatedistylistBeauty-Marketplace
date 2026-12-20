-- Strict matching: exact picks as 'service_id:sub_service_id' (e.g. 'barbers:haircut'). Providers only see a request
-- when they offer one of those exact services (picks without a sub-service still match on the parent service).
alter table custom_requests add column if not exists sub_service_ids text[] not null default '{}';
create index if not exists custom_requests_sub_service_ids on custom_requests using gin (sub_service_ids);
notify pgrst, 'reload schema';
