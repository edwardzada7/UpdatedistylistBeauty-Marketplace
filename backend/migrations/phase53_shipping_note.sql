-- Phase 53: seller shipping / delivery note. Safe to re-run.
ALTER TABLE public.provider_prefs ADD COLUMN IF NOT EXISTS shipping_note TEXT;
