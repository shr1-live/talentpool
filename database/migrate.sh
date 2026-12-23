#!/usr/bin/env bash
# Applies each migration in database/migrations exactly once, in order, each in its own transaction.
# What ran is recorded in talentpool.schema_migrations, so a deploy never repeats an old migration.
#
#   DATABASE_URL=postgresql://... database/migrate.sh            apply what is missing
#   DATABASE_URL=... BASELINE=0015 database/migrate.sh           first run on a database that was set up by hand:
#                                                                 records everything up to 0015 as done, then continues
#   DATABASE_URL=... SEED=1 database/migrate.sh                  also (re)load the demo data (SEED=if-empty: only into an empty database)
#
# Supabase-only files (they need auth.users) are skipped on plain Postgres and not recorded.
set -euo pipefail
cd "$(dirname "$0")"
: "${DATABASE_URL:?Set DATABASE_URL to the database to migrate}"
q() { psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }

had_tables=$(q -Atc "select to_regclass('talentpool.profiles') is not null")
had_ledger=$(q -Atc "select to_regclass('talentpool.schema_migrations') is not null")
is_supabase=$(q -Atc "select to_regclass('auth.users') is not null")

if [ "$had_tables" = t ] && [ "$had_ledger" = f ] && [ -z "${BASELINE:-}" ]; then
  echo "This database already has TalentPool tables but no migration record." >&2
  echo "Run once with BASELINE=<last migration it already has>, for example BASELINE=0015." >&2
  exit 2
fi

q -c "create schema if not exists talentpool" -c "create table if not exists talentpool.schema_migrations (version text primary key, applied_at timestamptz not null default now())" 2>/dev/null
q -c "alter table talentpool.schema_migrations enable row level security"

for f in migrations/*.sql; do
  v=$(basename "$f" .sql); n=${v%%_*}
  [ "$(q -Atc "select count(*) from talentpool.schema_migrations where version = '$v'")" = 0 ] || continue
  if [ "$had_ledger" = f ] && [ -n "${BASELINE:-}" ] && [ ! "$n" \> "$BASELINE" ]; then
    q -c "insert into talentpool.schema_migrations (version) values ('$v')"; echo "recorded $v (already there)"; continue
  fi
  if [ "$is_supabase" = f ] && grep -qE '(on|insert into) (auth|storage)\.' "$f"; then echo "skipped  $v (Supabase only)"; continue; fi
  # The file and its record commit together: a failure leaves neither.
  PGOPTIONS="-c client_min_messages=warning" q -1 -f "$f" -c "insert into talentpool.schema_migrations (version) values ('$v')"
  echo "applied  $v"
done

people=$(q -Atc "select count(*) from talentpool.profiles")
if [ "${SEED:-}" = 1 ] || { [ "${SEED:-}" = if-empty ] && [ "$people" = 0 ]; }; then PGOPTIONS="-c client_min_messages=warning" q -f seed/demo_seed.sql >/dev/null; echo "demo data loaded"; fi
echo "Database is up to date."
