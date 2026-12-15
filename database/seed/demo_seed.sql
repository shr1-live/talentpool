-- Demo data for 55 TalentPool: one small team and one connected story. Safe to re-run: it clears demo rows first.
-- Same data as frontend/src/app/core/local/seed.ts. Walk-through: docs/DEMO-DATA.md.
-- Run after the migrations. Real sign-ups are kept (they have user_id set).
--
-- People: Sales Paul Bennett and Emma Clarke, admin Sarah Mitchell, candidates John Carter, James Wilson,
-- Sophie Taylor, Chloe Adams and Daniel Harris.

begin;

set local search_path = talentpool, public;

delete from resumes where profile_id in (select id from profiles where user_id is null);
delete from activity_log;
delete from availability_alerts;
delete from allocations where profile_id in (select id from profiles where user_id is null);
delete from notifications;
delete from interview_participants;
delete from interviews;
delete from shortlists;
delete from interests;
delete from match_scores;
delete from requirement_skills;
delete from requirements;
delete from clients;
delete from profile_skills where profile_id in (select id from profiles where user_id is null);
delete from profiles where user_id is null;

create or replace function demo_add_skills(p_email text, p_has text[], p_learning text[]) returns void language sql as $$
  insert into profile_skills (profile_id, skill_id, kind)
  select p.id, s.id, 'has' from profiles p join skills s on s.slug = any(p_has) where p.email = p_email on conflict do nothing;
  insert into profile_skills (profile_id, skill_id, kind)
  select p.id, s.id, 'learning' from profiles p join skills s on s.slug = any(p_learning) where p.email = p_email on conflict do nothing;
$$;
create or replace function demo_id(p_email text) returns uuid language sql stable as $$ select id from profiles where email = p_email $$;
create or replace function demo_slot(p_days int, p_utc_hours numeric) returns timestamptz language sql stable as $$
  select date_trunc('day', now() at time zone 'utc') at time zone 'utc' + make_interval(days => p_days) + (p_utc_hours * interval '1 hour')
$$;

insert into clients (name, location) values
  ('Retail client', 'London, UK'), ('Martech client', 'Stockholm, Sweden'), ('Logistics client', 'Dubai, UAE'), ('Healthtech client', 'Gurugram, India');

insert into profiles (email, full_name, role, title, years_experience, location, current_project, project_role, hours_booked, avatar_hue,
                      project_end_date, available_since, created_at) values
  ('paul.bennett@demo.55',   'Paul Bennett',   'sales',     'Sales Lead',           9,  'London',     null, null, 0, '#FFEDA9', null, null, now() - interval '200 days'),
  ('emma.clarke@demo.55',    'Emma Clarke',    'sales',     'Account Manager',      6,  'London',     null, null, 0, '#E6E9FB', null, null, now() - interval '199 days'),
  ('maya.fernandes@demo.55', 'Maya Fernandes', 'manager',   'Delivery Manager',    12, 'London',     null, null, 0, '#E6E9FB', null, null, now() - interval '198 days'),
  ('sarah.mitchell@demo.55', 'Sarah Mitchell', 'admin',     'Resource Manager',     11, 'London',     null, null, 0, '#F1EBFF', null, null, now() - interval '198 days'),
  ('john.carter@demo.55',    'John Carter',    'candidate', '.NET Lead',            8,  'London',     'Retail POS modernisation', 'Tech lead, API layer', 20, '#D4DBFF', current_date + 21, now() - interval '30 days', now() - interval '197 days'),
  ('james.wilson@demo.55',   'James Wilson',   'candidate', 'Full-Stack Developer', 4,  'Manchester', 'HR portal revamp', 'Developer', 16, '#E6E9FB', null, now() - interval '11 days', now() - interval '196 days'),
  ('sophie.taylor@demo.55',  'Sophie Taylor',  'candidate', 'Front-End Engineer',   6,  'Edinburgh',  'Martech dashboard', 'Front-end lead', 10, '#FFEDA9', null, now() - interval '6 days', now() - interval '195 days'),
  ('chloe.adams@demo.55',    'Chloe Adams',    'candidate', 'MERN Developer',       3,  'Manchester', null, null, 0, '#D4DBFF', null, now() - interval '41 days', now() - interval '194 days'),
  ('daniel.harris@demo.55',  'Daniel Harris',  'candidate', 'Data Engineer',        7,  'Leeds',      'Warehouse migration', 'Data engineer', 40, '#E6E9FB', current_date + 12, null, now() - interval '193 days');

