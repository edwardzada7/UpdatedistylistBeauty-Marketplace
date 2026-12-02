-- Phase 52: seller shop return policy. Safe to re-run.
ALTER TABLE public.provider_prefs ADD COLUMN IF NOT EXISTS return_policy TEXT;
ALTER TABLE public.provider_prefs ADD COLUMN IF NOT EXISTS return_window_days INTEGER; -- NULL = default (7), 0 = no returns
