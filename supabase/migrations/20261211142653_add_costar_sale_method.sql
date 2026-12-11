-- CoStar's Land Sales export includes Sale Method. Both sales paths share
-- the provider catalog, so store the optional text on each table.
alter table public.land_sales add column if not exists "Sale Method" text;
alter table public.improved_sales add column if not exists "Sale Method" text;

notify pgrst, 'reload schema';
