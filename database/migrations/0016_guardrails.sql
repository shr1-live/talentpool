-- Guardrails. Safe to run more than once.
--  1. Nobody makes themselves staff: signing up as Sales or Manager records a request that an admin answers.
--  2. A sign-up never takes over an existing profile before the email address is confirmed.
--  3. Deleting a person no longer fails on the history they left behind (FK-BUG in TASKS.md).
set search_path = talentpool, public;

-- ---------------------------------------------------------------- 1. staff access is requested, then granted
alter table profiles add column if not exists requested_role text;
alter table profiles drop constraint if exists profiles_requested_role_check;
alter table profiles add constraint profiles_requested_role_check check (requested_role is null or requested_role in ('sales', 'manager'));
create index if not exists profiles_requested_role_idx on profiles (requested_role) where requested_role is not null;

-- ---------------------------------------------------------------- 2. sign-up hook (Supabase calls it; harmless elsewhere)
create or replace function talentpool.handle_new_user() returns trigger
language plpgsql security definer set search_path = talentpool, public as $$
declare
  v_role text := new.raw_user_meta_data->>'role';
begin
  if coalesce(new.raw_user_meta_data->>'app', '') <> 'talentpool' then
    return new;
  end if;
  begin
    -- The role in the metadata is chosen by whoever signs up, so it is only ever a request.
    insert into talentpool.profiles (user_id, email, full_name, role, requested_role)
    values (new.id, lower(new.email), coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)),
            'candidate', case when v_role in ('sales', 'manager') then v_role end)
    -- A profile with this email already exists (a manager added the person). The API links it on the first sign-in,
    -- which Supabase only allows once the address is confirmed. Linking here would hand it to an unconfirmed address.
    on conflict (email) do nothing;
  exception when others then
    raise warning 'talentpool.handle_new_user skipped for %: %', new.email, sqlerrm;
  end;
  return new;
end $$;

-- ---------------------------------------------------------------- 3. history survives the person who wrote it
do $$
declare c record;
begin
  for c in
    select con.conname, con.conrelid::regclass as tbl, a.attname as col
    from pg_constraint con
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
    where con.contype = 'f' and con.confrelid = 'talentpool.profiles'::regclass
      and con.confdeltype = 'a' and array_length(con.conkey, 1) = 1 and not a.attnotnull
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references talentpool.profiles(id) on delete set null', c.tbl, c.conname, c.col);
  end loop;
end $$;

-- ---------------------------------------------------------------- dashboard queries
create index if not exists interviews_starts_at_idx on interviews (starts_at) where status <> 'cancelled';
create index if not exists shortlists_created_at_idx on shortlists (created_at);
