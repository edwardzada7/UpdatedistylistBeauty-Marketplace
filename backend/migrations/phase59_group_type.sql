ALTER TABLE public.booking_groups ADD COLUMN IF NOT EXISTS group_type VARCHAR(30) NOT NULL DEFAULT 'other';
