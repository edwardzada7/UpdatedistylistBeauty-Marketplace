-- Phase 50: booking check-in and live session status. Safe to re-run.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS checked_in_by TEXT;          -- 'provider' | 'customer'
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS session_started_at TIMESTAMPTZ;