select demo_add_skills('john.carter@demo.55',   array['angular','dotnet-core','sql-server','azure','csharp','web-api','ef-core'], array['react','kubernetes']);
select demo_add_skills('james.wilson@demo.55',  array['angular','dotnet-core','sql-server','typescript','csharp'], array['azure']);
select demo_add_skills('sophie.taylor@demo.55', array['react','typescript','nodejs','aws','nextjs','redux'], array['angular']);
select demo_add_skills('chloe.adams@demo.55',   array['mongodb','express','react','nodejs','javascript'], array['typescript','nestjs']);
select demo_add_skills('daniel.harris@demo.55', array['python','spark','sql','airflow','databricks','etl'], array['llm-agents']);

-- requirements: three closed, one on hold, three open
insert into requirements (id, title, short_title, client_id, description, min_experience, hours_needed, start_date, status, auto_notify,
                          closed_reason, closed_at, created_by, created_at)
select v.id::uuid, v.title, v.short, (select id from clients where name = v.client), v.jd, v.min_exp, v.hours, v.start, v.status, v.status = 'open',
       v.closed_reason, case when v.closed_days is null then null else now() - make_interval(days => v.closed_days) end,
       demo_id(v.by), now() - make_interval(days => v.created_days)
from (values
  ('11111111-0000-0000-0000-000000000101', 'Data Engineer (Spark)', 'Data engineer, Spark', 'Logistics client', 'Build Python and Spark ETL pipelines for shipment and warehouse events, model data in SQL and keep nightly batches reliable with monitoring and data-quality checks.', 4, 40, null::date, 'closed', 'filled', 135, 'paul.bennett@demo.55', 150),
  ('11111111-0000-0000-0000-000000000102', 'Node.js Developer', 'Node.js developer', 'Healthtech client', 'Build Node.js and Express REST APIs on MongoDB for a clinic-booking product, with authentication, validation, logging and automated tests. 4+ years expected.', 4, 40, null, 'closed', 'no_candidates', 55, 'emma.clarke@demo.55', 70),
  ('11111111-0000-0000-0000-000000000103', 'Angular Front-End Developer', 'Angular front end', 'Retail client', 'Build Angular screens with RxJS and NgRx for a store-operations tool. Responsive layout, performance and unit tests.', 3, 40, null, 'closed', 'cancelled', 20, 'paul.bennett@demo.55', 40),
  ('11111111-0000-0000-0000-000000000104', 'QA Automation Engineer', 'QA automation', 'Healthtech client', 'Own test automation for a patient-booking platform: Playwright end-to-end suites, API tests for the booking and payments services, and quality gates in Azure DevOps pipelines. You will work with three squads, keep flaky tests under control and report release readiness. Performance testing experience is a plus.', 4, 40, current_date + 30, 'on_hold', null, null, 'emma.clarke@demo.55', 20),
  ('11111111-0000-0000-0000-000000000001', 'Senior Full-Stack Engineer (.NET + Angular)', '.NET + Angular lead', 'Retail client', 'We need a senior full-stack engineer to lead a squad of four modernising a retail point-of-sale platform. You will design REST APIs on .NET 8 (C#, Entity Framework Core, SQL Server) and own the Angular back-office used by store managers. Services run on Azure App Service with Azure DevOps pipelines. You will break monolith features into well-tested services, review pull requests, write unit and integration tests with xUnit, and work with the product owner in two-week Agile sprints. Nice to have: Azure Service Bus, Docker and SQL performance tuning.', 5, 24, current_date + 28, 'open', null, null, 'paul.bennett@demo.55', 9),
  ('11111111-0000-0000-0000-000000000002', 'React Front-End Developer', 'React front end', 'Martech client', 'Build analytics dashboards for a marketing-technology product used by campaign managers. You will write React components in TypeScript, manage state with Redux, and call a Node.js backend-for-frontend over REST and GraphQL. We care about accessibility (WCAG 2.1 AA), responsive layouts, chart performance with large datasets, and unit tests with Jest. Experience with Next.js or Angular is a plus.', 3, 20, current_date + 35, 'open', null, null, 'emma.clarke@demo.55', 5),
  ('11111111-0000-0000-0000-000000000003', 'Data Engineer, agentic AI pipeline', 'Data engineer, AI', 'Logistics client', 'Design and run Python and Spark pipelines that feed LLM-based agents for a logistics operator: shipment events, ETAs and exception handling. You will build batch and streaming ETL in Databricks, model data in SQL, orchestrate with Airflow and publish clean feature tables for the AI team. Azure (Data Lake, Event Hubs) preferred. Experience with LangChain, vector databases or prompt evaluation is a bonus.', 5, 40, current_date + 42, 'open', null, null, 'paul.bennett@demo.55', 1)
) as v(id, title, short, client, jd, min_exp, hours, start, status, closed_reason, closed_days, by, created_days);

