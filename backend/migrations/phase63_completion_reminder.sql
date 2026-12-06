-- Lets a provider nudge the customer once per 6 hours to confirm a completed session.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS completion_reminded_at TIMESTAMPTZ;
