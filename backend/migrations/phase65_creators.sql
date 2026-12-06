-- Content Creator tools: media kit, project brief on a booking, and deliverables with client approval.
CREATE TABLE IF NOT EXISTS public.creator_profiles (
  auth_id UUID PRIMARY KEY,
  niche VARCHAR(80),
  instagram VARCHAR(200),
  tiktok VARCHAR(200),
  youtube VARCHAR(200),
  website VARCHAR(300),
  followers_instagram INTEGER,
  followers_tiktok INTEGER,
  followers_youtube INTEGER,
  portfolio_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipment VARCHAR(300),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.booking_briefs (
  booking_id BIGINT PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  brief TEXT NOT NULL,
  reference_link VARCHAR(500),
  deadline DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.booking_deliverables (
  id BIGSERIAL PRIMARY KEY,
  booking_id BIGINT NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  links JSONB NOT NULL DEFAULT '[]'::jsonb,
  note VARCHAR(500),
  status VARCHAR(20) NOT NULL DEFAULT 'submitted',  -- submitted | approved | revision_requested
  review_note VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_deliverables_booking ON public.booking_deliverables (booking_id);
