# 55 TalentPool

A web portal that matches people to client requirements.

- **Candidates** register once, upload a resume, and keep their skills, the tech they're learning, their current project and their booked hours up to date. The **resume builder** keeps a master resume and makes a copy tailored to each requirement: the role's skills go first, the most relevant achievements move up, and a keyword check shows what the job description asks for that the resume doesn't yet say. Download as PDF or Word.
- **Sales** posts a requirement. Every registered profile is scored against it, the list is ranked, and the top 3 are notified automatically ("Hey John, you might want to check this"). Sales shortlists people, sends tailored notes, and invites them to group or one-to-one interviews. Reschedules reach everyone instantly.
- **Dashboards** show interviews scheduled, appeared and selected, trends over time, demand and supply per tech stack, and which clients hire the most.

Two themes: **55** (in-house, from the FiftyFive Design System) and **Industry** (Apple-style). Switch in the header.

| Layer | Tech | Demo hosting |
|---|---|---|
| Web | Angular 22 (standalone components, signals), SCSS design tokens | Vercel |
| API | .NET 10 minimal APIs, EF Core + Npgsql, SignalR, PdfPig/OpenXML resume parsing | Render (Docker) |
| Database | PostgreSQL (SQL migrations in `database/`) | Supabase |
| Auth | Supabase Auth (email/password, Microsoft) + demo accounts | Supabase |
| Files | Supabase Storage (`resumes` bucket) | Supabase |

## Repository map

```
backend/            .NET 10 API (TalentPool.Api) and xUnit tests (TalentPool.Tests)
frontend/           Angular app
database/           SQL migrations (source of truth) and demo seed
design/             Interactive design prototype (reference for UI work)
docs/               Product, architecture, design, matching, API and deployment docs
.claude/agents/     Specialist subagents for Claude Code
.github/            CI, deploy workflow, Copilot instructions
CLAUDE.md           Instructions for Claude Code
AGENTS.md           Instructions for any AI coding agent (Copilot, Cursor, Codex, Gemini…)
```

## Run it locally (about 5 minutes)

Prerequisites: Docker Desktop, .NET 10 SDK, Node 22.22+ or 24.

```bash
# 1. database + API (demo data, demo sign-in on)
docker compose up -d            # API: http://localhost:5080/swagger

# 2. web
cd frontend
npm install
npm start                       # http://localhost:4200
```

Sign in with a demo account on the sign-in page (John Carter is a candidate, Paul Bennett is Sales). With the API, demo accounts need `Auth:DemoMode=true`; turn it off for real use.

**Front end only (no Docker, no .NET):** run just step 2. In development, when the API doesn't answer, the app switches to local data (a production build with `NG_API_URL` never does; it waits for the server): the same demo people, requirements and interview history, kept in your browser. Everything works (profiles, resumes, ranking, notes, shortlists, invites, reschedules, dashboards, creating accounts), and changes show live in other tabs of the same browser. Sign in as Sales in one browser and as a candidate in another (or a private window) to watch notifications arrive. The account menu shows "Data saved in this browser" and has **Reset demo data**.

All demo accounts use the password **`Test@1234`** in browser-data mode (the sign-in page shows one-click buttons for each). Each account sees only its own area: Sales and admin land on the Sales dashboard, candidates on their own overview. Sign out to switch.

| Account | Role | Where they are in the story |
|---|---|---|
| `paul.bennett@demo.55` | Sales | Owns the .NET + Angular role (round 2 pending) and the new AI data role |
| `emma.clarke@demo.55` | Sales | Owns the React role: interview tomorrow, one candidate asked to move it |
| `sarah.mitchell@demo.55` | Admin | Sales area plus **Admin** in the account menu |
| `john.carter@demo.55` | Candidate | Selected for the .NET + Angular role, waiting to be allocated |
| `james.wilson@demo.55` | Candidate | Through to round 2 of the same role, interview in 2 days |
| `sophie.taylor@demo.55` | Candidate | Interested in the React role; Emma built her resume; interview tomorrow |
| `chloe.adams@demo.55` | Candidate | Not on a project for 41 days; asked to reschedule the React interview |
| `daniel.harris@demo.55` | Candidate | On a project ending in 12 days; just notified about the AI data role |

The full story is in [docs/DEMO-DATA.md](docs/DEMO-DATA.md). To see the app at company size (300 people, 120 available), run `database/seed/scale_seed.sql`, or in browser mode sign in as Sales and use **Account → Data and exports → Add 300**.

Azure hosting: [docs/AZURE.md](docs/AZURE.md) and `infra/azure/`.

Browser data belongs to one browser: an account created in Chrome doesn't exist in Edge or on another computer. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#local-data-mode).

Prefer running the API from VS Code? `docker compose up -d db`, then use the **Full stack** launch configuration (F5). Tests: `dotnet test backend/TalentPool.sln`.

## Deploy the demo

Supabase (database, auth, storage), then Render (API), then Vercel (web). Step by step: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## How matching works

`score = must-have skills × 50 + nice-to-have × 10 + experience × 15 + free bandwidth × 25`, with part credit for skills someone is learning. Full explanation with a worked example: [docs/MATCHING.md](docs/MATCHING.md).

## Docs

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Design system and themes](docs/DESIGN.md)
- [Matching and ranking](docs/MATCHING.md)
- [Data model](docs/DATA-MODEL.md)
- [API reference](docs/API.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Skills taxonomy](docs/SKILL-TAXONOMY.md)
- [Decisions](docs/DECISIONS.md)
- [Roadmap](docs/ROADMAP.md)
