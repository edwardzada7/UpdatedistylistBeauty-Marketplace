-- Phase 51: provider work photos (not the feed), map visibility, dashboard layout. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.provider_work_photos (
  id BIGSERIAL PRIMARY KEY,
  auth_id TEXT NOT NULL,
  url TEXT NOT NULL,
  caption TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provider_work_photos_auth_idx ON public.provider_work_photos (auth_id, position);
ALTER TABLE public.provider_work_photos ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.provider_prefs (
  auth_id TEXT PRIMARY KEY,
  show_location BOOLEAN,                 -- NULL = default (on for businesses, off for individuals)
  dashboard_layout JSONB,                -- {"order": [...], "hidden": [...]}
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.provider_prefs ENABLE ROW LEVEL SECURITY;
