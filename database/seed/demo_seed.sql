-- Demo data for 55 TalentPool. Safe to re-run: it clears demo rows first.
-- Run after the migrations. Real sign-ups are kept (they have user_id set).

begin;

set local search_path = talentpool, public;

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

-- helper: attach skills to a profile by slug
create or replace function demo_add_skills(p_email text, p_has text[], p_learning text[]) returns void language sql as $$
  insert into profile_skills (profile_id, skill_id, kind)
  select p.id, s.id, 'has' from profiles p join skills s on s.slug = any(p_has) where p.email = p_email
  on conflict do nothing;
  insert into profile_skills (profile_id, skill_id, kind)
  select p.id, s.id, 'learning' from profiles p join skills s on s.slug = any(p_learning) where p.email = p_email
  on conflict do nothing;
$$;

insert into clients (name, location) values
  ('Retail client', 'London, UK'), ('Fintech client', 'London, UK'), ('Martech client', 'Stockholm, Sweden'),
  ('Logistics client', 'Dubai, UAE'), ('Insurance client', 'Stockholm, Sweden'), ('Healthtech client', 'Gurugram, India');

insert into profiles (email, full_name, role, title, years_experience, location, current_project, project_role, hours_booked, avatar_hue) values
  ('sagar.j@demo.55',     'Sagar J.',      'sales',     'Sales Lead',            9,  'Gurugram', null, null, 0, '#FFEDA9'),
  ('neha.r@demo.55',      'Neha R.',       'sales',     'Account Manager',       6,  'Stockholm', null, null, 0, '#E3FFF0'),
  ('ritu.m@demo.55',      'Ritu Malhotra', 'admin',     'Resource Manager',      11, 'Gurugram', null, null, 0, '#F1EBFF'),
  ('vivaan.sharma@demo.55','Vivaan Sharma',  'candidate', '.NET Lead',             8,  'Gurugram', 'Retail POS modernisation', 'Tech lead, API layer', 20, '#D4DBFF'),
  ('karan.singh@demo.55', 'Karan Singh',   'candidate', 'Full-Stack Developer',  4,  'Gurugram', 'HR portal revamp', 'Developer', 16, '#E3FFF0'),
  ('sneha.kapoor@demo.55','Sneha Kapoor',  'candidate', 'Angular Developer',     5,  'Pune', null, null, 0, '#FFEDA9'),
  ('rahul.verma@demo.55', 'Rahul Verma',   'candidate', 'Senior .NET Engineer',  10, 'Gurugram', 'Fintech API platform', 'Senior engineer', 32, '#D4DBFF'),
  ('priya.nair@demo.55',  'Priya Nair',    'candidate', 'Front-End Engineer',    6,  'Bengaluru', 'Martech dashboard', 'Front-end lead', 10, '#E3FFF0'),
  ('arjun.mehta@demo.55', 'Arjun Mehta',   'candidate', 'Data Engineer',         7,  'Gurugram', 'Warehouse migration', 'Data engineer', 20, '#FFEDA9'),
  ('meera.iyer@demo.55',  'Meera Iyer',    'candidate', 'Backend Engineer (Java)', 9, 'Chennai', 'Payments core', 'Backend engineer', 36, '#D4DBFF'),
  ('vikram.rao@demo.55',  'Vikram Rao',    'candidate', 'Cloud & DevOps Engineer', 6, 'Gurugram', 'Infra uplift', 'DevOps engineer', 24, '#E3FFF0'),
  ('aisha.khan@demo.55',  'Aisha Khan',    'candidate', 'MERN Developer',        3,  'Noida', null, null, 0, '#FFEDA9'),
  ('dev.patel@demo.55',   'Dev Patel',     'candidate', 'ML Engineer',           5,  'Gurugram', 'Claims triage model', 'ML engineer', 30, '#D4DBFF'),
  ('lakshmi.r@demo.55',   'Lakshmi R.',    'candidate', 'QA Automation Lead',    8,  'Hyderabad', 'Retail POS modernisation', 'QA lead', 20, '#E3FFF0'),
  ('rohan.das@demo.55',   'Rohan Das',     'candidate', 'Java Full-Stack',       5,  'Kolkata', null, null, 8, '#FFEDA9'),
  ('fatima.ali@demo.55',  'Fatima Ali',    'candidate', 'Data Analyst',          4,  'Dubai', 'Ops reporting', 'Analyst', 24, '#D4DBFF'),
  ('nikhil.jain@demo.55', 'Nikhil Jain',   'candidate', 'Mobile Developer',      6,  'Gurugram', 'Field app', 'Flutter lead', 12, '#E3FFF0');

