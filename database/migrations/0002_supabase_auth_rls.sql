-- Supabase-only: auth hook, row-level security and the resume storage bucket.
-- Skip this file on plain local Postgres (docker-compose): it needs the auth and storage schemas.
--
-- Safe in a shared Supabase project: every object is named for TalentPool (schema "talentpool",
-- hook "talentpool_on_auth_user_created", bucket "talentpool-resumes"). Nothing in "public" is changed.
--
-- Access model
--   * The .NET API connects with the database connection string (postgres role) and bypasses RLS.
--     All business rules live in the API.
--   * The Angular app talks to Supabase directly ONLY for auth (sign up, sign in, sessions).
--   * The talentpool schema is not exposed to PostgREST and RLS is deny-by-default, so the public
--     anon key can never read these tables.

set search_path = talentpool, public;

-- 1. Create a TalentPool profile when someone signs up through TalentPool.
--    Sign-ups from other apps in the same project (no app = 'talentpool' in their metadata) are ignored,
--    and an error here never blocks a sign-up.
create or replace function talentpool.handle_new_user() returns trigger
language plpgsql security definer set search_path = talentpool, public as $$
declare
  v_role text := coalesce(nullif(new.raw_user_meta_data->>'role', ''), 'candidate');
begin
  if coalesce(new.raw_user_meta_data->>'app', '') <> 'talentpool' then
    return new;
  end if;
  -- only candidate and sales can self-register; admins are promoted manually
  if v_role not in ('candidate', 'sales') then v_role := 'candidate'; end if;
  begin
    insert into talentpool.profiles (user_id, email, full_name, role)
    values (new.id, new.email, coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)), v_role)
    on conflict (email) do update set user_id = excluded.user_id;
  exception when others then
    raise warning 'talentpool.handle_new_user skipped for %: %', new.email, sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists talentpool_on_auth_user_created on auth.users;
create trigger talentpool_on_auth_user_created after insert on auth.users
for each row execute function talentpool.handle_new_user();

-- 2. Keep the schema private: no access for the anon and authenticated API roles.
revoke all on schema talentpool from anon, authenticated;
revoke all on all tables in schema talentpool from anon, authenticated;

-- 3. Deny-by-default RLS on every table (the API's postgres role bypasses it).
do $$
declare t text;
begin
  foreach t in array array['skill_categories','skills','profiles','profile_skills','clients','requirements',
    'requirement_skills','match_scores','interests','shortlists','interviews','interview_participants',
    'notifications','activity_log']
  loop
    execute format('alter table talentpool.%I enable row level security', t);
  end loop;
end $$;

-- 4. Private bucket for resumes. The API uploads with the service role key and serves signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('talentpool-resumes', 'talentpool-resumes', false, 5242880,
        array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain'])
on conflict (id) do nothing;
