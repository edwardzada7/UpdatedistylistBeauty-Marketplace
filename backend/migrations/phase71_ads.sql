-- phase71: advertising (ads shown behind landing / login / sign-up, with view + click counts)
CREATE TABLE IF NOT EXISTS public.ad_campaigns (
  id          bigserial PRIMARY KEY,
  title       text NOT NULL,
  advertiser  text NOT NULL,
  image_url   text NOT NULL,
  link_url    text,
  placements  text[] NOT NULL DEFAULT '{landing}',
  starts_on   date,
  ends_on     date,
  priority    int NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_events (
  id         bigserial PRIMARY KEY,
  ad_id      bigint NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('view','click')),
  placement  text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_events_ad_kind_idx ON public.ad_events (ad_id, kind, created_at);

-- Only the backend (service role) reads/writes these.
ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE VIEW public.ad_totals AS
  SELECT ad_id, kind, count(*)::int AS n FROM public.ad_events GROUP BY ad_id, kind;
ALTER VIEW public.ad_totals SET (security_invoker = true);

-- Public bucket for the ad images
INSERT INTO storage.buckets (id, name, public) VALUES ('ads', 'ads', true) ON CONFLICT (id) DO NOTHING;
