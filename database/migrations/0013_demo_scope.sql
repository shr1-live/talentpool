-- Keep demo data and real data apart. Demo sign-ins see only demo people, requirements and clients;
-- registered users see only real ones. Safe to re-run.
set search_path = talentpool, public;

-- The backfill runs once, when the columns are first added. It must never run again: people a manager adds later also
-- have no Supabase user, and a second run would turn those real people into demo people.
do $$
declare first_run boolean := not exists (
  select 1 from information_schema.columns where table_schema = 'talentpool' and table_name = 'profiles' and column_name = 'is_demo');
begin
  alter table talentpool.profiles     add column if not exists is_demo boolean not null default false;
  alter table talentpool.requirements add column if not exists is_demo boolean not null default false;
  alter table talentpool.clients      add column if not exists is_demo boolean not null default false;
  if first_run then
    -- Demo people are the seeded ones: they have no Supabase user.
    update talentpool.profiles set is_demo = true where user_id is null;
    update talentpool.requirements set is_demo = true where created_by in (select id from talentpool.profiles where is_demo);
    update talentpool.clients set is_demo = true
      where id in (select client_id from talentpool.requirements where is_demo and client_id is not null)
        and id not in (select client_id from talentpool.requirements where not is_demo and client_id is not null);
  end if;
end $$;

-- A real client may share a name with a demo client ("Retail client"), so the name is unique per side.
alter table clients drop constraint if exists clients_name_key;
create unique index if not exists clients_name_scope_idx on clients (name, is_demo);
create index if not exists profiles_demo_idx on profiles (is_demo);
create index if not exists requirements_demo_idx on requirements (is_demo);
