-- Load-test data: 300 extra registered candidates, 120 of them available (20+ hours free a week).
-- Run after demo_seed.sql to see the app at company size. Remove with:
--   delete from talentpool.profiles where email like '%@scale.55';
-- Names and skills are generated; locations, titles and stacks are realistic mixes.

begin;
set local search_path = talentpool, public;

delete from profiles where email like '%@scale.55';

with
  firsts as (select array['Aarav','Olivia','Liam','Priya','Noah','Emma','Arjun','Ava','Ethan','Isha','Lucas','Mia','Rohan','Sophia','Leo','Ananya','Jack','Zara','Oscar','Kavya','Harry','Grace','Kabir','Chloe','Ryan','Nina','Dev','Lily','Adam','Meera'] a),
  lasts  as (select array['Smith','Patel','Jones','Sharma','Brown','Khan','Taylor','Iyer','Wilson','Gupta','Evans','Nair','Walker','Reddy','Wright','Mehta','Hall','Das','Green','Kapoor','Hughes','Rao','Clarke','Singh','Lewis','Bose','Scott','Joshi','Turner','Menon'] a),
  places as (select array['Gurugram','London','Stockholm','Dubai','Bengaluru','Manchester','Pune','Leeds','Edinburgh','Noida'] a),
  stacks as (select array[
    'Full-Stack Developer|angular,dotnet-core,sql-server,typescript,csharp',
    'Front-End Engineer|react,typescript,nextjs,redux,jest',
    'Data Engineer|python,spark,sql,airflow,databricks',
    'Java Developer|java,spring-boot,kafka,postgresql,docker',
    'DevOps Engineer|azure,kubernetes,terraform,docker,github-actions',
    'QA Automation Engineer|playwright,api-testing,selenium,azure-devops,typescript',
    'Node.js Developer|nodejs,express,mongodb,typescript,aws',
    'Mobile Developer|flutter,react-native,kotlin,swift,firebase',
    'AI Engineer|python,llm-agents,langchain,fastapi,azure',
    '.NET Developer|dotnet-core,csharp,azure,ef-core,web-api'] a),
  gen as (
    select n,
      (select a from firsts)[1 + (n * 7) % 30] || ' ' || (select a from lasts)[1 + (n * 13) % 30] as full_name,
      split_part((select a from stacks)[1 + n % 10], '|', 1) as title,
      split_part((select a from stacks)[1 + n % 10], '|', 2) as skill_list,
      (select a from places)[1 + (n * 3) % 10] as location,
      -- 120 of 300 have 20+ hours free; the rest are mostly or fully booked
      case when n <= 120 then (array[0, 0, 8, 16, 20])[1 + n % 5] else (array[24, 32, 36, 40, 40])[1 + n % 5] end as booked,
      1 + (n * 37) % 14 as years
    from generate_series(1, 300) n
  ),
  ins as (
    insert into profiles (email, full_name, role, title, years_experience, location, current_project, project_role, hours_booked, avatar_hue,
                          available_since, project_end_date, created_at, updated_at)
    select format('person.%s@scale.55', lpad(n::text, 3, '0')), full_name, 'candidate', title, years, location,
           case when booked > 0 then 'Client project ' || (1 + n % 40) end, case when booked > 0 then title end, booked,
           (array['#D4DBFF','#E6E9FB','#FFEDA9','#F1EBFF'])[1 + n % 4],
           case when booked <= 20 then now() - make_interval(days => n % 60) end,
           case when booked > 20 and n % 4 = 0 then current_date + (n % 45) end,
           now() - make_interval(days => 30 + n % 300), now() - make_interval(days => n % 90)
    from gen
    returning id, email
  )
insert into profile_skills (profile_id, skill_id, kind)
select ins.id, s.id, 'has'
from ins
join gen on format('person.%s@scale.55', lpad(gen.n::text, 3, '0')) = ins.email
join lateral unnest(string_to_array(gen.skill_list, ',')) as k(slug) on true
join skills s on s.slug = k.slug
on conflict do nothing;

update profiles set is_demo = true where email like '%@scale.55'; -- load-test people belong to the demo side

commit;

select count(*) as scale_people, count(*) filter (where 40 - hours_booked >= 20) as available
from talentpool.profiles where email like '%@scale.55';
