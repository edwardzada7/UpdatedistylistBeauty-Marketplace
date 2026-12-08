-- phase70: names nobody can claim as an @username (add your own rows any time; the code also has a built-in list)
CREATE TABLE IF NOT EXISTS public.reserved_usernames (
  name text PRIMARY KEY CHECK (name = lower(name)),
  note text,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.reserved_usernames ENABLE ROW LEVEL SECURITY;
INSERT INTO public.reserved_usernames (name, note) VALUES
  ('istylist','brand'),('istylistng','brand'),('istylistofficial','brand'),('istylistsupport','brand'),
  ('support','official'),('admin','official'),('help','official'),('official','official'),('founder','official')
ON CONFLICT DO NOTHING;
-- To protect another name later, e.g. a celebrity or partner:  INSERT INTO public.reserved_usernames (name) VALUES ('theirname');