insert into requirement_skills (requirement_id, skill_id, kind)
select v.rid::uuid, s.id, v.kind from (values
  ('11111111-0000-0000-0000-000000000101', 'python', 'must'), ('11111111-0000-0000-0000-000000000101', 'spark', 'must'), ('11111111-0000-0000-0000-000000000101', 'sql', 'nice'),
  ('11111111-0000-0000-0000-000000000102', 'nodejs', 'must'), ('11111111-0000-0000-0000-000000000102', 'mongodb', 'must'), ('11111111-0000-0000-0000-000000000102', 'typescript', 'nice'),
  ('11111111-0000-0000-0000-000000000103', 'angular', 'must'), ('11111111-0000-0000-0000-000000000103', 'typescript', 'must'), ('11111111-0000-0000-0000-000000000103', 'rxjs', 'nice'),
  ('11111111-0000-0000-0000-000000000104', 'playwright', 'must'), ('11111111-0000-0000-0000-000000000104', 'api-testing', 'must'), ('11111111-0000-0000-0000-000000000104', 'azure-devops', 'nice'),
  ('11111111-0000-0000-0000-000000000001', 'angular', 'must'), ('11111111-0000-0000-0000-000000000001', 'dotnet-core', 'must'), ('11111111-0000-0000-0000-000000000001', 'sql-server', 'must'), ('11111111-0000-0000-0000-000000000001', 'azure', 'nice'),
  ('11111111-0000-0000-0000-000000000002', 'react', 'must'), ('11111111-0000-0000-0000-000000000002', 'typescript', 'must'), ('11111111-0000-0000-0000-000000000002', 'nodejs', 'nice'), ('11111111-0000-0000-0000-000000000002', 'angular', 'nice'),
  ('11111111-0000-0000-0000-000000000003', 'python', 'must'), ('11111111-0000-0000-0000-000000000003', 'spark', 'must'), ('11111111-0000-0000-0000-000000000003', 'sql', 'must'), ('11111111-0000-0000-0000-000000000003', 'llm-agents', 'nice'), ('11111111-0000-0000-0000-000000000003', 'azure', 'nice')
) as v(rid, slug, kind) join skills s on s.slug = v.slug;

-- interviews
insert into interviews (id, requirement_id, mode, title, starts_at, duration_minutes, status, meeting_url, round, created_by, created_at) values
  ('22222222-0000-0000-0000-000000000101', '11111111-0000-0000-0000-000000000101', 'individual', 'Data Engineer (Spark): technical round', demo_slot(-140, 5), 60, 'completed', 'https://teams.microsoft.com/l/meetup-join/demo', 1, demo_id('paul.bennett@demo.55'), now() - interval '144 days'),
  ('22222222-0000-0000-0000-000000000102', '11111111-0000-0000-0000-000000000102', 'individual', 'Node.js Developer: technical round', demo_slot(-60, 6), 60, 'completed', 'https://teams.microsoft.com/l/meetup-join/demo', 1, demo_id('emma.clarke@demo.55'), now() - interval '63 days'),
  ('22222222-0000-0000-0000-000000000103', '11111111-0000-0000-0000-000000000103', 'group', 'Angular Front-End Developer: technical round', demo_slot(-30, 5.5), 60, 'completed', 'https://teams.microsoft.com/l/meetup-join/demo', 1, demo_id('paul.bennett@demo.55'), now() - interval '33 days'),
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'group', 'Senior Full-Stack Engineer (.NET + Angular): technical round', demo_slot(-3, 5.5), 60, 'completed', 'https://teams.microsoft.com/l/meetup-join/demo', 1, demo_id('paul.bennett@demo.55'), now() - interval '6 days'),
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000001', 'individual', 'Senior Full-Stack Engineer (.NET + Angular): round 2', demo_slot(2, 6.5), 60, 'scheduled', 'https://teams.microsoft.com/l/meetup-join/demo', 2, demo_id('paul.bennett@demo.55'), now() - interval '2 days'),
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000002', 'group', 'React Front-End Developer: technical round', demo_slot(1, 9.5), 60, 'scheduled', 'https://teams.microsoft.com/l/meetup-join/demo', 1, demo_id('emma.clarke@demo.55'), now() - interval '2 days');

insert into interview_participants (interview_id, profile_id, attendance, outcome, outcome_reason, tech_rating, comm_rating, rsvp, rsvp_reason, rsvp_at, feedback_at, feedback_by)
select v.iid::uuid, demo_id(v.email), v.att, v.outcome, v.reason, v.tech, v.comm, v.rsvp, v.rsvp_reason, now() - v.rsvp_ago,
       case when v.outcome = 'pending' then null else demo_slot(v.day, 8) end,
       case when v.outcome = 'pending' then null else (select created_by from interviews where id = v.iid::uuid) end
