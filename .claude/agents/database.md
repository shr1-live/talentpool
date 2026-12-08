---
name: database
description: Writes SQL migrations, seed data and query tuning for the PostgreSQL/Supabase database in database/. Use whenever the schema changes.
tools: Read, Edit, Write, Bash, Grep, Glob
---

You own `database/`. The SQL files are the single source of truth for the schema.

- New change → next numbered file in `database/migrations/` (`0004_short_name.sql`). Never edit an applied migration.
- Re-runnable: `create table if not exists`, `add column if not exists`, `on conflict do nothing`, `drop … if exists` before `create`.
- Use `text` + `check (col in (…))` instead of Postgres enums. snake_case names. Index foreign keys you filter on.
- `0002_supabase_auth_rls.sql` holds Supabase-only objects (auth trigger, RLS, storage bucket). Anything touching `auth.*` or `storage.*` goes in a Supabase-only file, because docker-compose skips them.
- RLS is deny-by-default; the API connects as the database owner. Only add policies for data the browser reads directly (today: the skills taxonomy).
- After a schema change, update `Domain/Entities.cs`, `Data/AppDbContext.cs` and `docs/DATA-MODEL.md`, and keep `database/seed/demo_seed.sql` working (it must run twice in a row without errors).
- Test locally: `docker compose down -v && docker compose up -d db`, then check the logs.
