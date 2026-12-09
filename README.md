# 55 TalentPool

A web portal that matches people to client requirements.

- **Candidates** register once, upload a resume, and keep their skills, the tech they're learning, their current project and their booked hours up to date. The **resume builder** keeps a master resume and makes a copy tailored to each requirement: the role's skills go first, the most relevant achievements move up, and a keyword check shows what the job description asks for that the resume doesn't yet say. Download as PDF or Word.
- **Sales** posts a requirement. Every registered profile is scored against it, the list is ranked, and the top 3 are notified automatically ("Hey John, you might want to check this"). Sales shortlists people, sends tailored notes, and invites them to group or one-to-one interviews. Reschedules reach everyone instantly.
- **Dashboards** show interviews scheduled, appeared and selected, trends over time, demand and supply per tech stack, and which clients hire the most.

Two themes: **55** (in-house, from the FiftyFive Design System) and **Industry** (Apple-style). Switch in the header.

| Layer | Tech | Demo hosting |
|---|---|---|
| Web | Angular 18 (standalone components, signals), SCSS design tokens | Vercel |
| API | .NET 8 minimal APIs, EF Core + Npgsql, SignalR, PdfPig/OpenXML resume parsing | Render (Docker) |
| Database | PostgreSQL (SQL migrations in `database/`) | Supabase |
| Auth | Supabase Auth (email/password, Microsoft) + demo accounts | Supabase |
| Files | Supabase Storage (`resumes` bucket) | Supabase |

## Repository map

```
backend/            .NET 8 API (TalentPool.Api) and xUnit tests (TalentPool.Tests)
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

Prerequisites: Docker Desktop, .NET 8 SDK, Node 20+.

```bash
# 1. database + API (demo data, demo sign-in on)
docker compose up -d            # API: http://localhost:5080/swagger

# 2. web
cd frontend
npm install
npm start                       # http://localhost:4200
```

Sign in with a demo account on the sign-in page (John Carter is a candidate, Paul Bennett is Sales). No password is needed in demo mode.

**Front end only (no Docker, no .NET):** run just step 2. When the API doesn't answer, the app switches to local data: the same demo people, requirements and interview history, kept in your browser. Everything works (profiles, resumes, ranking, notes, shortlists, invites, reschedules, dashboards, creating accounts), and changes show live in other tabs of the same browser. Open Sales in one tab and Candidate in another to watch notifications arrive. The account menu shows "Data saved in this browser" and has **Reset demo data**.

| Sign in with (browser data) | Password | Role |
|---|---|---|
| `test.candidate@talentpool.local` | `Test@1234` | Candidate |
| `test.sales@talentpool.local` | `Test@1234` | Sales |
| `test.admin@talentpool.local` | `Test@1234` | Admin (Sales pages plus **Admin** in the account menu) |
| Any `@demo.55` demo account, e.g. `john.carter@demo.55`, `paul.bennett@demo.55`, `sarah.mitchell@demo.55` (admin) | any | as listed |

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
