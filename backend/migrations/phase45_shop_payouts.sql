-- Phase 45: shop seller payouts (held -> released to seller wallet). Safe to re-run.
CREATE TABLE IF NOT EXISTS public.shop_payouts (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL,
  seller_auth_id TEXT NOT NULL,
  gross NUMERIC NOT NULL DEFAULT 0,
  commission_pct NUMERIC NOT NULL DEFAULT 0,
  commission NUMERIC NOT NULL DEFAULT 0,
  net NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'held',      -- held | released | void
  due_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, seller_auth_id)
);
CREATE INDEX IF NOT EXISTS idx_shop_payouts_status ON public.shop_payouts (status, due_at);
CREATE INDEX IF NOT EXISTS idx_shop_payouts_seller ON public.shop_payouts (seller_auth_id);
