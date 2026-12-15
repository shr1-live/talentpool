-- Resource approvals: Sales asks a team lead "is this person free for this requirement?" and the lead
-- answers with one tap, from the app, an email, a Teams card or a phone. Safe to run more than once.
set search_path = talentpool, public;

create table if not exists resource_requests (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references profiles(id) on delete cascade,      -- the candidate asked for
  requirement_id  uuid references requirements(id) on delete set null,          -- null = general availability check
  requested_by    uuid references profiles(id) on delete set null,              -- the Sales person
  approver_id     uuid references profiles(id) on delete set null,              -- a named lead; null = any manager
  hours_per_week  smallint not null default 40 check (hours_per_week between 1 and 40),
  start_date      date,
  note            text check (char_length(note) <= 500),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  decision_note   text check (char_length(decision_note) <= 500),
  decided_by      uuid references profiles(id) on delete set null,
  decided_via     text check (decided_via in ('app', 'email', 'teams', 'mobile')),
  decided_at      timestamptz,
  reminded_at     timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists resource_requests_status_idx on resource_requests (status, created_at desc);
create index if not exists resource_requests_profile_idx on resource_requests (profile_id);
create index if not exists resource_requests_requirement_idx on resource_requests (requirement_id);
create index if not exists resource_requests_requested_by_idx on resource_requests (requested_by);
-- One open question per person and requirement, so a double click never asks twice.
create unique index if not exists resource_requests_one_pending
  on resource_requests (profile_id, coalesce(requirement_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'pending';

-- One-tap links: one secret token per approver per request, so a lead can answer from email or a phone
-- without signing in, and we still know who answered. Tokens stop working once the request is decided.
create table if not exists resource_request_links (
  token        text primary key check (char_length(token) between 32 and 100),
  request_id   uuid not null references resource_requests(id) on delete cascade,
  approver_id  uuid not null references profiles(id) on delete cascade,
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now()
);
create index if not exists resource_request_links_request_idx on resource_request_links (request_id);

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('match', 'note', 'invite', 'reschedule', 'interest', 'system',
                  'available', 'reminder', 'result', 'rsvp', 'nudge', 'closed', 'approval'));

-- Deny by default; the API reads and writes with its own connection.
alter table resource_requests enable row level security;
alter table resource_request_links enable row level security;
