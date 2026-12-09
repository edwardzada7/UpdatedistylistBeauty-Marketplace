-- phase77: each customer's home-screen choices (which sections to show and in what order)
CREATE TABLE IF NOT EXISTS public.dashboard_prefs (
  auth_id    uuid PRIMARY KEY,
  prefs      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.dashboard_prefs ENABLE ROW LEVEL SECURITY;
