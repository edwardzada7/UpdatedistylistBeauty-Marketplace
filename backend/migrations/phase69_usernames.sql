-- phase69: @usernames (unique, case-insensitive; changeable once every 30 days)
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS username_changed_at timestamptz;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_username_format;
ALTER TABLE public.users ADD CONSTRAINT users_username_format
  CHECK (username IS NULL OR username ~ '^[a-z0-9][a-z0-9_.]{2,19}$');
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_uniq ON public.users (lower(username)) WHERE username IS NOT NULL;
