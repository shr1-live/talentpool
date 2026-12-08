-- 55 TalentPool: core schema (PostgreSQL 15+ / Supabase)
-- Single source of truth for the database. The .NET API maps to these tables with EF Core
-- but never creates or migrates them. Add changes as new numbered files.

-- Everything lives in its own schema, so TalentPool can share a Supabase project with other apps
-- without touching their tables. The API sets the same default schema (AppDbContext).
create schema if not exists talentpool;
set search_path = talentpool, public;

-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is needed.

-- ---------------------------------------------------------------- skills taxonomy
create table if not exists skill_categories (
  id          smallserial primary key,
  slug        text not null unique,
  name        text not null,
  sort_order  smallint not null default 0
);

create table if not exists skills (
  id          serial primary key,
  slug        text not null unique,                 -- canonical key, e.g. "dotnet-core"
  name        text not null,                        -- display name, e.g. ".NET Core"
  category_id smallint not null references skill_categories(id),
  aliases     text[] not null default '{}',         -- lower-case synonyms used by resume/JD parsing
  created_at  timestamptz not null default now()
);
create index if not exists skills_aliases_gin on skills using gin (aliases);

-- ---------------------------------------------------------------- people
create table if not exists profiles (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid unique,                    -- auth.users.id in Supabase; null for seeded demo people
  email              text not null unique,
  full_name          text not null,
  role               text not null default 'candidate' check (role in ('candidate', 'sales', 'admin')),
  title              text,                           -- e.g. ".NET Lead"
  years_experience   numeric(4,1) not null default 0 check (years_experience >= 0),
  location           text,
  current_project    text,
  project_role       text,
  hours_booked       smallint not null default 0 check (hours_booked between 0 and 40),
  open_to_work       boolean not null default true,
  notify_in_app      boolean not null default true,
  notify_email       boolean not null default true,
  resume_path        text,                           -- Supabase Storage object path
  resume_file_name   text,
  resume_updated_at  timestamptz,
  avatar_hue         text not null default '#D4DBFF',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists profiles_role_idx on profiles(role);

create table if not exists profile_skills (
  profile_id  uuid not null references profiles(id) on delete cascade,
  skill_id    int  not null references skills(id) on delete cascade,
  kind        text not null default 'has' check (kind in ('has', 'learning')),
  source      text not null default 'manual' check (source in ('manual', 'resume')),
  created_at  timestamptz not null default now(),
  primary key (profile_id, skill_id)
);
create index if not exists profile_skills_skill_idx on profile_skills(skill_id, kind);

-- ---------------------------------------------------------------- demand side
create table if not exists clients (
  id        uuid primary key default gen_random_uuid(),
  name      text not null unique,
  location  text
);

create table if not exists requirements (
  id               uuid primary key default gen_random_uuid(),
  title            text not null,
  short_title      text,
  client_id        uuid references clients(id),
  description      text not null default '',
  min_experience   numeric(4,1) not null default 0,
  hours_needed     smallint not null default 40 check (hours_needed between 1 and 40),
  start_date       date,
  status           text not null default 'open' check (status in ('open', 'on_hold', 'closed')),
  auto_notify      boolean not null default true,
  learning_credit  boolean not null default true,
  created_by       uuid references profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists requirements_status_idx on requirements(status, created_at desc);

create table if not exists requirement_skills (
  requirement_id  uuid not null references requirements(id) on delete cascade,
  skill_id        int  not null references skills(id),
  kind            text not null check (kind in ('must', 'nice')),
  source          text not null default 'manual' check (source in ('manual', 'jd')),
  primary key (requirement_id, skill_id)
);

-- cached ranking; recomputed when a requirement is posted or a profile changes
create table if not exists match_scores (
  requirement_id  uuid not null references requirements(id) on delete cascade,
  profile_id      uuid not null references profiles(id) on delete cascade,
  total           smallint not null,
  must_score      numeric(5,2) not null,
  nice_score      numeric(5,2) not null,
  exp_score       numeric(5,2) not null,
  bandwidth_score numeric(5,2) not null,
  rank            int not null,
  computed_at     timestamptz not null default now(),
  primary key (requirement_id, profile_id)
);
create index if not exists match_scores_rank_idx on match_scores(requirement_id, rank);

create table if not exists interests (
  requirement_id  uuid not null references requirements(id) on delete cascade,
  profile_id      uuid not null references profiles(id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (requirement_id, profile_id)
);

create table if not exists shortlists (
  requirement_id  uuid not null references requirements(id) on delete cascade,
  profile_id      uuid not null references profiles(id) on delete cascade,
  added_by        uuid references profiles(id),
  created_at      timestamptz not null default now(),
  primary key (requirement_id, profile_id)
);

-- ---------------------------------------------------------------- interviews
create table if not exists interviews (
  id                  uuid primary key default gen_random_uuid(),
  requirement_id      uuid not null references requirements(id) on delete cascade,
  mode                text not null default 'group' check (mode in ('group', 'individual')),
  title               text not null,
  starts_at           timestamptz not null,
  duration_minutes    smallint not null default 45,
  status              text not null default 'scheduled' check (status in ('scheduled', 'rescheduled', 'cancelled', 'completed')),
  previous_starts_at  timestamptz,
  meeting_url         text,
  created_by          uuid references profiles(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists interviews_req_idx on interviews(requirement_id);
create index if not exists interviews_start_idx on interviews(starts_at);

create table if not exists interview_participants (
  interview_id  uuid not null references interviews(id) on delete cascade,
  profile_id    uuid not null references profiles(id) on delete cascade,
  attendance    text not null default 'pending' check (attendance in ('pending', 'appeared', 'no_show')),
  outcome       text not null default 'pending' check (outcome in ('pending', 'selected', 'rejected')),
  primary key (interview_id, profile_id)
);
create index if not exists participants_profile_idx on interview_participants(profile_id);

-- ---------------------------------------------------------------- messaging
create table if not exists notifications (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references profiles(id) on delete cascade,
  type            text not null check (type in ('match', 'note', 'invite', 'reschedule', 'interest', 'system')),
  title           text not null,
  body            text not null default '',
  requirement_id  uuid references requirements(id) on delete cascade,
  interview_id    uuid references interviews(id) on delete cascade,
  sender_id       uuid references profiles(id),
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists notifications_profile_idx on notifications(profile_id, created_at desc);

create table if not exists activity_log (
  id              bigserial primary key,
  actor_id        uuid references profiles(id),
  requirement_id  uuid references requirements(id) on delete cascade,
  message         text not null,
  created_at      timestamptz not null default now()
);
create index if not exists activity_req_idx on activity_log(requirement_id, created_at desc);

-- ---------------------------------------------------------------- housekeeping
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists profiles_touch on profiles;
create trigger profiles_touch before update on profiles for each row execute function touch_updated_at();
drop trigger if exists requirements_touch on requirements;
create trigger requirements_touch before update on requirements for each row execute function touch_updated_at();
drop trigger if exists interviews_touch on interviews;
create trigger interviews_touch before update on interviews for each row execute function touch_updated_at();

-- ---------------------------------------------------------------- reporting views (dashboard)
create or replace view v_interview_facts as
select i.id as interview_id, i.requirement_id, r.client_id, i.starts_at, i.status,
       p.profile_id, p.attendance, p.outcome
from interviews i
join requirements r on r.id = i.requirement_id
join interview_participants p on p.interview_id = i.id
where i.status <> 'cancelled';

create or replace view v_skill_supply_demand as
select s.id as skill_id, s.name, c.name as category,
       (select count(*) from requirement_skills rs join requirements r on r.id = rs.requirement_id
         where rs.skill_id = s.id and r.status = 'open') as demand,
       (select count(*) from profile_skills ps join profiles pr on pr.id = ps.profile_id
         where ps.skill_id = s.id and ps.kind = 'has' and pr.role = 'candidate') as supply
from skills s join skill_categories c on c.id = s.category_id;
