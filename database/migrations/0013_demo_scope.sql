-- Keep demo data and real data apart. Demo sign-ins see only demo people, requirements and clients;
-- registered users see only real ones. Safe to re-run.
set search_path = talentpool, public;

alter table profiles     add column if not exists is_demo boolean not null default false;
alter table requirements add column if not exists is_demo boolean not null default false;
alter table clients      add column if not exists is_demo boolean not null default false;

-- Demo people are the seeded ones: they have no Supabase user.
update profiles set is_demo = true where user_id is null and is_demo = false;
update requirements set is_demo = true where is_demo = false and created_by in (select id from profiles where is_demo);
update clients set is_demo = true where is_demo = false
  and id in (select client_id from requirements where is_demo and client_id is not null)
  and id not in (select client_id from requirements where not is_demo and client_id is not null);

-- A real client may share a name with a demo client ("Retail client"), so the name is unique per side.
alter table clients drop constraint if exists clients_name_key;
create unique index if not exists clients_name_scope_idx on clients (name, is_demo);
create index if not exists profiles_demo_idx on profiles (is_demo);
create index if not exists requirements_demo_idx on requirements (is_demo);
