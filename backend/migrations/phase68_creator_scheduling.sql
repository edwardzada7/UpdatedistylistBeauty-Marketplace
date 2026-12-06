-- Creator scheduling: deliverable packages take days, not a calendar slot.
-- turnaround_days: how long a package takes (clients cannot pick a "needed by" date sooner).
-- max_active_projects: new project bookings pause when this many are open.
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS turnaround_days INTEGER NOT NULL DEFAULT 7;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS max_active_projects INTEGER NOT NULL DEFAULT 5;
