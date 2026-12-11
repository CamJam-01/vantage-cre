-- Keep skipped header names available for Admin review without granting access
-- to the review queue to everyone who can import records.

create table if not exists public.sales_skipped_csv_headers (
  header_key text primary key,
  header_name text not null check (btrim(header_name) <> ''),
  path_ids text[] not null check (
    cardinality(path_ids) > 0 and path_ids <@ array['land', 'improved']::text[]
  ),
  last_seen_at timestamptz not null default now(),
  disposition text not null default 'pending'
    check (disposition in ('pending', 'ignored', 'queued_costar', 'queued_dbms'))
);

alter table public.sales_skipped_csv_headers enable row level security;

revoke all on public.sales_skipped_csv_headers from public, anon, authenticated;
grant select on public.sales_skipped_csv_headers to authenticated;
grant update (disposition) on public.sales_skipped_csv_headers to authenticated;

drop policy if exists "admins can read skipped CSV headers" on public.sales_skipped_csv_headers;
create policy "admins can read skipped CSV headers" on public.sales_skipped_csv_headers
  for select to authenticated
  using ((select public.current_user_active()) and (select public.current_user_role()) = 'Admin');

drop policy if exists "admins can resolve pending skipped CSV headers" on public.sales_skipped_csv_headers;
create policy "admins can resolve pending skipped CSV headers" on public.sales_skipped_csv_headers
  for update to authenticated
  using (
    disposition = 'pending'
    and (select public.current_user_active()) and (select public.current_user_role()) = 'Admin'
  )
  with check (
    disposition in ('ignored', 'queued_costar', 'queued_dbms')
    and (select public.current_user_active()) and (select public.current_user_role()) = 'Admin'
  );

-- Editors can report header observations but cannot read or resolve the queue.
-- Hash the normalized name so even an oversized header can be indexed.
create or replace function public.record_sales_skipped_csv_headers(p_path_id text, p_headers text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or public.current_user_active() is not true
    or coalesce(public.current_user_role(), '') not in ('Editor', 'Admin')
  then
    raise exception 'Only active Editors and Admins can report skipped CSV headers.'
      using errcode = '42501';
  end if;

  if p_path_id is null or p_path_id not in ('land', 'improved') then
    raise exception 'Unknown sales path.' using errcode = '22023';
  end if;

  insert into public.sales_skipped_csv_headers as existing (header_key, header_name, path_ids)
  select distinct on (header_key)
    encode(sha256(convert_to(lower(btrim(name)), 'UTF8')), 'hex') as header_key,
    btrim(name),
    array[p_path_id]
  from unnest(p_headers) with ordinality as headers(name, position)
  where btrim(name) <> ''
  order by header_key, position
  on conflict (header_key) do update set
    last_seen_at = greatest(existing.last_seen_at, excluded.last_seen_at),
    path_ids = case
      when excluded.path_ids <@ existing.path_ids then existing.path_ids
      else existing.path_ids || excluded.path_ids
    end;
end;
$$;

revoke all on function public.record_sales_skipped_csv_headers(text, text[]) from public, anon, authenticated;
grant execute on function public.record_sales_skipped_csv_headers(text, text[]) to authenticated;

notify pgrst, 'reload schema';
