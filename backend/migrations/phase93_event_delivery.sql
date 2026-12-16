-- Event quote delivery + auto-release. Safe to run more than once.
alter table event_quotes add column if not exists delivered_at timestamptz;
alter table event_quotes add column if not exists delivery_note text;
alter table event_quotes add column if not exists disputed_at timestamptz;
alter table event_quotes add column if not exists dispute_note text;
notify pgrst, 'reload schema';
