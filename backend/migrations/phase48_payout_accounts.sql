-- Phase 48: saved payout accounts (one per user). Safe to re-run.
CREATE TABLE IF NOT EXISTS public.payout_accounts (
  auth_id TEXT PRIMARY KEY,
  country_code TEXT NOT NULL DEFAULT 'NG',
  method TEXT NOT NULL DEFAULT 'bank',          -- bank | mobile_money (later)
  bank_code TEXT,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,                   -- name returned by the bank, not typed by the user
  name_match BOOLEAN,                           -- does the bank name match the KYC name
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Only the backend (service role) reads/writes this table.
ALTER TABLE public.payout_accounts ENABLE ROW LEVEL SECURITY;
NOTIFY pgrst, 'reload schema';
