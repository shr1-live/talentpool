-- Team lead / manager role: everything Sales can do, plus the Team page. Safe to re-run.
-- Managers are promoted by an admin (Admin > Users); self-registration still only offers candidate and sales.
set search_path = talentpool, public;

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'talentpool.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%' and pg_get_constraintdef(oid) ilike '%candidate%'
  loop
    execute format('alter table talentpool.profiles drop constraint %I', c.conname);
  end loop;
  alter table talentpool.profiles add constraint profiles_role_check check (role in ('candidate', 'sales', 'manager', 'admin'));
end $$;
