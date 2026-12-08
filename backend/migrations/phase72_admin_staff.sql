-- phase72: admin staff accounts with roles, and an audit log of what they did
CREATE TABLE IF NOT EXISTS public.admin_staff (
  id          bigserial PRIMARY KEY,
  auth_id     text NOT NULL UNIQUE,
  email       text,
  name        text,
  role        text NOT NULL CHECK (role IN ('finance','support','verification','content')),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_audit (
  id          bigserial PRIMARY KEY,
  staff_id    bigint,
  actor       text NOT NULL,          -- staff email, or 'owner'
  role        text NOT NULL,          -- owner / finance / support / verification / content
  method      text NOT NULL,
  path        text NOT NULL,          -- no query string and no request body are stored
  status      int,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_audit_created_idx ON public.admin_audit (created_at DESC);

ALTER TABLE public.admin_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit ENABLE ROW LEVEL SECURITY;
