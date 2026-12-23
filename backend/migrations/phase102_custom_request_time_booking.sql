-- Custom requests carry an appointment time, and an accepted offer becomes a normal booking.
alter table custom_requests add column if not exists needed_time text;
alter table custom_request_applications add column if not exists booking_id bigint;
notify pgrst, 'reload schema';
