-- Refund photo evidence, manual transfer reference, buyer escalation to admin.
ALTER TABLE public.shop_orders
  ADD COLUMN IF NOT EXISTS refund_evidence_urls JSONB,
  ADD COLUMN IF NOT EXISTS refund_transfer_ref VARCHAR(120),
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refund_escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refund_escalation_note TEXT;
