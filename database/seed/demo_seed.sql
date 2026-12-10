-- Demo data for 55 TalentPool. Safe to re-run: it clears demo rows first.
-- Run after the migrations. Real sign-ups are kept (they have user_id set).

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
  ('paul.bennett@demo.55',     'Paul Bennett',      'sales',     'Sales Lead',            9,  'London', null, null, 0, '#FFEDA9'),
  ('emma.clarke@demo.55',      'Emma Clarke',       'sales',     'Account Manager',       6,  'Stockholm', null, null, 0, '#E3FFF0'),
  ('sarah.mitchell@demo.55',      'Sarah Mitchell', 'admin',     'Resource Manager',      11, 'London', null, null, 0, '#F1EBFF'),
  ('john.carter@demo.55','John Carter',  'candidate', '.NET Lead',             8,  'London', 'Retail POS modernisation', 'Tech lead, API layer', 20, '#D4DBFF'),
  ('james.wilson@demo.55', 'James Wilson',   'candidate', 'Full-Stack Developer',  4,  'Manchester', 'HR portal revamp', 'Developer', 16, '#E3FFF0'),
  ('olivia.brown@demo.55','Olivia Brown',  'candidate', 'Angular Developer',     5,  'Bristol', null, null, 0, '#FFEDA9'),
  ('michael.turner@demo.55', 'Michael Turner',   'candidate', 'Senior .NET Engineer',  10, 'London', 'Fintech API platform', 'Senior engineer', 32, '#D4DBFF'),
  ('sophie.taylor@demo.55',  'Sophie Taylor',    'candidate', 'Front-End Engineer',    6,  'Edinburgh', 'Martech dashboard', 'Front-end lead', 10, '#E3FFF0'),
  ('daniel.harris@demo.55', 'Daniel Harris',   'candidate', 'Data Engineer',         7,  'Leeds', 'Warehouse migration', 'Data engineer', 20, '#FFEDA9'),
  ('laura.evans@demo.55',  'Laura Evans',    'candidate', 'Backend Engineer (Java)', 9, 'Birmingham', 'Payments core', 'Backend engineer', 36, '#D4DBFF'),
  ('thomas.wright@demo.55',  'Thomas Wright',    'candidate', 'Cloud & DevOps Engineer', 6, 'London', 'Infra uplift', 'DevOps engineer', 24, '#E3FFF0'),
  ('chloe.adams@demo.55',  'Chloe Adams',    'candidate', 'MERN Developer',        3,  'Manchester', null, null, 0, '#FFEDA9'),
  ('ryan.cooper@demo.55',   'Ryan Cooper',     'candidate', 'ML Engineer',           5,  'Cambridge', 'Claims triage model', 'ML engineer', 30, '#D4DBFF'),
  ('grace.hughes@demo.55',   'Grace Hughes',    'candidate', 'QA Automation Lead',    8,  'Glasgow', 'Retail POS modernisation', 'QA lead', 20, '#E3FFF0'),
  ('oliver.scott@demo.55',   'Oliver Scott',     'candidate', 'Java Full-Stack',       5,  'Leeds', null, null, 8, '#FFEDA9'),
  ('hannah.lewis@demo.55',  'Hannah Lewis',    'candidate', 'Data Analyst',          4,  'Dubai', 'Ops reporting', 'Analyst', 24, '#D4DBFF'),
  ('ethan.morris@demo.55', 'Ethan Morris',   'candidate', 'Mobile Developer',      6,  'Bristol', 'Field app', 'Flutter lead', 12, '#E3FFF0');

