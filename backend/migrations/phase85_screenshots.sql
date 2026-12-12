-- phase85: screenshot attachments on support tickets and feedback. Safe to re-run.
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS attachment_urls jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.app_feedback   ADD COLUMN IF NOT EXISTS attachment_urls jsonb NOT NULL DEFAULT '[]'::jsonb;
NOTIFY pgrst, 'reload schema';
