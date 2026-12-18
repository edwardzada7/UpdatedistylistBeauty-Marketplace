-- VAT on iStylist's own fee (commission) and a fee breakdown on each payout. Safe to run more than once.
alter table bookings add column if not exists vat_amount numeric;
alter table bookings add column if not exists vat_percentage numeric;
alter table bookings add column if not exists vat_mode text;
alter table bookings add column if not exists gross_amount numeric;
alter table event_quote_payments add column if not exists vat numeric;
notify pgrst, 'reload schema';
