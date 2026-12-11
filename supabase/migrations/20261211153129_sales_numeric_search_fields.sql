-- Give range filters a numeric projection without changing provider text
-- values, CSV round trips, or the legacy text-search operators.
create or replace function public.sales_search_number(raw text)
returns numeric
language sql
immutable
strict
set search_path = ''
as $$
  select case
    when length(cleaned) <= 128
      and cleaned ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$'
    then cleaned::numeric
  end
  from (select replace(replace(btrim(raw), ',', ''), '$', '') as cleaned) numbers;
$$;

revoke all on function public.sales_search_number(text) from public, anon;
grant execute on function public.sales_search_number(text) to authenticated;

do $$
declare
  target text;
  field record;
begin
  foreach target in array array['land_sales', 'improved_sales'] loop
    for field in
      select * from (values
        ('Price Per SF', 'search_price_per_sf'),
        ('Price Per SF (Net)', 'search_price_per_sf_net'),
        ('Building SF', 'search_building_sf'),
        ('Price Per Room', 'search_price_per_room'),
        ('Price Per Unit', 'search_price_per_unit'),
        ('Number of Units', 'search_number_of_units'),
        ('Avg Unit SF', 'search_avg_unit_sf')
      ) as fields(column_name, function_name)
    loop
      execute format(
        'create or replace function public.%I(public.%I) returns numeric language sql immutable strict set search_path = %L as %L',
        field.function_name, target, '', format('select public.sales_search_number($1.%I)', field.column_name)
      );
      execute format('revoke all on function public.%I(public.%I) from public, anon', field.function_name, target);
      execute format('grant execute on function public.%I(public.%I) to authenticated', field.function_name, target);
    end loop;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
