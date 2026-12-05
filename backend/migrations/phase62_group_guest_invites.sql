-- Group booking: contact details and email-invite links for people without an iStylist account.
ALTER TABLE public.booking_group_members
  ADD COLUMN IF NOT EXISTS email VARCHAR(160),
  ADD COLUMN IF NOT EXISTS whatsapp VARCHAR(30),
  ADD COLUMN IF NOT EXISTS invite_token VARCHAR(80),
  ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS booking_group_members_invite_token_idx
  ON public.booking_group_members (invite_token) WHERE invite_token IS NOT NULL;
