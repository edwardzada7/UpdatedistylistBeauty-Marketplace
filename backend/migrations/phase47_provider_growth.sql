-- Provider growth levels (Bronze/Silver/Gold/Platinum). Safe to re-run.
ALTER TABLE public.stylists ADD COLUMN IF NOT EXISTS growth_level TEXT NOT NULL DEFAULT 'none';
ALTER TABLE public.stylists ADD COLUMN IF NOT EXISTS growth_rank INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.stylists ADD COLUMN IF NOT EXISTS growth_updated_at TIMESTAMPTZ;
ALTER TABLE public.stylists ADD COLUMN IF NOT EXISTS growth_grace_until TIMESTAMPTZ;
NOTIFY pgrst, 'reload schema';
