-- phase84: user and provider feedback. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.app_feedback (
  id          bigserial PRIMARY KEY,
  auth_id     text NOT NULL,
  role        text,                          -- customer | provider
  kind        text NOT NULL DEFAULT 'general', -- general | booking | order | survey
  category    text,                          -- bug | idea | payment | other
  rating      int,                           -- 1-5, optional
  message     text,
  ref_type    text,                          -- booking | shop_order
  ref_id      text,
  status      text NOT NULL DEFAULT 'new',   -- new | seen | done
  admin_note  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_app_feedback_created ON public.app_feedback (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_feedback_once ON public.app_feedback (auth_id, ref_type, ref_id) WHERE ref_type IS NOT NULL;
NOTIFY pgrst, 'reload schema';
