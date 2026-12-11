-- Search the visible, filter-enabled values without adding a stored column or
-- copying the app's field catalog. The caller's RLS still applies to each row.
do $migration$
declare
  target record;
begin
  for target in
    select * from (values
      ('land_sales', 'sales'),
      ('improved_sales', 'improved-sales')
    ) as targets(table_name, database_key)
  loop
    execute format($definition$
      create or replace function public.results_keywords(public.%I)
      returns tsvector
      language sql
      stable
      set search_path = ''
      as $function$
        select to_tsvector('pg_catalog.simple', coalesce(string_agg(field.value, ' '), ''))
        from jsonb_each_text(to_jsonb($1) - array[
          'id', '_sale_date_raw', '_record_images', '_record_image_path', '_record_image_caption',
          'proposed_use_labels'
        ]) as field
        where field.key <> all (array(
          select case when left(hidden_key, 6) = 'extra:' then substr(hidden_key, 7) else hidden_key end
          from public.result_display_settings as settings
          cross join lateral unnest(settings.hidden_field_keys || settings.hidden_filter_keys) as hidden(hidden_key)
          where settings.database_key = %L and hidden_key is not null
        ));
      $function$;
    $definition$, target.table_name, target.database_key);
    execute format('revoke all on function public.results_keywords(public.%I) from public, anon', target.table_name);
    execute format('grant execute on function public.results_keywords(public.%I) to authenticated', target.table_name);
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
