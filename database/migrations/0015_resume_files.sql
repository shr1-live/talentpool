-- Resume files kept in the database when Supabase Storage is not set up, so a redeploy never loses them.
-- Also the signing keys for the 3-minute download links (so a link still works after a restart).
-- Safe to run more than once. Deny by default: only the API's own connection reads these tables.
set search_path = talentpool, public;

create table if not exists resume_files (
  path          text primary key,
  content       bytea not null,
  content_type  text not null,
  created_at    timestamptz not null default now()
);
alter table resume_files enable row level security;

create table if not exists data_protection_keys (
  id             serial primary key,
  friendly_name  text,
  xml            text
);
alter table data_protection_keys enable row level security;

-- The anon and authenticated roles exist on Supabase only; plain Postgres (docker compose, CI) skips this.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on talentpool.resume_files, talentpool.data_protection_keys from anon, authenticated;
  end if;
end $$;
