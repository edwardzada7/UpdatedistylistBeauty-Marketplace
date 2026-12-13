-- Shop product categories. The products table did not have these columns, so listing a dropship or official
-- product failed with "Could not find the 'category' column of 'products'". Safe to run more than once.
alter table public.products add column if not exists category text;
alter table public.products add column if not exists main_category text;
alter table public.products add column if not exists subcategory text;
-- make the API see the new columns straight away
notify pgrst, 'reload schema';
