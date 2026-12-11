-- phase82: dropship (iStylist is the seller; suppliers are hidden from buyers). Safe to re-run.
CREATE TABLE IF NOT EXISTS public.dropship_suppliers (
  id            bigserial PRIMARY KEY,
  name          text NOT NULL,
  origin        text NOT NULL DEFAULT 'local',        -- local | international
  country       text,
  contact_name  text,
  contact_phone text,
  contact_email text,
  notes         text,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Private details of a dropship product. Never returned by public shop endpoints.
CREATE TABLE IF NOT EXISTS public.dropship_products (
  product_id    bigint PRIMARY KEY,
  supplier_id   bigint,
  cost_price    numeric NOT NULL DEFAULT 0,
  lead_days_min int NOT NULL DEFAULT 2,
  lead_days_max int NOT NULL DEFAULT 5,
  origin        text NOT NULL DEFAULT 'local',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per paid shop order that contains dropship items.
CREATE TABLE IF NOT EXISTS public.dropship_orders (
  order_id           bigint PRIMARY KEY,
  status             text NOT NULL DEFAULT 'awaiting_supplier', -- awaiting_supplier | sent_to_supplier | shipped | delivered | problem | cancelled
  promised_date      date,
  sent_at            timestamptz,
  shipped_at         timestamptz,
  delivered_at       timestamptz,
  buyer_confirmed_at timestamptz,
  auto_release_at    timestamptz,
  tracking_carrier   text,
  tracking_number    text,
  admin_note         text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- What you owe each supplier for each line. held -> payable (after delivery) -> paid.
CREATE TABLE IF NOT EXISTS public.dropship_order_items (
  id               bigserial PRIMARY KEY,
  order_id         bigint NOT NULL,
  order_item_id    bigint,
  product_id       bigint NOT NULL,
  supplier_id      bigint,
  quantity         int NOT NULL DEFAULT 1,
  cost_total       numeric NOT NULL DEFAULT 0,
  sale_total       numeric NOT NULL DEFAULT 0,
  pay_status       text NOT NULL DEFAULT 'held',           -- held | payable | paid | cancelled
  supplier_paid_at timestamptz,
  supplier_pay_ref text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_item_id)
);
CREATE INDEX IF NOT EXISTS dropship_items_order_idx ON public.dropship_order_items (order_id);
CREATE INDEX IF NOT EXISTS dropship_items_supplier_idx ON public.dropship_order_items (supplier_id, pay_status);

ALTER TABLE public.dropship_suppliers   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dropship_products    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dropship_orders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dropship_order_items ENABLE ROW LEVEL SECURITY;
