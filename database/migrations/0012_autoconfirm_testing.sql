-- TESTING ONLY: TalentPool sign-ups are confirmed automatically, so testers can sign in straight away.
-- Supabase-only (needs auth.users); skipped on plain Postgres. Other apps in the shared project are not affected:
-- the trigger only acts on sign-ups that carry app = talentpool, and it can never block a sign-up.
--
-- GO LIVE: run this one statement to put email confirmation back for TalentPool:
--   drop trigger if exists talentpool_autoconfirm on auth.users;
-- (Supabase's own "Confirm email" setting is shared with other apps and is not changed here.)
set search_path = talentpool, public;

create or replace function talentpool.autoconfirm_new_user() returns trigger
language plpgsql security definer set search_path = talentpool, public as $$
begin
  if coalesce(new.raw_user_meta_data->>'app', '') = 'talentpool' and new.email_confirmed_at is null then
    new.email_confirmed_at := now();
  end if;
  return new;
exception when others then
  raise warning 'talentpool.autoconfirm_new_user skipped for %: %', new.email, sqlerrm;
  return new;
end $$;

drop trigger if exists talentpool_autoconfirm on auth.users;
create trigger talentpool_autoconfirm before insert on auth.users
for each row execute function talentpool.autoconfirm_new_user();
