-- Group booking ("party"): one organiser, up to 15 members (no accounts needed), many services/providers.
CREATE TABLE IF NOT EXISTS public.booking_groups (
  id BIGSERIAL PRIMARY KEY,
  organiser_auth_id UUID NOT NULL,
  title VARCHAR(120) NOT NULL,
  event_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending_payment',  -- pending_payment | paid | canceled
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_mode VARCHAR(20) NOT NULL DEFAULT 'organiser',  -- organiser now, 'split' later
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_booking_groups_organiser ON public.booking_groups (organiser_auth_id);

CREATE TABLE IF NOT EXISTS public.booking_group_members (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL REFERENCES public.booking_groups(id) ON DELETE CASCADE,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(30),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_group_members_group ON public.booking_group_members (group_id);

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS group_id BIGINT REFERENCES public.booking_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS member_id BIGINT REFERENCES public.booking_group_members(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_group ON public.bookings (group_id);
