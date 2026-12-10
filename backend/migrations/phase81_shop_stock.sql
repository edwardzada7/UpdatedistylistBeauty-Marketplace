-- phase81: shop stock tracking
ALTER TABLE public.shop_order_items ADD COLUMN IF NOT EXISTS listing_id bigint;   -- set when the buyer bought a seller's resale listing
ALTER TABLE public.shop_orders      ADD COLUMN IF NOT EXISTS stock_taken boolean NOT NULL DEFAULT false;