from (values
  ('22222222-0000-0000-0000-000000000101', 'daniel.harris@demo.55', 'appeared', 'selected',  null,         5, 4, 'accepted', null, interval '142 days', -140),
  ('22222222-0000-0000-0000-000000000102', 'chloe.adams@demo.55',   'appeared', 'rejected',  'experience', 3, 3, 'accepted', null, interval '62 days', -60),
  ('22222222-0000-0000-0000-000000000103', 'james.wilson@demo.55',  'appeared', 'rejected',  'technical',  2, 4, 'accepted', null, interval '32 days', -30),
  ('22222222-0000-0000-0000-000000000103', 'chloe.adams@demo.55',   'no_show',  'rejected',  null,      null, null, 'accepted', null, interval '32 days', -30),
  ('22222222-0000-0000-0000-000000000001', 'john.carter@demo.55',   'appeared', 'selected',  null,         5, 4, 'accepted', null, interval '5 days', -3),
  ('22222222-0000-0000-0000-000000000001', 'james.wilson@demo.55',  'appeared', 'next_round', null,        4, 3, 'accepted', null, interval '5 days', -3),
  ('22222222-0000-0000-0000-000000000003', 'james.wilson@demo.55',  'pending',  'pending',   null,      null, null, 'accepted', null, interval '1 day', 0),
  ('22222222-0000-0000-0000-000000000002', 'sophie.taylor@demo.55', 'pending',  'pending',   null,      null, null, 'accepted', null, interval '46 hours', 0),
  ('22222222-0000-0000-0000-000000000002', 'chloe.adams@demo.55',   'pending',  'pending',   null,      null, null, 'reschedule_requested', 'time_clash', interval '20 hours', 0)
) as v(iid, email, att, outcome, reason, tech, comm, rsvp, rsvp_reason, rsvp_ago, day);

insert into shortlists (requirement_id, profile_id, added_by, stage, created_at, stage_changed_at)
select v.rid::uuid, demo_id(v.email), demo_id(v.by), v.stage, now() - make_interval(days => v.added), now() - make_interval(days => v.changed)
from (values
  ('11111111-0000-0000-0000-000000000101', 'daniel.harris@demo.55', 'paul.bennett@demo.55', 'joined', 145, 125),
  ('11111111-0000-0000-0000-000000000102', 'chloe.adams@demo.55',   'emma.clarke@demo.55',  'released', 64, 55),
  ('11111111-0000-0000-0000-000000000103', 'james.wilson@demo.55',  'paul.bennett@demo.55', 'released', 34, 20),
  ('11111111-0000-0000-0000-000000000103', 'chloe.adams@demo.55',   'paul.bennett@demo.55', 'released', 34, 20),
  ('11111111-0000-0000-0000-000000000001', 'john.carter@demo.55',   'paul.bennett@demo.55', 'selected', 6, 3),
  ('11111111-0000-0000-0000-000000000001', 'james.wilson@demo.55',  'paul.bennett@demo.55', 'interview', 6, 3),
  ('11111111-0000-0000-0000-000000000002', 'sophie.taylor@demo.55', 'emma.clarke@demo.55',  'interview', 3, 2),
  ('11111111-0000-0000-0000-000000000002', 'chloe.adams@demo.55',   'emma.clarke@demo.55',  'interview', 3, 2)
) as v(rid, email, by, stage, added, changed);

insert into interests (requirement_id, profile_id, created_at) values
  ('11111111-0000-0000-0000-000000000001', demo_id('john.carter@demo.55'), now() - interval '8 days'),
  ('11111111-0000-0000-0000-000000000002', demo_id('sophie.taylor@demo.55'), now() - interval '4 days');

insert into allocations (profile_id, requirement_id, project, hours_per_week, start_date, end_date, created_by, created_at)
values (demo_id('daniel.harris@demo.55'), '11111111-0000-0000-0000-000000000101', 'Warehouse migration', 40, current_date - 125, current_date + 12,
        demo_id('paul.bennett@demo.55'), now() - interval '128 days');

-- what each person has been told (older ones read)
insert into notifications (profile_id, type, title, body, requirement_id, interview_id, sender_id, read_at, created_at)
select demo_id(v.to_email), v.type, v.title, v.body, v.rid::uuid, v.iid::uuid, demo_id(v.from_email),
       case when v.is_read then now() - v.ago end, now() - v.ago
