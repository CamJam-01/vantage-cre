-- Optional appraisal fields. Net Rental Area applies only to Improved Sales.
alter table public.land_sales add column if not exists _financing text;
alter table public.improved_sales
  add column if not exists _financing text,
  add column if not exists _net_rental_area numeric;

notify pgrst, 'reload schema';
