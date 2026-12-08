-- phase74: count searches (no personal data) so the admin dashboard can show "search to completed booking"
CREATE TABLE IF NOT EXISTS public.search_events (
  id          bigserial PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_events_created_idx ON public.search_events (created_at);
ALTER TABLE public.search_events ENABLE ROW LEVEL SECURITY;