select demo_add_skills('john.carter@demo.55', array['angular','dotnet-core','sql-server','azure','csharp','web-api','ef-core'], array['react','kubernetes']);
select demo_add_skills('james.wilson@demo.55',  array['angular','dotnet-core','sql-server','typescript'], array['azure']);
select demo_add_skills('olivia.brown@demo.55', array['angular','typescript','rxjs','ngrx','sql-server','html-css'], array['dotnet-core']);
select demo_add_skills('michael.turner@demo.55',  array['dotnet-core','csharp','sql-server','azure','azure-devops','microservices'], array['angular']);
select demo_add_skills('sophie.taylor@demo.55',   array['react','typescript','nodejs','aws','nextjs','redux'], array['angular']);
select demo_add_skills('daniel.harris@demo.55',  array['python','spark','sql','airflow','databricks','etl'], array['llm-agents']);
select demo_add_skills('laura.evans@demo.55',   array['java','spring-boot','kafka','sql','microservices','postgresql'], array['go']);
select demo_add_skills('thomas.wright@demo.55',   array['azure','kubernetes','terraform','docker','dotnet-core','github-actions'], array['python']);
select demo_add_skills('chloe.adams@demo.55',   array['mongodb','express','react','nodejs','javascript'], array['typescript','nestjs']);
select demo_add_skills('ryan.cooper@demo.55',    array['python','machine-learning','deep-learning','llm','fastapi'], array['llm-agents','databricks']);
select demo_add_skills('grace.hughes@demo.55',    array['playwright','selenium','api-testing','xunit','azure-devops'], array['performance-testing']);
select demo_add_skills('oliver.scott@demo.55',    array['java','spring-boot','hibernate','angular','mysql'], array['kubernetes']);
select demo_add_skills('hannah.lewis@demo.55',   array['sql','power-bi','python','snowflake'], array['dbt']);
select demo_add_skills('ethan.morris@demo.55',  array['flutter','android','react-native','nodejs'], array['ios']);

-- open requirements (the ones on the feed)
with c as (select id, name from clients), s as (select id from profiles where email = 'paul.bennett@demo.55')
insert into requirements (id, title, short_title, client_id, description, min_experience, hours_needed, start_date, created_by, created_at) values
  ('11111111-0000-0000-0000-000000000001', 'Senior Full-Stack Engineer (.NET + Angular)', '.NET + Angular lead',
   (select id from c where name = 'Retail client'), 'We need a senior full-stack engineer to lead a squad of four modernising a retail point-of-sale platform. You will design REST APIs on .NET 8 (C#, Entity Framework Core, SQL Server) and own the Angular back-office used by store managers. Services run on Azure App Service with Azure DevOps pipelines. You will break monolith features into well-tested services, review pull requests, write unit and integration tests with xUnit, and work with the product owner in two-week Agile sprints. Nice to have: Azure Service Bus, Docker and SQL performance tuning.', 5, 24, current_date + 28, (select id from s), now() - interval '2 hours'),
  ('11111111-0000-0000-0000-000000000002', 'React Front-End Developer', 'React front end',
   (select id from c where name = 'Martech client'), 'Build analytics dashboards for a marketing-technology product used by campaign managers. You will write React components in TypeScript, manage state with Redux, and call a Node.js backend-for-frontend over REST and GraphQL. We care about accessibility (WCAG 2.1 AA), responsive layouts, chart performance with large datasets, and unit tests with Jest. Experience with Next.js or Angular is a plus.', 3, 20, current_date + 35, (select id from profiles where email = 'emma.clarke@demo.55'), now() - interval '6 days'),
  ('11111111-0000-0000-0000-000000000003', 'Data Engineer, agentic AI pipeline', 'Data engineer, AI',
   (select id from c where name = 'Logistics client'), 'Design and run Python and Spark pipelines that feed LLM-based agents for a logistics operator: shipment events, ETAs and exception handling. You will build batch and streaming ETL in Databricks, model data in SQL, orchestrate with Airflow and publish clean feature tables for the AI team. Azure (Data Lake, Event Hubs) preferred. Experience with LangChain, vector databases or prompt evaluation is a bonus.', 5, 40, current_date + 42, (select id from s), now() - interval '5 days');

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
  -- past roles: two must-have skills, title, job description (same list as HISTORIC_ROLES in frontend/src/app/core/local/seed.ts)
  v_stacks  text[][] := array[['angular','dotnet-core'],['react','typescript'],['python','spark'],['java','spring-boot'],['azure','kubernetes'],['dotnet-core','azure'],['angular','typescript'],['nodejs','mongodb']];
  v_titles  text[] := array['Full-Stack .NET Developer','React Developer','Data Engineer (Spark)','Java Backend Developer','Azure DevOps Engineer','Senior .NET Developer (Azure)','Angular Front-End Developer','Node.js Developer'];
  v_jds     text[] := array[
    'Build features end to end on ASP.NET Core Web API and Angular for a line-of-business platform. SQL Server, REST APIs, unit tests and code review in an Agile team.',
    'Develop React and TypeScript screens for a customer-facing web app. Component libraries, REST integration, accessibility and Jest tests.',
    'Build Python and Spark ETL pipelines, model data in SQL and keep nightly batches reliable with monitoring and data-quality checks.',
    'Design Spring Boot microservices and REST APIs, with Kafka events, PostgreSQL and CI/CD pipelines.',
    'Run AKS clusters on Azure with Terraform, Helm and GitHub Actions. Monitoring, cost control and on-call support.',
    'Build .NET services on Azure Functions and App Service, with Service Bus messaging, Cosmos DB and Azure DevOps pipelines.',
    'Build Angular screens with RxJS and NgRx for a data-heavy internal tool. Responsive layout, performance and unit tests.',
    'Build Node.js and Express REST APIs on MongoDB, with authentication, validation, logging and automated tests.'];
  v_req uuid; v_iv uuid; v_when timestamptz; v_stack int; v_n int; v_p uuid; v_added uuid; r double precision;
