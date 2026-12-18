-- Custom requests: the area is chosen from the service areas list; the street address is kept private until a provider is accepted.
alter table custom_requests add column if not exists area_id bigint;
alter table custom_requests add column if not exists address text;
notify pgrst, 'reload schema';
