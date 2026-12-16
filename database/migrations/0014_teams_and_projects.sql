-- Reporting lines and real projects. Safe to run more than once.
--   projects: a named project (optionally for a client) owned by a manager. Candidates pick one; managers keep the list.
--   profiles.manager_id: the manager or team lead a person reports to (candidates choose it; managers can change it).
--   profiles.project_id: the project the person is on now. current_project keeps the name for older screens and exports.
set search_path = talentpool, public;

create table if not exists projects (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 120),
  client_name  text check (char_length(client_name) <= 120),
  manager_id   uuid references profiles(id) on delete set null,
  status       text not null default 'active' check (status in ('active', 'closed')),
  is_demo      boolean not null default false,  -- demo sign-ins see demo projects only (as in 0013)
  created_by   uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table projects add column if not exists is_demo boolean not null default false;
create unique index if not exists projects_name_key on projects (lower(name), is_demo);
create index if not exists projects_manager_idx on projects (manager_id);

alter table profiles add column if not exists manager_id uuid references profiles(id) on delete set null;
alter table profiles add column if not exists project_id uuid references projects(id) on delete set null;
create index if not exists profiles_manager_idx on profiles (manager_id);
create index if not exists profiles_project_idx on profiles (project_id);

-- Existing free-text projects become real projects, and people are linked to them.
insert into projects (name, is_demo)
select distinct on (lower(trim(current_project)), is_demo) trim(current_project), is_demo
from profiles where coalesce(trim(current_project), '') <> ''
on conflict do nothing;
update profiles p set project_id = pr.id
from projects pr
where p.project_id is null and coalesce(trim(p.current_project), '') <> '' and lower(trim(p.current_project)) = lower(pr.name) and pr.is_demo = p.is_demo;

alter table projects enable row level security;
