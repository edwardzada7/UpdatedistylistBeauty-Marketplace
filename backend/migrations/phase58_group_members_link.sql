-- Optional link from a party member to a real account, with accept/decline.
ALTER TABLE public.booking_group_members
  ADD COLUMN IF NOT EXISTS member_auth_id UUID,
  ADD COLUMN IF NOT EXISTS invite_status VARCHAR(12) NOT NULL DEFAULT 'none';  -- none | invited | accepted | declined
CREATE INDEX IF NOT EXISTS idx_group_members_auth ON public.booking_group_members (member_auth_id);
