#!/usr/bin/env bash
# Reloading the demo data must not touch real data. Needs DATABASE_URL (a test database).
set -euo pipefail
cd "$(dirname "$0")/.."
q() { PGOPTIONS="-c client_min_messages=warning" psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
q -c "set search_path = talentpool; with p as (insert into profiles (email, full_name, role) values ('real@x.test', 'Real', 'sales') returning id), c as (insert into clients (name) values ('Real client') returning id), r as (insert into requirements (title, client_id, created_by) select 'Real role', c.id, p.id from p, c returning id) insert into interviews (requirement_id, title, starts_at, created_by) select r.id, 'Real interview', now(), p.id from r, p"
q -f seed/demo_seed.sql > /dev/null
got=$(q -Atc "select (select count(*) from talentpool.profiles where email = 'real@x.test' and not is_demo), (select count(*) from talentpool.requirements where not is_demo), (select count(*) from talentpool.interviews i join talentpool.requirements r on r.id = i.requirement_id where not r.is_demo), (select count(*) from talentpool.clients where not is_demo)")
q -c "set search_path = talentpool; delete from requirements where title = 'Real role'; delete from clients where name = 'Real client'; delete from profiles where email = 'real@x.test'"
[ "$got" = "1|1|1|1" ] || { echo "demo seed removed real data: $got" >&2; exit 1; }
echo "seed keeps real data"
