-- Phase 2: requirement lifecycle, pipeline stages, interview responses, feedback and outcomes,
-- allocations, availability tracking, reminders, email and admin.
-- Safe to run more than once.

set search_path = talentpool, public;

-- ---------------------------------------------------------------- requirements: close with a reason
alter table requirements add column if not exists closed_reason text;
alter table requirements add column if not exists closed_at timestamptz;
alter table requirements drop constraint if exists requirements_closed_reason_check;
alter table requirements add constraint requirements_closed_reason_check
  check (closed_reason is null or closed_reason in ('filled', 'cancelled', 'no_candidates'));

-- ---------------------------------------------------------------- pipeline: where each shortlisted person is
alter table shortlists add column if not exists stage text not null default 'shortlisted';
alter table shortlists add column if not exists stage_changed_at timestamptz not null default now();
alter table shortlists drop constraint if exists shortlists_stage_check;
alter table shortlists add constraint shortlists_stage_check
  check (stage in ('shortlisted', 'interview', 'selected', 'joined', 'released'));

-- ---------------------------------------------------------------- interviews: rounds and reminders
alter table interviews add column if not exists round smallint not null default 1;
alter table interviews add column if not exists reminded_24h_at timestamptz;
alter table interviews add column if not exists reminded_1h_at timestamptz;
alter table interviews add column if not exists ical_sequence int not null default 0;

-- ---------------------------------------------------------------- participants: response, feedback, outcome
alter table interview_participants add column if not exists rsvp text not null default 'pending';
alter table interview_participants add column if not exists rsvp_reason text;
alter table interview_participants add column if not exists rsvp_at timestamptz;
alter table interview_participants add column if not exists tech_rating smallint;
alter table interview_participants add column if not exists comm_rating smallint;
alter table interview_participants add column if not exists outcome_reason text;
alter table interview_participants add column if not exists feedback_by uuid references profiles(id);
alter table interview_participants add column if not exists feedback_at timestamptz;

alter table interview_participants drop constraint if exists interview_participants_rsvp_check;
alter table interview_participants add constraint interview_participants_rsvp_check
  check (rsvp in ('pending', 'accepted', 'declined', 'reschedule_requested'));
alter table interview_participants drop constraint if exists interview_participants_rsvp_reason_check;
alter table interview_participants add constraint interview_participants_rsvp_reason_check
  check (rsvp_reason is null or rsvp_reason in ('on_leave', 'time_clash', 'project_deadline', 'not_interested'));
alter table interview_participants drop constraint if exists interview_participants_tech_rating_check;
alter table interview_participants add constraint interview_participants_tech_rating_check
  check (tech_rating is null or tech_rating between 1 and 5);
alter table interview_participants drop constraint if exists interview_participants_comm_rating_check;
alter table interview_participants add constraint interview_participants_comm_rating_check
  check (comm_rating is null or comm_rating between 1 and 5);
alter table interview_participants drop constraint if exists interview_participants_outcome_check;
alter table interview_participants add constraint interview_participants_outcome_check
  check (outcome in ('pending', 'selected', 'rejected', 'on_hold', 'next_round'));
alter table interview_participants drop constraint if exists interview_participants_outcome_reason_check;
alter table interview_participants add constraint interview_participants_outcome_reason_check
  check (outcome_reason is null or outcome_reason in ('technical', 'communication', 'experience', 'availability', 'role_closed'));

-- ---------------------------------------------------------------- people: availability and account state
alter table profiles add column if not exists project_end_date date;
alter table profiles add column if not exists available_since timestamptz;   -- set when the person has free hours; null when fully booked
alter table profiles add column if not exists active boolean not null default true;
alter table profiles add column if not exists last_nudged_at timestamptz;

-- Start the availability clock for people who already have free hours.
update profiles set available_since = coalesce(available_since, updated_at)
 where role = 'candidate' and hours_booked < 40 and available_since is null;

-- ---------------------------------------------------------------- allocations: who joined which project
create table if not exists allocations (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references profiles(id) on delete cascade,
  requirement_id  uuid references requirements(id) on delete set null,
  project         text not null,
  hours_per_week  smallint not null check (hours_per_week between 1 and 40),
  start_date      date not null,
  end_date        date,
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now()
);
create index if not exists allocations_profile_idx on allocations(profile_id, start_date desc);

-- ---------------------------------------------------------------- "now available" alerts: one per person per role per week
create table if not exists availability_alerts (
  requirement_id  uuid not null references requirements(id) on delete cascade,
  profile_id      uuid not null references profiles(id) on delete cascade,
  alerted_at      timestamptz not null default now(),
  primary key (requirement_id, profile_id)
);

-- ---------------------------------------------------------------- notifications: new kinds
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('match', 'note', 'invite', 'reschedule', 'interest', 'system',
                  'available', 'reminder', 'result', 'rsvp', 'nudge', 'closed', 'approval')); -- 'approval' comes with 0010; listed here so a re-run accepts existing rows

-- ---------------------------------------------------------------- email queue (sent by the API's background worker)
create table if not exists email_outbox (
  id           uuid primary key default gen_random_uuid(),
  to_email     text not null,
  subject      text not null,
  html         text not null,
  ics          text,                                   -- calendar attachment for invites
  status       text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  attempts     smallint not null default 0,
  last_error   text,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);
create index if not exists email_outbox_status_idx on email_outbox(status, created_at);

-- ---------------------------------------------------------------- RLS on the new tables (deny by default; the API bypasses it)
do $$
declare t text;
begin
  foreach t in array array['allocations', 'availability_alerts', 'email_outbox'] loop
    execute format('alter table talentpool.%I enable row level security', t);
  end loop;
end $$;
