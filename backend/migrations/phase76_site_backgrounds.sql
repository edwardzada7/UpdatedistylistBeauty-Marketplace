-- phase76: editable backgrounds for the landing page and the mobile login / sign-up screens (images and short videos)
CREATE TABLE IF NOT EXISTS public.site_backgrounds (
  id         bigserial PRIMARY KEY,
  placement  text NOT NULL CHECK (placement IN ('landing','login','signup')),
  kind       text NOT NULL CHECK (kind IN ('image','video')),
  url        text NOT NULL,
  poster_url text,
  label      text,
  place_name text,
  seconds    int  NOT NULL DEFAULT 6 CHECK (seconds BETWEEN 3 AND 30),
  sort       int  NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS site_backgrounds_place_idx ON public.site_backgrounds (placement, active, sort);
ALTER TABLE public.site_backgrounds ENABLE ROW LEVEL SECURITY;

-- Public bucket for the uploads (images up to 5 MB, videos up to 10 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('backgrounds', 'backgrounds', true, 12582912)
ON CONFLICT (id) DO NOTHING;
