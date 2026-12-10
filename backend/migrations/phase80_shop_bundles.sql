-- phase80: shop bundles (several of one seller's products at one price)
CREATE TABLE IF NOT EXISTS public.shop_bundles (
  id             bigserial PRIMARY KEY,
  seller_auth_id uuid NOT NULL,
  name           text NOT NULL,
  description    text,
  product_ids    bigint[] NOT NULL,
  price          numeric NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shop_bundles_seller_idx ON public.shop_bundles (seller_auth_id);
ALTER TABLE public.shop_bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_order_items ADD COLUMN IF NOT EXISTS bundle_id bigint;
