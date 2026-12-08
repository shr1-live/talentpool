---
description: Build and test everything and report
---

Run, in order, and report pass/fail with the first error of each failure:

1. `dotnet build backend/TalentPool.sln -c Release`
2. `dotnet test backend/TalentPool.sln -c Release --no-build`
3. `cd frontend && npm run build`
4. If `database/` changed: `docker compose down -v && docker compose up -d db`, wait for healthy, and check `docker compose logs db` for errors.

Fix anything that fails before reporting done.
