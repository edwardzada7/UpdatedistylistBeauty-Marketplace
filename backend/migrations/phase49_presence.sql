-- Phase 49: online / away / offline status. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.user_presence (
  auth_id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'active',          -- active | away
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  show_status BOOLEAN NOT NULL DEFAULT TRUE
);
ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;  -- no policies: only the backend (service role) can read/write
