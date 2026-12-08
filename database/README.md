# Database

PostgreSQL 15+ (Supabase in the demo). These SQL files are the schema's source of truth; the API never creates tables.

| File | What | Where it runs |
|---|---|---|
| `migrations/0001_init.sql` | Tables, indexes, triggers, reporting views | Everywhere |
| `migrations/0002_supabase_auth_rls.sql` | Profile-on-sign-up trigger, deny-by-default RLS, `resumes` storage bucket | Supabase only |
| `migrations/0003_seed_skills.sql` | Skills taxonomy (94 skills, 13 categories, aliases) | Everywhere |
| `seed/demo_seed.sql` | Demo people, clients, requirements, 12 months of interview history | Demo and local only |

All files are safe to run again. `docker compose up -d db` runs 0001, 0003 and the demo seed automatically on a fresh volume (`docker compose down -v` to reset).

See `docs/DATA-MODEL.md` for the tables and `.claude/agents/database.md` for the rules on adding migrations.
