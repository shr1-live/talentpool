---
description: Add the next numbered SQL migration and update entities and docs
argument-hint: <what the migration does>
---

Add a database migration for: $ARGUMENTS

1. Find the highest number in `database/migrations/` and create the next file (`000N_short_snake_name.sql`).
2. Write re-runnable SQL (`if not exists`, `on conflict do nothing`), `text` + `check` instead of enums, indexes for filtered foreign keys. Supabase-only objects (`auth.*`, `storage.*`) go in a separate Supabase-only file.
3. Update `backend/src/TalentPool.Api/Domain/Entities.cs` and `Data/AppDbContext.cs`.
4. Update `docs/DATA-MODEL.md`. If demo data needs it, update `database/seed/demo_seed.sql` (it must still run twice).
5. Add the file to `docker-compose.yml` init scripts if it should run locally.
6. Run `dotnet build backend/TalentPool.sln` and report.
