-- Who funded a booking when a group member pays their own share from their own wallet.
-- NULL = the booking owner paid. Refunds and escrow release use this wallet when set.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS payer_auth_id VARCHAR(64);
