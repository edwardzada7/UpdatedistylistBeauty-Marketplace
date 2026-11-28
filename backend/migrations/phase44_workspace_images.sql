-- Phase 44: business providers can showcase their shop / salon / office photos. Safe to re-run.
ALTER TABLE public.stylists ADD COLUMN IF NOT EXISTS workspace_images JSONB NOT NULL DEFAULT '[]'::jsonb;