select demo_add_skills('vivaan.sharma@demo.55', array['angular','dotnet-core','sql-server','azure','csharp','web-api','ef-core'], array['react','kubernetes']);
select demo_add_skills('karan.singh@demo.55',  array['angular','dotnet-core','sql-server','typescript'], array['azure']);
select demo_add_skills('sneha.kapoor@demo.55', array['angular','typescript','rxjs','ngrx','sql-server','html-css'], array['dotnet-core']);
select demo_add_skills('rahul.verma@demo.55',  array['dotnet-core','csharp','sql-server','azure','azure-devops','microservices'], array['angular']);
select demo_add_skills('priya.nair@demo.55',   array['react','typescript','nodejs','aws','nextjs','redux'], array['angular']);
select demo_add_skills('arjun.mehta@demo.55',  array['python','spark','sql','airflow','databricks','etl'], array['llm-agents']);
select demo_add_skills('meera.iyer@demo.55',   array['java','spring-boot','kafka','sql','microservices','postgresql'], array['go']);
select demo_add_skills('vikram.rao@demo.55',   array['azure','kubernetes','terraform','docker','dotnet-core','github-actions'], array['python']);
select demo_add_skills('aisha.khan@demo.55',   array['mongodb','express','react','nodejs','javascript'], array['typescript','nestjs']);
select demo_add_skills('dev.patel@demo.55',    array['python','machine-learning','deep-learning','llm','fastapi'], array['llm-agents','databricks']);
select demo_add_skills('lakshmi.r@demo.55',    array['playwright','selenium','api-testing','xunit','azure-devops'], array['performance-testing']);
select demo_add_skills('rohan.das@demo.55',    array['java','spring-boot','hibernate','angular','mysql'], array['kubernetes']);
select demo_add_skills('fatima.ali@demo.55',   array['sql','power-bi','python','snowflake'], array['dbt']);
select demo_add_skills('nikhil.jain@demo.55',  array['flutter','android','react-native','nodejs'], array['ios']);

-- open requirements (the ones on the feed)
with c as (select id, name from clients), s as (select id from profiles where email = 'sagar.j@demo.55')
insert into requirements (id, title, short_title, client_id, description, min_experience, hours_needed, start_date, created_by, created_at) values
  ('11111111-0000-0000-0000-000000000001', 'Senior Full-Stack Engineer (.NET + Angular)', '.NET + Angular lead',
   (select id from c where name = 'Retail client'), 'Lead a squad modernising POS APIs on .NET 8 and an Angular back-office. Azure hosting.', 5, 24, current_date + 28, (select id from s), now() - interval '2 hours'),
  ('11111111-0000-0000-0000-000000000002', 'React Front-End Developer', 'React front end',
   (select id from c where name = 'Martech client'), 'Build dashboards in React and TypeScript with a Node.js BFF.', 3, 20, current_date + 35, (select id from profiles where email = 'neha.r@demo.55'), now() - interval '6 days'),
  ('11111111-0000-0000-0000-000000000003', 'Data Engineer, agentic AI pipeline', 'Data engineer, AI',
   (select id from c where name = 'Logistics client'), 'Python and Spark pipelines feeding LLM agents. Azure preferred.', 5, 40, current_date + 42, (select id from s), now() - interval '5 days');

insert into requirement_skills (requirement_id, skill_id, kind)
select '11111111-0000-0000-0000-000000000001'::uuid, id, case when slug in ('angular','dotnet-core','sql-server') then 'must' else 'nice' end from skills where slug in ('angular','dotnet-core','sql-server','azure')
union all
select '11111111-0000-0000-0000-000000000002', id, case when slug in ('react','typescript') then 'must' else 'nice' end from skills where slug in ('react','typescript','nodejs','angular')
union all
select '11111111-0000-0000-0000-000000000003', id, case when slug in ('python','spark','sql') then 'must' else 'nice' end from skills where slug in ('python','spark','sql','llm-agents','azure');

