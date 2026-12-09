-- phase78: provider service packages (bundles): several services sold together at one price
CREATE TABLE IF NOT EXISTS public.service_bundles (
  id            bigserial PRIMARY KEY,
  provider_id   bigint NOT NULL,          -- users.id of the provider
  name          text NOT NULL,
  description   text,
  service_ids   bigint[] NOT NULL,
  price         numeric NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_bundles_provider_idx ON public.service_bundles (provider_id);
ALTER TABLE public.service_bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS bundle_id bigint;
