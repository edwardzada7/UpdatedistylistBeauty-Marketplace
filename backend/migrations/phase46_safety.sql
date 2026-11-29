-- Phase 46: SOS, check-ins and emergency contacts. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.emergency_contacts (
  auth_id TEXT PRIMARY KEY,
  name TEXT,
  phone TEXT,
  email TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.safety_alerts (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'sos',              -- sos | checkin_missed
  booking_id BIGINT,
  user_auth_id TEXT NOT NULL,
  role TEXT,                                     -- provider | customer
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'open',           -- open | resolved
  resolved_note TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_safety_alerts_status ON public.safety_alerts (status, created_at DESC);
CREATE TABLE IF NOT EXISTS public.booking_checkins (
  id BIGSERIAL PRIMARY KEY,
  booking_id BIGINT NOT NULL,
  user_auth_id TEXT NOT NULL,
  role TEXT,
  kind TEXT NOT NULL,                            -- arrived | safe | done
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_checkins_booking ON public.booking_checkins (booking_id, created_at DESC);
