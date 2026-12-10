-- Resume builder: a master resume per person and a copy tailored to each requirement.
-- Safe to run more than once.

set search_path = talentpool, public;

create table if not exists resumes (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references profiles(id) on delete cascade,
  requirement_id uuid references requirements(id) on delete cascade,   -- null = master resume
  data           jsonb not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
-- One master and one tailored copy per requirement, per person.
create unique index if not exists resumes_one_per_target
  on resumes (profile_id, coalesce(requirement_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists resumes_requirement_idx on resumes (requirement_id);

-- Deny by default; the API reads and writes with its own connection.
alter table resumes enable row level security;
