-- Daymark sync. Paste all of this into Supabase's SQL Editor and choose Run. Running it again is safe and keeps your data.

create table if not exists public.planner_records (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null check (length(key) between 1 and 300),
  value jsonb,                       -- null means deleted
  edited timestamptz not null,       -- when a device made the change
  seq bigint not null,               -- the order changes arrived in
  primary key (user_id, key)
);
create unique index if not exists planner_records_order on public.planner_records (user_id, seq);
create sequence if not exists public.planner_seq;

-- People can read only their own records, and change them only through push_planner.
alter table public.planner_records enable row level security;
revoke all on public.planner_records from public, anon, authenticated;
revoke all on sequence public.planner_seq from public, anon, authenticated;
grant select on public.planner_records to authenticated;
drop policy if exists "Own planner only" on public.planner_records;
create policy "Own planner only" on public.planner_records for select to authenticated using ((select auth.uid()) = user_id);

-- Roughly how much room one person's records take, in bytes.
create or replace function public.planner_size(person uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(100 + octet_length(key) + coalesce(pg_column_size(value), 0)), 0)::bigint from public.planner_records where user_id = person
$$;
revoke all on function public.planner_size(uuid) from public, anon, authenticated;

create or replace function public.push_planner(changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  before bigint;
  after bigint;
begin
  -- A deleted account's devices can still hold a sign-in for up to an hour. PT401 makes the app ask to sign in again.
  if me is null or not exists (select 1 from auth.users where id = me) then raise exception 'Sign in first' using errcode = 'PT401'; end if;
  if jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > 1000 or pg_column_size(changes) > 8000000 then
    raise exception 'Too much at once' using errcode = '22023';
  end if;
  -- One device at a time per person, so another device reading in order can't miss anything.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  before := public.planner_size(me);
  insert into public.planner_records as r (user_id, key, value, edited, seq)
  select me, x.key, nullif(x.value, 'null'::jsonb), least(x.edited, clock_timestamp()), nextval('public.planner_seq')
  from (select distinct on (c ->> 'key') c ->> 'key' as key, c -> 'value' as value, (c ->> 'edited')::timestamptz as edited
        from jsonb_array_elements(changes) c order by c ->> 'key', (c ->> 'edited')::timestamptz desc) x
  on conflict (user_id, key) do update set value = excluded.value, edited = excluded.edited, seq = excluded.seq
  where excluded.edited >= r.edited;
  -- Room for years of planning, while stopping one person from filling the whole database. Making a full planner smaller always works.
  after := public.planner_size(me);
  if after > 5000000 and after > before then
    raise exception 'Your synced planner is full. Delete some old notes or plans, and syncing will carry on.' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.push_planner(jsonb) from public, anon;
grant execute on function public.push_planner(jsonb) to authenticated;

-- Erases the signed-in person's account. Their records go with it.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = 'PT401'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
