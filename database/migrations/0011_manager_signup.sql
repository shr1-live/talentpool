-- Managers and team leads can create their own account (sign-up page: Candidate, Sales, Manager). Safe to re-run.
-- Only runs on Supabase (needs auth.users); skipped elsewhere. Admins are still promoted in Admin > Users.
set search_path = talentpool, public;

create or replace function talentpool.handle_new_user() returns trigger
language plpgsql security definer set search_path = talentpool, public as $$
declare
  v_role text := coalesce(nullif(new.raw_user_meta_data->>'role', ''), 'candidate');
begin
  if coalesce(new.raw_user_meta_data->>'app', '') <> 'talentpool' then
    return new;
  end if;
  -- candidate, sales and manager can self-register; admins are promoted manually
  if v_role not in ('candidate', 'sales', 'manager') then v_role := 'candidate'; end if;
  begin
    insert into talentpool.profiles (user_id, email, full_name, role)
    values (new.id, new.email, coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)), v_role)
    on conflict (email) do update set user_id = excluded.user_id;
  exception when others then
    raise warning 'talentpool.handle_new_user skipped for %: %', new.email, sqlerrm;
  end;
  return new;
end $$;