begin
  perform setseed(0.55);
  for m in 0..11 loop
    for k in 1..(2 + floor(random() * 3))::int loop
      v_stack := 1 + floor(random() * 8)::int;
      v_when := date_trunc('month', now()) - make_interval(months => m) + make_interval(days => floor(random() * 26)::int, hours => 9 + floor(random() * 8)::int);
      insert into requirements (title, short_title, client_id, description, min_experience, hours_needed, status, created_at)
      values (v_titles[v_stack], v_titles[v_stack], v_clients[1 + floor(random() * array_length(v_clients, 1))::int],
              v_jds[v_stack], 3 + floor(random() * 4), 40, 'closed', v_when - interval '10 days')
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
          values (v_p, v_req, v_titles[v_stack], 40,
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
select '11111111-0000-0000-0000-000000000001', id, (select id from profiles where email = 'paul.bennett@demo.55'), 'interview'
from profiles where email in ('john.carter@demo.55', 'james.wilson@demo.55');

insert into interviews (id, requirement_id, mode, title, starts_at, created_by)
values ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'group',
        'Senior Full-Stack Engineer (.NET + Angular): technical round', date_trunc('day', now()) + interval '3 days 5 hours 30 minutes',
        (select id from profiles where email = 'paul.bennett@demo.55'));
insert into interview_participants (interview_id, profile_id, rsvp, rsvp_at)
select '22222222-0000-0000-0000-000000000001', id,
       case when email = 'john.carter@demo.55' then 'accepted' else 'pending' end,
       case when email = 'john.carter@demo.55' then now() - interval '40 minutes' end
from profiles where email in ('john.carter@demo.55', 'james.wilson@demo.55');

-- React role: a one-to-one round held 2 days ago, still waiting for feedback
insert into shortlists (requirement_id, profile_id, added_by, stage, created_at, stage_changed_at)
select '11111111-0000-0000-0000-000000000002', id, (select id from profiles where email = 'emma.clarke@demo.55'), 'interview', now() - interval '4 days', now() - interval '3 days'
from profiles where email in ('sophie.taylor@demo.55', 'chloe.adams@demo.55');
insert into interviews (id, requirement_id, mode, title, starts_at, duration_minutes, status, created_by, created_at, reminded_24h_at, reminded_1h_at)
values ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000002', 'group', 'React Front-End Developer: technical round',
        date_trunc('day', now()) - interval '2 days' + interval '5 hours', 60, 'scheduled',
        (select id from profiles where email = 'emma.clarke@demo.55'), now() - interval '3 days', now() - interval '3 days', now() - interval '2 days 1 hour');
