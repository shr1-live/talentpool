-- Run after migrate.sh on a database that has supabase-stub.sql. Everything is rolled back.
begin;
set search_path = talentpool, public;
do $$
declare v_boss uuid; v_person uuid; r record;
begin
  -- signing up as staff only asks for it
  insert into auth.users (email, raw_user_meta_data) values ('pushy@x.test', '{"app":"talentpool","role":"manager","full_name":"Pushy"}');
  select role, requested_role into r from profiles where email = 'pushy@x.test';
  assert r.role = 'candidate' and r.requested_role = 'manager', 'a sign-up must not grant itself a staff role';
  insert into auth.users (email, raw_user_meta_data) values ('evil@x.test', '{"app":"talentpool","role":"admin"}');
  select role, requested_role into r from profiles where email = 'evil@x.test';
  assert r.role = 'candidate' and r.requested_role is null, 'admin can never be requested';

  -- signing up with someone's address does not take their profile
  insert into profiles (email, full_name, role) values ('added@x.test', 'Added By Manager', 'candidate') returning id into v_person;
  insert into auth.users (email, raw_user_meta_data) values ('added@x.test', '{"app":"talentpool"}');
  assert (select user_id is null from profiles where id = v_person), 'an unconfirmed sign-up must not be linked';

  -- a person who sent notifications and wrote history can be deleted
  insert into profiles (email, full_name, role) values ('boss@x.test', 'Boss', 'sales') returning id into v_boss;
  insert into notifications (profile_id, type, title, sender_id) values (v_person, 'approval', 'x', v_boss);
  insert into activity_log (actor_id, message) values (v_boss, 'x');
  delete from profiles where id = v_boss;
  assert (select count(*) = 1 from notifications where profile_id = v_person and sender_id is null), 'the notification stays';
end $$;
rollback;
\echo guardrails ok
