-- Allow the refund statuses (refunds are handled manually by the seller).
ALTER TABLE public.shop_orders DROP CONSTRAINT IF EXISTS shop_orders_status_check;
ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_status_check
  CHECK (status IN ('pending','paid','confirmed','processing','shipped','delivered','completed',
                    'canceled','cancelled','returned','refund_requested','refunded','failed'));
