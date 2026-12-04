-- Optional appraisal annotations belong to the app. Both sales tables keep
-- the same CoStar CSV contract and use their existing sales RLS policies.
do $$
declare
  sales_table text;
begin
  foreach sales_table in array array['land_sales', 'improved_sales'] loop
    execute format($ddl$
      alter table public.%I
        add column if not exists _unit_types text,
        add column if not exists _land_to_building_ratio numeric,
        add column if not exists _post_sale_adjustment numeric,
        add column if not exists _adjusted_sale_price numeric,
        add column if not exists _property_rights text,
        add column if not exists _average_size_sf_studio_units numeric,
        add column if not exists _average_size_sf_1_bedroom_units numeric,
        add column if not exists _average_size_sf_2_bedroom_units numeric,
        add column if not exists _average_size_sf_3_bedroom_units numeric,
        add column if not exists _asking_price_per_month_studio_units numeric,
        add column if not exists _asking_price_per_month_1_bedroom_units numeric,
        add column if not exists _asking_price_per_month_2_bedroom_units numeric,
        add column if not exists _asking_price_per_month_3_bedroom_units numeric,
        add column if not exists _number_of_buildings integer,
        add column if not exists _net_building_area_sf numeric,
        add column if not exists _verification_date date,
        add column if not exists _conditioned_area_pct numeric,
        add column if not exists _net_land_area_ac numeric,
        add column if not exists _topography text,
        add column if not exists _access text,
        add column if not exists _visibility text,
        add column if not exists _available_utilities text,
        add column if not exists _reason_for_adjustment text,
        add column if not exists _listing_date date,
        add column if not exists _contract_date date
    $ddl$, sales_table);
  end loop;
end $$;

notify pgrst, 'reload schema';
