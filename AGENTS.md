# AGENTS.md

Instructions for AI coding agents working in this repository (Claude Code, GitHub Copilot, Cursor, Codex, Gemini and others). Humans: see README.md.

## What this is

55 TalentPool matches candidates to client requirements. Angular 22 frontend, .NET 10 API, PostgreSQL (Supabase). Read `docs/PRD.md` for the product and `docs/ARCHITECTURE.md` for how the pieces fit.

## Commands

| Task | Command |
|---|---|
| Start DB + API (demo data) | `docker compose up -d` |
| Start only DB | `docker compose up -d db` |
| Build API | `dotnet build backend/TalentPool.sln` |
| Test API | `dotnet test backend/TalentPool.sln` |
| Run API | `dotnet run --project backend/src/TalentPool.Api` (http://localhost:5080/swagger) |
| Install web | `cd frontend && npm ci` |
| Run web | `cd frontend && npm start` (http://localhost:4200) |
| Build web | `cd frontend && npm run build` |
| Test web | `cd frontend && npm test` |
| Browser tests (journeys, layout, accessibility; both themes, desktop and phone) | `cd frontend && npm run build && npm run test:e2e` |
| Apply new migrations | `DATABASE_URL=... database/migrate.sh` |
| Reset local DB | `docker compose down -v && docker compose up -d` |

Run the API build and tests, and the web build, before you say a change is done.

## Ground rules

1. **The database schema lives in `database/migrations/*.sql`**, in the `talentpool` schema (start each file with `set search_path = talentpool, public;`; never create anything in `public`). Never use EF migrations or `EnsureCreated`. To change the schema, add the next numbered file (`0004_…sql`), run `database/build-supabase-setup.sh`, then update `Domain/Entities.cs`, `Data/AppDbContext.cs` and `docs/DATA-MODEL.md`. Migrations must be re-runnable (`if not exists`, `on conflict do nothing`).
2. **API contracts are mirrored.** `backend/.../Contracts/Dtos.cs` and `frontend/src/app/core/models.ts` must match. Change both in the same commit, and update `docs/API.md`.
3. **Matching logic lives in `backend/.../Matching/MatchingEngine.cs`.** It is pure and unit-tested. Any change to scoring needs a test in `MatchingEngineTests.cs` and an update to `docs/MATCHING.md`. Weights come from `appsettings.json` (`Matching` section). The only other copy is the browser port in `frontend/src/app/core/local/engine.ts` (local data mode); change both together. Pages never compute scores: they show the breakdown the API returns.
4. **Themes are CSS variables.** Components use `var(--…)` tokens from `frontend/src/styles.scss`, never raw colours. Both themes (`ff55`, `industry`) must look right. See `docs/DESIGN.md`.
5. **Roles.** `candidate`, `sales`, `admin`. Sales-only endpoints sit in `SalesEndpoints.cs` behind `RequireRole(Roles.Sales)`. A candidate must never see another candidate's data.
6. **Secrets.** Never commit keys. Configuration comes from environment variables (`.env.example` lists them). `Supabase:ServiceRoleKey` is server-side only and must never reach the frontend.
7. **Times are UTC** in the database and API (`DateTimeOffset.UtcNow`, `.ToUniversalTime()`). The browser formats them in local time.
8. **Local data mode mirrors the API.** `frontend/src/app/core/local/local-api.ts` answers every endpoint in the browser when the API is unreachable. When you add or change an endpoint, update its handler there too, and keep `local/seed.ts` in step with `database/seed/demo_seed.sql`.
9. **Copy style.** Plain, short sentences. Buttons start with a verb ("Post and auto-match", "Send group invite"). No exclamation marks, no emoji.

## Code style

- **C#**: .NET 10, nullable on, file-scoped namespaces, primary constructors for services, minimal API endpoint groups. Async all the way with `CancellationToken`. Return `Results.*` for non-200 cases. Use `AsNoTracking()` for reads.
- **TypeScript/Angular**: standalone components, `ChangeDetectionStrategy.OnPush`, signals for state, `inject()` over constructor injection, new control flow (`@if`, `@for`). Inline templates are fine for components under about 200 lines. No arrow functions in templates.
- **SQL**: lower snake_case, `text` with `check` constraints instead of Postgres enums, explicit indexes for foreign keys you filter on.
- **Accessibility**: real `<button>`/`<a>`/`<label>`, `aria-*` on icon-only buttons, text contrast 4.5:1, touch targets ≥ 44px.

## Where things are

| Need to… | Look in |
|---|---|
| Add an API endpoint | `backend/src/TalentPool.Api/Endpoints/` (`MeEndpoints` = signed-in person, `SalesEndpoints` = sales) |
| Change ranking | `Matching/MatchingEngine.cs`, `Services/RankingService.cs` |
| Resume parsing / skill detection | `Services/ResumeService.cs`, `Matching/SkillCatalog.cs`, skills table aliases |
| Notifications and live updates | `Services/NotificationService.cs` (SignalR hub `/hubs/notifications`), `frontend/src/app/core/realtime.service.ts` |
| Dashboard numbers | `Services/DashboardService.cs` and `core/local/periods.ts` (cards, chart and list read the same rows; keep it so) |
| Sign-in | `Auth/AuthSetup.cs`, `frontend/src/app/core/auth.service.ts` |
| The Atlas assistant (token, resume sync, labels) | `backend/.../Assist/`, `Endpoints/AssistEndpoints.cs`, `frontend/src/app/core/assist.service.ts`, `docs/ASSIST.md` |
| Running without the API | `frontend/src/app/core/local/` (data-source switch, in-browser API, seed, engine port) |
| A page | `frontend/src/app/features/{auth,candidate,sales}/` |
| Shared UI (switch, ring, KPI tile…) | `frontend/src/app/shared/ui.ts` |
| Design reference | `design/` (prototype) and `docs/DESIGN.md` |

## Git flow (same as Atlas)

1. One ticket, one branch: `wave/<n>-<name>` or `ticket/TP-xxx`. Each ticket gets its own git worktree (`git worktree add -b <branch> .worktrees/<name> origin/develop01`), created from `origin/develop01`, never from a stale local branch. Inside a worktree never switch the branch. Commit as `shr1-live`.
2. Flow: feature branch, then `develop01`, then `main`. Raise the PR and merge it into `develop01` yourself once the checks below pass. Publish `main` yourself only after the change is tested on the lower environments (the `develop01` build and the live free-tier hosts: Render, Vercel, Supabase). Tag and changelog after every merge to `main`. Never push to `develop`, never force push.
3. Before every PR run `git fetch` and `git merge-tree --write-tree --name-only origin/<base> origin/<head>` for each PR level (feature to `develop01`, `develop01` to `main`) and fix conflicts first. Give both compare links as clickable links.
4. Every piece of work has a ticket in `TASKS.md` (local, not committed). Tick it only with proof (a command output or a link) next to it.
5. Before every PR run the three reviewers in `.claude/agents/`: `code-reviewer`, `security-reviewer`, `qa-reviewer`. Use `architect` before a non-trivial change. The builder agents (`backend-dotnet`, `frontend-angular`, `database`, `matching-engine`, `devops`, `ux-designer`) do the work in their folders. Fix or record every finding in the PR description.
6. Use the tools you already have (Supabase, Render, Vercel, git, Playwright) yourself. Come to the owner only for owner-only steps: secrets and keys, GitHub Releases, host settings. Say exactly what is blocked and why.
7. Analyse first. Before coding, list the scenarios the ticket touches (roles, file types and sizes, empty and error cases, a slow or busy service, a restart or redeploy). A PR with two or three changes and no such list is not allowed. Put the list and the result of each in the PR description.
8. Watch long-running work (deploys, background shells, agents): check the status often, say what you see, and fix a stuck or failed one without waiting to be asked.
9. Integrations (Atlas): every push to another service must survive a slow or busy service (long timeout, retry on 429 and 502-504). Uploaded files must be on durable storage (Supabase Storage), never only on the host disk that a redeploy wipes.
10. Log every AI failure the same day in a row of `docs/AI-DEVELOPMENT.md` if the file exists, otherwise in the PR description: what went wrong, how it was found, the fix.

## Definition of done

- Builds and tests pass (API, web, and SQL migrations if touched).
- Works in both themes and at 390px width.
- Docs updated where behaviour changed (`docs/API.md`, `docs/MATCHING.md`, `docs/DATA-MODEL.md`).
- No secrets, no `console.log` left behind, no commented-out code.

## Testing an integration (Atlas assistant and any app linked to it)

A passing unit test is not a passing integration. Before saying it works:

- Test with a real file from the owner (a real resume, not text written to match the question). Use questions a user would ask, not words copied from the file.
- Check every copy the feature creates (here: the owner copy and the Sales copy in Atlas), by reading the database, not just the HTTP status.
- Check the live logs for 4xx, 5xx and timeouts after each upload. A 202 or "started" only means the work was queued.
- Test every role that should and should not see the data (owner, Sales or Manager, another candidate) through the real UI, not only through the API.
- Say plainly what was not tested. Never write "works" when a role or a file type was skipped.