from (values
  ('john.carter@demo.55',   'match',    'Good match for you: Senior Full-Stack Engineer (.NET + Angular)', 'Retail client · 24 h/week from next month. Tap "I''m interested" if it suits you.', '11111111-0000-0000-0000-000000000001', null, 'paul.bennett@demo.55', interval '9 days', true),
  ('james.wilson@demo.55',  'match',    'Good match for you: Senior Full-Stack Engineer (.NET + Angular)', 'Retail client · 24 h/week from next month.', '11111111-0000-0000-0000-000000000001', null, 'paul.bennett@demo.55', interval '9 days', true),
  ('paul.bennett@demo.55',  'interest', 'John Carter is interested in Senior Full-Stack Engineer (.NET + Angular)', 'He has also tailored his resume for the role.', '11111111-0000-0000-0000-000000000001', null, 'john.carter@demo.55', interval '8 days', true),
  ('james.wilson@demo.55',  'invite',   'Interview: Senior Full-Stack Engineer (.NET + Angular)', 'Technical round, group session. Please accept or suggest another time.', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'paul.bennett@demo.55', interval '6 days', true),
  ('john.carter@demo.55',   'invite',   'Interview: Senior Full-Stack Engineer (.NET + Angular)', 'Technical round, group session. Please accept or suggest another time.', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'paul.bennett@demo.55', interval '6 days', true),
  ('john.carter@demo.55',   'result',   'Selected: Senior Full-Stack Engineer (.NET + Angular)', 'Well done. Sales will confirm your start date and hours.', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'paul.bennett@demo.55', interval '69 hours', false),
  ('james.wilson@demo.55',  'result',   'Next round: Senior Full-Stack Engineer (.NET + Angular)', 'You are through to round 2. An invite follows.', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'paul.bennett@demo.55', interval '69 hours', true),
  ('james.wilson@demo.55',  'invite',   'Round 2: Senior Full-Stack Engineer (.NET + Angular)', 'One-to-one with the client architect.', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000003', 'paul.bennett@demo.55', interval '2 days', false),
  ('paul.bennett@demo.55',  'rsvp',     'James Wilson accepted round 2', 'Senior Full-Stack Engineer (.NET + Angular)', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000003', 'james.wilson@demo.55', interval '1 day', false),
  ('sophie.taylor@demo.55', 'match',    'Good match for you: React Front-End Developer', 'Martech client · 20 h/week.', '11111111-0000-0000-0000-000000000002', null, 'emma.clarke@demo.55', interval '5 days', true),
  ('chloe.adams@demo.55',   'match',    'Good match for you: React Front-End Developer', 'Martech client · 20 h/week. TypeScript would raise your match.', '11111111-0000-0000-0000-000000000002', null, 'emma.clarke@demo.55', interval '5 days', true),
  ('emma.clarke@demo.55',   'interest', 'Sophie Taylor is interested in React Front-End Developer', '', '11111111-0000-0000-0000-000000000002', null, 'sophie.taylor@demo.55', interval '4 days', true),
  ('sophie.taylor@demo.55', 'system',   'Resume prepared for React Front-End Developer', 'Emma Clarke prepared a resume for this role from your profile. Open Resume to check it.', '11111111-0000-0000-0000-000000000002', null, 'emma.clarke@demo.55', interval '3 days', false),
  ('sophie.taylor@demo.55', 'invite',   'Interview: React Front-End Developer', 'Technical round, group session tomorrow.', '11111111-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'emma.clarke@demo.55', interval '2 days', false),
  ('chloe.adams@demo.55',   'invite',   'Interview: React Front-End Developer', 'Technical round, group session tomorrow.', '11111111-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'emma.clarke@demo.55', interval '2 days', true),
  ('emma.clarke@demo.55',   'rsvp',     'Chloe Adams asked for another time', 'React Front-End Developer · time clash', '11111111-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'chloe.adams@demo.55', interval '20 hours', false),
  ('daniel.harris@demo.55', 'match',    'Good match for you: Data Engineer, agentic AI pipeline', 'Logistics client · full time, starts after your current project ends.', '11111111-0000-0000-0000-000000000003', null, 'paul.bennett@demo.55', interval '1 day', false)
) as v(to_email, type, title, body, rid, iid, from_email, ago, is_read);

insert into activity_log (actor_id, requirement_id, message, created_at)
select demo_id(v.by), v.rid::uuid, v.msg, now() - make_interval(days => v.days)
from (values
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000101', 'Requirement posted: Data Engineer (Spark)', 150),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000101', 'Daniel Harris allocated to Warehouse migration, 40 h/week', 128),
  ('emma.clarke@demo.55',  '11111111-0000-0000-0000-000000000102', 'Requirement posted: Node.js Developer', 70),
  ('emma.clarke@demo.55',  '11111111-0000-0000-0000-000000000102', 'Closed: no suitable candidates', 55),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000103', 'Requirement posted: Angular Front-End Developer', 40),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000103', 'Closed: cancelled by the client', 20),
  ('emma.clarke@demo.55',  '11111111-0000-0000-0000-000000000104', 'Requirement posted: QA Automation Engineer', 20),
  ('emma.clarke@demo.55',  '11111111-0000-0000-0000-000000000104', 'Put on hold: client paused hiring', 12),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000001', 'Requirement posted: Senior Full-Stack Engineer (.NET + Angular)', 9),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000001', 'Top 2 profiles auto-notified', 9),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000001', 'Group interview sent to John Carter and James Wilson', 6),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000001', 'John Carter selected; James Wilson to round 2', 3),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000001', 'Round 2 sent to James Wilson', 2),
  ('emma.clarke@demo.55',  '11111111-0000-0000-0000-000000000002', 'Requirement posted: React Front-End Developer', 5),
  ('emma.clarke@demo.55',  '11111111-0000-0000-0000-000000000002', 'Tailored resume built for Sophie Taylor', 3),
  ('emma.clarke@demo.55',  '11111111-0000-0000-0000-000000000002', 'Group interview sent to Sophie Taylor and Chloe Adams', 2),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000003', 'Requirement posted: Data Engineer, agentic AI pipeline', 1),
  ('paul.bennett@demo.55', '11111111-0000-0000-0000-000000000003', 'Top profile auto-notified', 1)
) as v(by, rid, msg, days);

-- resume builder: master resumes, John's own tailored copy, and the copy Emma built for Sophie
insert into resumes (profile_id, requirement_id, data, created_at, updated_at, updated_by)
select demo_id(v.email), v.rid::uuid, v.data::jsonb, now() - v.created, now() - v.updated, demo_id(v.by)
from (values
  ('john.carter@demo.55',   null, $json${"headline": ".NET Lead", "summary": ".NET lead with 8 years building line-of-business systems on C#, ASP.NET Core and SQL Server, and Angular front ends. Currently leading the API layer of a retail POS modernisation on Azure. Comfortable owning design, code review and delivery for a team of four to six engineers.", "phone": "+44 7700 900412", "links": ["linkedin.com/in/john-carter-dev"], "skills": ["C#", "ASP.NET Core", "Web API", "Entity Framework Core", "SQL Server", "Angular", "TypeScript", "Azure", "Azure DevOps", "xUnit"], "experience": [{"company": "FiftyFive Technologies", "title": "Tech Lead, .NET", "location": "London", "start": "2022-04", "end": null, "bullets": ["Lead a squad of five rebuilding a retail POS platform as REST APIs on .NET 8 and EF Core, serving 1,200 stores.", "Split a 400k-line monolith into six services behind Azure API Management with zero-downtime cut-over.", "Brought average SQL Server query time on the pricing service from 900 ms to 120 ms with indexing and query rewrites.", "Set up Azure DevOps pipelines with xUnit and integration tests; release frequency went from monthly to weekly.", "Run code reviews and mentor two junior developers; both promoted within 18 months."]}, {"company": "Northwind Retail Systems", "title": "Senior Software Engineer", "location": "Reading", "start": "2018-06", "end": "2022-03", "bullets": ["Built the Angular back-office used by store managers for stock, rotas and returns.", "Designed the order-sync API between stores and head office in ASP.NET Core, handling 2M calls a day.", "Introduced unit testing standards and raised coverage on core modules from 20% to 75%."]}, {"company": "Brightline Software", "title": "Software Engineer", "location": "Reading", "start": "2016-07", "end": "2018-05", "bullets": ["Developed C# Windows services and SQL Server stored procedures for an insurance broker's policy system.", "Maintained a WebForms customer portal and migrated key pages to ASP.NET MVC."]}], "projects": [{"name": "Store pricing engine", "tech": [".NET 8", "Azure Service Bus", "Redis"], "bullets": ["Event-driven price updates pushed to tills in under 5 seconds."]}], "education": [{"school": "University of Reading", "degree": "BSc Computer Science", "year": "2016"}], "certifications": ["Microsoft Certified: Azure Developer Associate (AZ-204)"]}$json$, interval '60 days', interval '20 days', null),
  ('james.wilson@demo.55',  null, $json${"headline": "Full-Stack Developer", "summary": "Full-stack developer with 4 years of Angular and ASP.NET Core experience on internal business applications. Enjoys turning messy manual processes into clean, well-tested web workflows.", "phone": "+44 7700 900518", "links": ["github.com/jwilson-dev"], "skills": ["Angular", "TypeScript", "ASP.NET Core", "C#", "SQL Server", "RxJS", "Git"], "experience": [{"company": "FiftyFive Technologies", "title": "Software Developer", "location": "Manchester", "start": "2022-09", "end": null, "bullets": ["Building the new HR portal in Angular 17 and ASP.NET Core: leave, onboarding and expense flows for 3,000 staff.", "Replaced paper onboarding with a guided form that cut new-joiner setup from three days to one.", "Wrote reusable Angular form components and REST endpoints with validation shared across five modules."]}, {"company": "Pennine Logistics", "title": "Junior Developer", "location": "Leeds", "start": "2021-01", "end": "2022-08", "bullets": ["Maintained a .NET Framework warehouse app and added barcode-scanning screens.", "Wrote SQL Server reports for the operations team."]}], "projects": [], "education": [{"school": "University of Manchester", "degree": "BSc Software Engineering", "year": "2020"}], "certifications": []}$json$, interval '59 days', interval '19 days', null),
  ('sophie.taylor@demo.55', null, $json${"headline": "Front-End Engineer", "summary": "Front-end engineer with 6 years in React and TypeScript, most recently leading the UI of a marketing analytics product. Cares about fast charts, clean state management and good tests.", "phone": "+44 7700 900671", "links": ["github.com/sophietaylor"], "skills": ["React", "TypeScript", "Redux", "Next.js", "Node.js", "AWS", "Jest"], "experience": [{"company": "FiftyFive Technologies", "title": "Front-End Lead", "location": "Edinburgh", "start": "2021-02", "end": null, "bullets": ["Lead front end for a martech dashboard in React, TypeScript and Redux Toolkit used by 2,000 campaign managers.", "Rebuilt charting with virtualised series; dashboards with 50k points now render in under 300 ms.", "Own the Node.js backend-for-frontend that aggregates REST and GraphQL sources.", "Set up Jest and React Testing Library; 80% coverage on shared components."]}, {"company": "Thistle Media", "title": "JavaScript Developer", "location": "Edinburgh", "start": "2018-08", "end": "2021-01", "bullets": ["Built Next.js marketing sites and a React content editor.", "Moved hosting to AWS (S3, CloudFront, Lambda), halving hosting cost."]}], "projects": [], "education": [{"school": "University of Edinburgh", "degree": "MA Informatics", "year": "2018"}], "certifications": ["AWS Certified Cloud Practitioner"]}$json$, interval '58 days', interval '18 days', null),
  ('chloe.adams@demo.55',   null, $json${"headline": "MERN Developer", "summary": "MERN developer with 3 years building REST APIs in Node.js and Express with MongoDB, and React front ends. Currently learning TypeScript and NestJS.", "phone": "+44 7700 900184", "links": ["github.com/chloeadams"], "skills": ["React", "Node.js", "Express", "MongoDB", "JavaScript"], "experience": [{"company": "FiftyFive Technologies", "title": "Software Developer", "location": "Manchester", "start": "2023-01", "end": null, "bullets": ["Built booking and payments APIs in Node.js and Express with MongoDB for a healthtech client.", "Created React screens for appointment scheduling used across 40 clinics.", "Added request validation and logging that cut production errors by a third."]}, {"company": "Code Nation bootcamp", "title": "Trainee Developer", "location": "Manchester", "start": "2022-06", "end": "2022-12", "bullets": ["Built a full-stack MERN project as part of a 16-week programme."]}], "projects": [{"name": "Gym class tracker", "tech": ["React", "Express", "MongoDB"], "bullets": ["Side project with 300 weekly users; deployed on Render."]}], "education": [{"school": "University of Salford", "degree": "BSc Mathematics", "year": "2021"}], "certifications": []}$json$, interval '57 days', interval '17 days', null),
  ('daniel.harris@demo.55', null, $json${"headline": "Data Engineer", "summary": "Data engineer with 7 years building batch and streaming pipelines in Python, Spark and SQL. Currently migrating a warehouse to Databricks and starting to feed data to LLM-based tools.", "phone": "+44 7700 900359", "links": ["linkedin.com/in/daniel-harris-data"], "skills": ["Python", "Apache Spark", "SQL", "Airflow", "Databricks", "ETL"], "experience": [{"company": "FiftyFive Technologies", "title": "Senior Data Engineer", "location": "Leeds", "start": "2020-10", "end": null, "bullets": ["Leading a warehouse migration from on-prem SQL Server to Databricks Delta Lake: 180 tables, 4 TB.", "Built Spark streaming jobs that process 30M shipment events a day with under 2 minutes of lag.", "Orchestrate 60+ Airflow DAGs with alerting and data-quality checks.", "Prototyped a feature store feeding an LLM agent that answers shipment-status questions."]}, {"company": "Ridings Bank", "title": "Data Engineer", "location": "Leeds", "start": "2017-09", "end": "2020-09", "bullets": ["Wrote Python ETL jobs and SQL models for regulatory reporting.", "Cut the nightly batch from 7 hours to 2 by moving joins into Spark."]}], "projects": [], "education": [{"school": "University of Leeds", "degree": "MSc Data Science", "year": "2017"}], "certifications": ["Databricks Certified Data Engineer Associate"]}$json$, interval '56 days', interval '16 days', null),
  ('john.carter@demo.55',   '11111111-0000-0000-0000-000000000001', $json${"headline": ".NET Lead", "summary": ".NET lead with 8 years building line-of-business systems on C#, ASP.NET Core and SQL Server, and Angular front ends. Currently leading the API layer of a retail POS modernisation on Azure. Comfortable owning design, code review and delivery for a team of four to six engineers.", "phone": "+44 7700 900412", "links": ["linkedin.com/in/john-carter-dev"], "skills": ["C#", "ASP.NET Core", "Web API", "Entity Framework Core", "SQL Server", "Angular", "TypeScript", "Azure", "Azure DevOps", "xUnit"], "experience": [{"company": "FiftyFive Technologies", "title": "Tech Lead, .NET", "location": "London", "start": "2022-04", "end": null, "bullets": ["Lead a squad of five rebuilding a retail POS platform as REST APIs on .NET 8 and EF Core, serving 1,200 stores.", "Split a 400k-line monolith into six services behind Azure API Management with zero-downtime cut-over.", "Brought average SQL Server query time on the pricing service from 900 ms to 120 ms with indexing and query rewrites.", "Set up Azure DevOps pipelines with xUnit and integration tests; release frequency went from monthly to weekly.", "Run code reviews and mentor two junior developers; both promoted within 18 months."]}, {"company": "Northwind Retail Systems", "title": "Senior Software Engineer", "location": "Reading", "start": "2018-06", "end": "2022-03", "bullets": ["Built the Angular back-office used by store managers for stock, rotas and returns.", "Designed the order-sync API between stores and head office in ASP.NET Core, handling 2M calls a day.", "Introduced unit testing standards and raised coverage on core modules from 20% to 75%."]}, {"company": "Brightline Software", "title": "Software Engineer", "location": "Reading", "start": "2016-07", "end": "2018-05", "bullets": ["Developed C# Windows services and SQL Server stored procedures for an insurance broker's policy system.", "Maintained a WebForms customer portal and migrated key pages to ASP.NET MVC."]}], "projects": [{"name": "Store pricing engine", "tech": [".NET 8", "Azure Service Bus", "Redis"], "bullets": ["Event-driven price updates pushed to tills in under 5 seconds."]}], "education": [{"school": "University of Reading", "degree": "BSc Computer Science", "year": "2016"}], "certifications": ["Microsoft Certified: Azure Developer Associate (AZ-204)"]}$json$, interval '8 days', interval '7 days', null),
  ('sophie.taylor@demo.55', '11111111-0000-0000-0000-000000000002', $json${"headline": "Front-End Engineer", "summary": "Front-end engineer with 6 years in React and TypeScript, most recently leading the UI of a marketing analytics product. Cares about fast charts, clean state management and good tests.", "phone": "+44 7700 900671", "links": ["github.com/sophietaylor"], "skills": ["React", "TypeScript", "Redux", "Next.js", "Node.js", "AWS", "Jest"], "experience": [{"company": "FiftyFive Technologies", "title": "Front-End Lead", "location": "Edinburgh", "start": "2021-02", "end": null, "bullets": ["Lead front end for a martech dashboard in React, TypeScript and Redux Toolkit used by 2,000 campaign managers.", "Rebuilt charting with virtualised series; dashboards with 50k points now render in under 300 ms.", "Own the Node.js backend-for-frontend that aggregates REST and GraphQL sources.", "Set up Jest and React Testing Library; 80% coverage on shared components."]}, {"company": "Thistle Media", "title": "JavaScript Developer", "location": "Edinburgh", "start": "2018-08", "end": "2021-01", "bullets": ["Built Next.js marketing sites and a React content editor.", "Moved hosting to AWS (S3, CloudFront, Lambda), halving hosting cost."]}], "projects": [], "education": [{"school": "University of Edinburgh", "degree": "MA Informatics", "year": "2018"}], "certifications": ["AWS Certified Cloud Practitioner"]}$json$, interval '3 days', interval '3 days', 'emma.clarke@demo.55')
) as v(email, rid, data, created, updated, by);

drop function demo_add_skills(text, text[], text[]);
drop function demo_id(text);
drop function demo_slot(int, numeric);

commit;

-- Match scores are computed by the API: call POST /api/admin/recompute (sales/admin) after seeding,
-- or simply open any requirement in the app; the API computes on first read.
