-- One refund request per order, with reason, seller decline and the status to restore.
ALTER TABLE public.shop_orders
  ADD COLUMN IF NOT EXISTS refund_reason TEXT,
  ADD COLUMN IF NOT EXISTS refund_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refund_decline_reason TEXT,
  ADD COLUMN IF NOT EXISTS refund_declined_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS status_before_refund VARCHAR(30);