insert into interview_participants (interview_id, profile_id, rsvp, rsvp_at)
select '22222222-0000-0000-0000-000000000002', id, 'accepted', now() - interval '3 days'
from profiles where email in ('sophie.taylor@demo.55', 'chloe.adams@demo.55');

-- availability: project end dates and how long people have had free hours
update profiles set project_end_date = (now() + interval '12 days')::date where email = 'michael.turner@demo.55';
update profiles set project_end_date = (now() + interval '45 days')::date where email = 'laura.evans@demo.55';
update profiles set project_end_date = (now() + interval '9 days')::date  where email = 'ryan.cooper@demo.55';
update profiles set project_end_date = (now() + interval '75 days')::date where email = 'john.carter@demo.55';
update profiles p set available_since = now() - make_interval(days => d.days)
from (values ('olivia.brown@demo.55', 23), ('chloe.adams@demo.55', 41), ('oliver.scott@demo.55', 17), ('sophie.taylor@demo.55', 6),
             ('james.wilson@demo.55', 11), ('john.carter@demo.55', 4), ('ethan.morris@demo.55', 9), ('grace.hughes@demo.55', 14),
             ('daniel.harris@demo.55', 8), ('thomas.wright@demo.55', 3), ('hannah.lewis@demo.55', 12), ('ryan.cooper@demo.55', 2)) as d(email, days)
where p.email = d.email;

insert into activity_log (actor_id, requirement_id, message)
select id, '11111111-0000-0000-0000-000000000001', 'Top 3 profiles auto-notified for Senior Full-Stack Engineer (.NET + Angular)' from profiles where email = 'paul.bennett@demo.55';

drop function demo_add_skills(text, text[], text[]);


