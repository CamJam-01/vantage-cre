-- Compare improvements numerically while preserving the provider text for
-- display, legacy text filters, and CSV. Office is in percentage points and
-- clear height is in feet, including provider values with inches.
do $migration$
declare
  target text;
  field record;
begin
  foreach target in array array['land_sales', 'improved_sales'] loop
    for field in
      select * from (values
        ('search_year_built', $sql$
          select substring(btrim($1."Year Built") from '^[0-9]{4}$')::numeric
        $sql$),
        ('search_percent_office', $sql$
          select public.sales_search_number(regexp_replace(btrim($1."Percent Office"), '%$', ''))
        $sql$),
        ('search_clear_height', $sql$
          select coalesce(
            public.sales_search_number($1."Clear Height"),
            public.sales_search_number(parts[1]) + coalesce(public.sales_search_number(parts[2]), 0) / 12
          )
          from (select regexp_match(
            lower(btrim($1."Clear Height")),
            $pattern$^([0-9]+(?:[.][0-9]+)?)\s*(?:ft[.]?|feet|foot|['′])(?:\s*-?\s*([0-9]+(?:[.][0-9]+)?)\s*(?:in[.]?|inches|inch|["″]))?$$pattern$
          ) as parts) height
        $sql$)
      ) as fields(function_name, body)
    loop
      execute format(
        'create or replace function public.%I(public.%I) returns numeric language sql immutable strict set search_path = %L as %L',
        field.function_name, target, '', field.body
      );
      execute format('revoke all on function public.%I(public.%I) from public, anon', field.function_name, target);
      execute format('grant execute on function public.%I(public.%I) to authenticated', field.function_name, target);
    end loop;
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
