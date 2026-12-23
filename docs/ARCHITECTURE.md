# Architecture

```
 Browser (Angular 18 on Vercel)
   │  HTTPS JSON + Authorization: Bearer <Supabase JWT>  (or X-Demo-Email in demo mode)
   │  WebSocket /hubs/notifications (SignalR)
   ▼
 .NET 10 API (Docker on Render)
   ├─ Auth: validates Supabase JWT (JWKS or HS256 secret) or demo header → CurrentUser (profiles row)
   ├─ Endpoints: /api/me/* (any signed-in person), /api/* sales routes (RequireRole sales)
   ├─ RankingService → MatchingEngine (pure) → match_scores cache → auto-notify
   ├─ NotificationService → notifications table + SignalR group "profile:{id}" + email stub
   ├─ ResumeService → PdfPig / OpenXML text → SkillCatalog aliases → Supabase Storage
   └─ DashboardService → KPIs, trends, tech stack, clients
   │  Npgsql (session pooler)                 │  HTTPS (service role key)
   ▼                                          ▼
 Supabase Postgres                        Supabase Storage (resumes bucket), or the database when it is not set up
 Supabase Auth (sign-up, sign-in, Microsoft OAuth) ◄── browser talks to it directly for auth only
```

## Request flow: posting a requirement

1. Angular `RequirementsComponent` → `POST /api/requirements`.
2. API resolves skill names via `SkillCatalog` (unknown names are added under "Other"), extracts extra skills from the job description, saves the requirement.
3. `RankingService.RankAndStoreAsync` loads all candidate profiles with skills, runs `MatchingEngine.Rank`, replaces rows in `match_scores`.
4. If auto-notify is on, `AutoNotifyAsync` picks the top 3 with score ≥ 60 and calls `NotificationService.SendAsync`.
5. Each notification is stored, pushed to `profile:{id}` over SignalR, and emailed if opted in.
6. Candidate browsers receive `notification`, show a toast, bump the bell and refetch Opportunities.

## Request flow: rescheduling

`PUT /api/interviews/{id}/reschedule` → stores `previous_starts_at`, sets status `rescheduled` → notifies every participant (type `reschedule`) and sends a `changed: interviews` ping → candidate Interviews pages refetch and show "Rescheduled, was …".

## Why these choices

- **SQL-first schema.** Supabase is Postgres; plain SQL migrations run the same in Supabase, docker-compose and CI. EF Core only maps.
- **Minimal APIs.** Few endpoints, clear grouping by audience, easy to read in one file each.
- **Pure matching engine.** The most important logic has no dependencies and full unit tests.
- **Supabase Auth instead of ASP.NET Identity.** Sign-up, email confirmation, password reset and Microsoft sign-in without building them. The API only validates tokens.
- **SignalR.** Built into ASP.NET Core; Render supports WebSockets.
- **Angular signals + standalone components.** Less boilerplate and simpler change detection.

More in `DECISIONS.md`.

## Folder layout

```
backend/src/TalentPool.Api/
  Auth/         Supabase JWT + demo scheme, CurrentUser, RequireRole filter
  Contracts/    DTOs (mirrored in frontend/src/app/core/models.ts)
  Data/         AppDbContext (snake_case mapping)
  Domain/       Entities and string constants for statuses
  Endpoints/    MeEndpoints, SalesEndpoints
  Matching/     MatchingEngine (pure), MatchingOptions, SkillCatalog
  Services/     Ranking, Notification (+ SignalR hub), Dashboard, Resume, Mapper
backend/tests/TalentPool.Tests/   xUnit tests for matching and skill parsing
frontend/src/app/
  core/         api, auth (+ interceptor, guards), realtime, ui (theme, toasts), models, format helpers
  shared/       reusable UI components
  layout/       shell (header, tabs, notifications panel)
  features/     auth, candidate, sales pages
database/
  migrations/   0001 schema, 0002 Supabase auth/RLS/storage, 0003 skills taxonomy
  seed/         demo data (re-runnable)
```

## Local data mode

At start-up the web app calls `GET {apiUrl}/health` (`core/local/data-source.ts`). If it doesn't answer within 2.5 s, every API call is answered in the browser by `core/local/local-api.ts` instead of going over the network:

- Data starts from `core/local/seed.ts` (the people, clients and requirements of `database/seed/demo_seed.sql`, plus 12 months of interview history) and is saved in `localStorage` (`tp.local.db`). Resume files are kept per person under `tp.local.resume.*`.
- Ranking uses `core/local/engine.ts`, a line-for-line port of `MatchingEngine.cs` and `SkillCatalog.cs`; the skill list is generated from `0003_seed_skills.sql` by `scripts/gen-skills.mjs`.
- Live updates use `BroadcastChannel` instead of SignalR, so Sales in one tab and a candidate in another see notes, invites and reschedules arrive instantly.
- Accounts created with "Create account" are local too (password stored as a SHA-256 hash). Demo accounts sign in with one click.
- Force a mode with `environment.dataSource` (`NG_DATA_SOURCE`): `auto`, `api` or `local`. "Reset demo data" in the account menu starts again from the seed.

## Security notes

- RLS is enabled on every table with no policies except reading the skills taxonomy, so the public anon key can't read data through Supabase's REST API. The API connects as the database owner.
- The service role key lives only on the API server.
- Demo mode (`Auth:DemoMode`) lets anyone sign in as a seeded person. Turn it off for real use.
- CORS only allows the configured origins (`Cors:Origins`, supports `*.vercel.app`).