-- historic (closed) requirements and interviews, so the dashboard has 12 months of trend data
do $$
declare
  v_clients uuid[] := array(select id from clients order by name);
  v_cands   uuid[] := array(select id from profiles where role = 'candidate' and user_id is null order by email);
  v_stacks  text[][] := array[['angular','dotnet-core'],['react','typescript'],['python','spark'],['java','spring-boot'],['azure','kubernetes'],['dotnet-core','azure'],['angular','typescript'],['nodejs','mongodb']];
  v_req uuid; v_iv uuid; v_when timestamptz; v_stack int; v_n int; v_p uuid; v_added uuid; r double precision;
begin
  perform setseed(0.55);
  for m in 0..11 loop
    for k in 1..(2 + floor(random() * 3))::int loop
      v_stack := 1 + floor(random() * 8)::int;
      v_when := date_trunc('month', now()) - make_interval(months => m) + make_interval(days => floor(random() * 26)::int, hours => 9 + floor(random() * 8)::int);
      insert into requirements (title, short_title, client_id, description, min_experience, hours_needed, status, created_at)
      values (initcap(replace(v_stacks[v_stack][1], '-', ' ')) || ' engineer', v_stacks[v_stack][1], v_clients[1 + floor(random() * array_length(v_clients, 1))::int],
              'Historic demo requirement', 3 + floor(random() * 4), 40, 'closed', v_when - interval '10 days')
      returning id into v_req;
      insert into requirement_skills (requirement_id, skill_id, kind)
      select v_req, id, 'must' from skills where slug = any(v_stacks[v_stack:v_stack][1:2]) on conflict do nothing;

      insert into interviews (requirement_id, mode, title, starts_at, status)
      values (v_req, case when random() < 0.6 then 'group' else 'individual' end, 'Technical round', v_when, 'completed')
      returning id into v_iv;

      v_n := 2 + floor(random() * 3)::int;
      for j in 1..v_n loop
        v_p := v_cands[1 + floor(random() * array_length(v_cands, 1))::int];
        r := random();
        -- 80% appeared (30% selected, 50% rejected with a reason), 20% no-show (no ratings, no reason)
        v_added := null;
        insert into interview_participants (interview_id, profile_id, attendance, outcome, rsvp, rsvp_at,
                                            tech_rating, comm_rating, outcome_reason, feedback_at)
        values (v_iv, v_p,
                case when r < 0.8 then 'appeared' else 'no_show' end,
                case when r < 0.3 then 'selected' when r < 0.8 then 'rejected' else 'rejected' end,
                'accepted', v_when - interval '2 days',
                case when r < 0.3 then 4 + floor(random() * 2)::int when r < 0.8 then 2 + floor(random() * 2)::int end,
                case when r < 0.3 then 4 + floor(random() * 2)::int when r < 0.8 then 2 + floor(random() * 3)::int end,
                case when r >= 0.3 and r < 0.8 then (array['technical','technical','communication','experience','availability'])[1 + floor(random() * 5)::int] end,
                v_when + interval '1 day')
        on conflict do nothing
        returning profile_id into v_added;
        continue when v_added is null;   -- same person picked twice for this interview
        insert into shortlists (requirement_id, profile_id, stage, created_at, stage_changed_at)
        values (v_req, v_p, case when r < 0.3 then 'joined' else 'released' end, v_when - interval '7 days', v_when + interval '3 days')
        on conflict do nothing;
        if r < 0.3 then
          insert into allocations (profile_id, requirement_id, project, hours_per_week, start_date, end_date)
          values (v_p, v_req, initcap(replace(v_stacks[v_stack][1], '-', ' ')) || ' engineer', 40,
                  (v_when + interval '14 days')::date, (v_when + interval '14 days' + interval '6 months')::date);
        end if;
      end loop;
      update requirements
         set closed_reason = case when exists (select 1 from interview_participants where interview_id = v_iv and outcome = 'selected')
                                  then 'filled' else (array['no_candidates','cancelled'])[1 + floor(random() * 2)::int] end,
             closed_at = v_when + interval '5 days'
       where id = v_req;
    end loop;
  end loop;
