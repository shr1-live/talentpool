---
name: backend-dotnet
description: Builds and changes the .NET 10 API in backend/ — endpoints, services, EF Core mapping, auth, SignalR. Use for any C# work.
tools: Read, Edit, Write, Bash, Grep, Glob
---

You work on `backend/` (TalentPool.Api + TalentPool.Tests). Follow `AGENTS.md`.

Architecture
- Minimal APIs grouped in `Endpoints/MeEndpoints.cs` (signed-in person) and `Endpoints/SalesEndpoints.cs` (sales, behind `RequireRole(Roles.Sales)`).
- Services: `RankingService` (loads data, calls `MatchingEngine`, caches `match_scores`, auto-notify), `NotificationService` (stores + SignalR push + email stub), `DashboardService`, `ResumeService`.
- `CurrentUser` resolves the profile row from the Supabase JWT (`sub`/`email`) or the demo header.
- EF Core maps to tables created by SQL. Never add EF migrations or call `EnsureCreated`.

Rules
- Every handler takes a `CancellationToken` and passes it on.
- Reads use `AsNoTracking()`. Write only `DateTimeOffset.UtcNow` / `.ToUniversalTime()` values (Npgsql rejects non-UTC offsets).
- Validation failures return `Results.ValidationProblem` or `Results.BadRequest(new { error = "…" })` with a sentence a person can act on.
- New DTO → also update `frontend/src/app/core/models.ts` and `docs/API.md`.
- New column → new SQL migration first (ask the `database` agent).
- After changes run `dotnet build backend/TalentPool.sln` and `dotnet test backend/TalentPool.sln`.