-- resume builder: master resumes for some of the demo people (same content as frontend/src/app/core/local/resumes.data.ts)
insert into resumes (profile_id, requirement_id, data, created_at, updated_at)
select p.id, null, v.data::jsonb, now() - interval '60 days', now() - v.age
from (values
  ('john.carter@demo.55', $json${"headline": ".NET Lead", "summary": ".NET lead with 8 years building line-of-business systems on C#, ASP.NET Core and SQL Server, and Angular front ends. Currently leading the API layer of a retail POS modernisation on Azure. Comfortable owning design, code review and delivery for a team of four to six engineers.", "phone": "+44 7700 900412", "links": ["linkedin.com/in/john-carter-dev"], "skills": ["C#", "ASP.NET Core", "Web API", "Entity Framework Core", "SQL Server", "Angular", "TypeScript", "Azure", "Azure DevOps", "xUnit"], "experience": [{"company": "FiftyFive Technologies", "title": "Tech Lead, .NET", "location": "London", "start": "2022-04", "end": null, "bullets": ["Lead a squad of five rebuilding a retail POS platform as REST APIs on .NET 8 and EF Core, serving 1,200 stores.", "Split a 400k-line monolith into six services behind Azure API Management with zero-downtime cut-over.", "Brought average SQL Server query time on the pricing service from 900 ms to 120 ms with indexing and query rewrites.", "Set up Azure DevOps pipelines with xUnit and integration tests; release frequency went from monthly to weekly.", "Run code reviews and mentor two junior developers; both promoted within 18 months."]}, {"company": "Northwind Retail Systems", "title": "Senior Software Engineer", "location": "Reading", "start": "2018-06", "end": "2022-03", "bullets": ["Built the Angular back-office used by store managers for stock, rotas and returns.", "Designed the order-sync API between stores and head office in ASP.NET Core, handling 2M calls a day.", "Introduced unit testing standards and raised coverage on core modules from 20% to 75%."]}, {"company": "Brightline Software", "title": "Software Engineer", "location": "Reading", "start": "2016-07", "end": "2018-05", "bullets": ["Developed C# Windows services and SQL Server stored procedures for an insurance broker's policy system.", "Maintained a WebForms customer portal and migrated key pages to ASP.NET MVC."]}], "projects": [{"name": "Store pricing engine", "tech": [".NET 8", "Azure Service Bus", "Redis"], "bullets": ["Event-driven price updates pushed to tills in under 5 seconds."]}], "education": [{"school": "University of Reading", "degree": "BSc Computer Science", "year": "2016"}], "certifications": ["Microsoft Certified: Azure Developer Associate (AZ-204)"]}$json$, interval '3 days'),
  ('james.wilson@demo.55', $json${"headline": "Full-Stack Developer", "summary": "Full-stack developer with 4 years of Angular and ASP.NET Core experience on internal business applications. Enjoys turning messy manual processes into clean, well-tested web workflows.", "phone": "+44 7700 900518", "links": ["github.com/jwilson-dev"], "skills": ["Angular", "TypeScript", "ASP.NET Core", "C#", "SQL Server", "RxJS", "Git"], "experience": [{"company": "FiftyFive Technologies", "title": "Software Developer", "location": "Manchester", "start": "2022-09", "end": null, "bullets": ["Building the new HR portal in Angular 17 and ASP.NET Core: leave, onboarding and expense flows for 3,000 staff.", "Replaced paper onboarding with a guided form that cut new-joiner setup from three days to one.", "Wrote reusable Angular form components and REST endpoints with validation shared across five modules."]}, {"company": "Pennine Logistics", "title": "Junior Developer", "location": "Leeds", "start": "2021-01", "end": "2022-08", "bullets": ["Maintained a .NET Framework warehouse app and added barcode-scanning screens.", "Wrote SQL Server reports for the operations team."]}], "projects": [], "education": [{"school": "University of Manchester", "degree": "BSc Software Engineering", "year": "2020"}], "certifications": []}$json$, interval '4 days'),
  ('olivia.brown@demo.55', $json${"headline": "Angular Developer", "summary": "Angular developer with 5 years building data-heavy single-page apps. Strong on RxJS, NgRx state management and accessible, responsive UI.", "phone": "+44 7700 900233", "links": ["linkedin.com/in/olivia-brown-ui"], "skills": ["Angular", "TypeScript", "RxJS", "NgRx", "HTML/CSS", "Jest", "SQL Server"], "experience": [{"company": "FiftyFive Technologies", "title": "Senior Front-End Developer", "location": "Bristol", "start": "2021-05", "end": null, "bullets": ["Built an insurance claims workbench in Angular and NgRx used by 400 handlers daily.", "Cut first load from 6 s to 1.8 s with lazy-loaded routes and OnPush change detection.", "Led an accessibility pass to WCAG 2.1 AA, fixing 120 issues found by axe and screen-reader testing."]}, {"company": "Avon Digital", "title": "Front-End Developer", "location": "Bristol", "start": "2019-03", "end": "2021-04", "bullets": ["Delivered Angular dashboards for three clients in retail and travel.", "Introduced Jest unit tests and a shared component library."]}], "projects": [], "education": [{"school": "University of Bath", "degree": "BSc Computer Science", "year": "2019"}], "certifications": []}$json$, interval '5 days'),
  ('sophie.taylor@demo.55', $json${"headline": "Front-End Engineer", "summary": "Front-end engineer with 6 years in React and TypeScript, most recently leading the UI of a marketing analytics product. Cares about fast charts, clean state management and good tests.", "phone": "+44 7700 900671", "links": ["github.com/sophietaylor"], "skills": ["React", "TypeScript", "Redux", "Next.js", "Node.js", "AWS", "Jest"], "experience": [{"company": "FiftyFive Technologies", "title": "Front-End Lead", "location": "Edinburgh", "start": "2021-02", "end": null, "bullets": ["Lead front end for a martech dashboard in React, TypeScript and Redux Toolkit used by 2,000 campaign managers.", "Rebuilt charting with virtualised series; dashboards with 50k points now render in under 300 ms.", "Own the Node.js backend-for-frontend that aggregates REST and GraphQL sources.", "Set up Jest and React Testing Library; 80% coverage on shared components."]}, {"company": "Thistle Media", "title": "JavaScript Developer", "location": "Edinburgh", "start": "2018-08", "end": "2021-01", "bullets": ["Built Next.js marketing sites and a React content editor.", "Moved hosting to AWS (S3, CloudFront, Lambda), halving hosting cost."]}], "projects": [], "education": [{"school": "University of Edinburgh", "degree": "MA Informatics", "year": "2018"}], "certifications": ["AWS Certified Cloud Practitioner"]}$json$, interval '6 days'),
  ('chloe.adams@demo.55', $json${"headline": "MERN Developer", "summary": "MERN developer with 3 years building REST APIs in Node.js and Express with MongoDB, and React front ends. Currently learning TypeScript and NestJS.", "phone": "+44 7700 900184", "links": ["github.com/chloeadams"], "skills": ["React", "Node.js", "Express", "MongoDB", "JavaScript"], "experience": [{"company": "FiftyFive Technologies", "title": "Software Developer", "location": "Manchester", "start": "2023-01", "end": null, "bullets": ["Built booking and payments APIs in Node.js and Express with MongoDB for a healthtech client.", "Created React screens for appointment scheduling used across 40 clinics.", "Added request validation and logging that cut production errors by a third."]}, {"company": "Code Nation bootcamp", "title": "Trainee Developer", "location": "Manchester", "start": "2022-06", "end": "2022-12", "bullets": ["Built a full-stack MERN project as part of a 16-week programme."]}], "projects": [{"name": "Gym class tracker", "tech": ["React", "Express", "MongoDB"], "bullets": ["Side project with 300 weekly users; deployed on Render."]}], "education": [{"school": "University of Salford", "degree": "BSc Mathematics", "year": "2021"}], "certifications": []}$json$, interval '7 days'),
  ('daniel.harris@demo.55', $json${"headline": "Data Engineer", "summary": "Data engineer with 7 years building batch and streaming pipelines in Python, Spark and SQL. Currently migrating a warehouse to Databricks and starting to feed data to LLM-based tools.", "phone": "+44 7700 900359", "links": ["linkedin.com/in/daniel-harris-data"], "skills": ["Python", "Apache Spark", "SQL", "Airflow", "Databricks", "ETL"], "experience": [{"company": "FiftyFive Technologies", "title": "Senior Data Engineer", "location": "Leeds", "start": "2020-10", "end": null, "bullets": ["Leading a warehouse migration from on-prem SQL Server to Databricks Delta Lake: 180 tables, 4 TB.", "Built Spark streaming jobs that process 30M shipment events a day with under 2 minutes of lag.", "Orchestrate 60+ Airflow DAGs with alerting and data-quality checks.", "Prototyped a feature store feeding an LLM agent that answers shipment-status questions."]}, {"company": "Ridings Bank", "title": "Data Engineer", "location": "Leeds", "start": "2017-09", "end": "2020-09", "bullets": ["Wrote Python ETL jobs and SQL models for regulatory reporting.", "Cut the nightly batch from 7 hours to 2 by moving joins into Spark."]}], "projects": [], "education": [{"school": "University of Leeds", "degree": "MSc Data Science", "year": "2017"}], "certifications": ["Databricks Certified Data Engineer Associate"]}$json$, interval '8 days')
) as v(email, data, age)
join profiles p on p.email = v.email;

commit;

-- Match scores are computed by the API: call POST /api/admin/recompute (sales/admin) after seeding,
-- or simply open any requirement in the app; the API computes on first read.