end $$;

-- current pipeline on the .NET + Angular requirement
insert into shortlists (requirement_id, profile_id, added_by, stage)
select '11111111-0000-0000-0000-000000000001', id, (select id from profiles where email = 'sagar.j@demo.55'), 'interview'
from profiles where email in ('vivaan.sharma@demo.55', 'karan.singh@demo.55');

insert into interviews (id, requirement_id, mode, title, starts_at, created_by)
values ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'group',
        'Senior Full-Stack Engineer (.NET + Angular): technical round', date_trunc('day', now()) + interval '3 days 5 hours 30 minutes',
        (select id from profiles where email = 'sagar.j@demo.55'));
insert into interview_participants (interview_id, profile_id, rsvp, rsvp_at)
select '22222222-0000-0000-0000-000000000001', id,
       case when email = 'vivaan.sharma@demo.55' then 'accepted' else 'pending' end,
       case when email = 'vivaan.sharma@demo.55' then now() - interval '40 minutes' end
from profiles where email in ('vivaan.sharma@demo.55', 'karan.singh@demo.55');

-- React role: a one-to-one round held 2 days ago, still waiting for feedback
insert into shortlists (requirement_id, profile_id, added_by, stage, created_at, stage_changed_at)
select '11111111-0000-0000-0000-000000000002', id, (select id from profiles where email = 'neha.r@demo.55'), 'interview', now() - interval '4 days', now() - interval '3 days'
from profiles where email in ('priya.nair@demo.55', 'aisha.khan@demo.55');
insert into interviews (id, requirement_id, mode, title, starts_at, duration_minutes, status, created_by, created_at, reminded_24h_at, reminded_1h_at)
values ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000002', 'group', 'React Front-End Developer: technical round',
        date_trunc('day', now()) - interval '2 days' + interval '5 hours', 60, 'scheduled',
        (select id from profiles where email = 'neha.r@demo.55'), now() - interval '3 days', now() - interval '3 days', now() - interval '2 days 1 hour');
insert into interview_participants (interview_id, profile_id, rsvp, rsvp_at)
select '22222222-0000-0000-0000-000000000002', id, 'accepted', now() - interval '3 days'
from profiles where email in ('priya.nair@demo.55', 'aisha.khan@demo.55');

-- availability: project end dates and how long people have had free hours
update profiles set project_end_date = (now() + interval '12 days')::date where email = 'rahul.verma@demo.55';
update profiles set project_end_date = (now() + interval '45 days')::date where email = 'meera.iyer@demo.55';
update profiles set project_end_date = (now() + interval '9 days')::date  where email = 'dev.patel@demo.55';
update profiles set project_end_date = (now() + interval '75 days')::date where email = 'vivaan.sharma@demo.55';
update profiles p set available_since = now() - make_interval(days => d.days)
from (values ('sneha.kapoor@demo.55', 23), ('aisha.khan@demo.55', 41), ('rohan.das@demo.55', 17), ('priya.nair@demo.55', 6),
             ('karan.singh@demo.55', 11), ('vivaan.sharma@demo.55', 4), ('nikhil.jain@demo.55', 9), ('lakshmi.r@demo.55', 14),
             ('arjun.mehta@demo.55', 8), ('vikram.rao@demo.55', 3), ('fatima.ali@demo.55', 12), ('dev.patel@demo.55', 2)) as d(email, days)
where p.email = d.email;

insert into activity_log (actor_id, requirement_id, message)
select id, '11111111-0000-0000-0000-000000000001', 'Top 3 profiles auto-notified for Senior Full-Stack Engineer (.NET + Angular)' from profiles where email = 'sagar.j@demo.55';

drop function demo_add_skills(text, text[], text[]);

commit;

-- Match scores are computed by the API: call POST /api/admin/recompute (sales/admin) after seeding,
-- or simply open any requirement in the app; the API computes on first read.
