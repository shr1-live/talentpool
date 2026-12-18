# CLAUDE.md

Guidance for Claude Code in this repository. **Read `AGENTS.md` first**: its commands, ground rules and definition of done apply here too. This file only adds Claude-specific workflow.

## Start of a session

1. Skim `AGENTS.md`, then the doc for the area you're touching (`docs/MATCHING.md`, `docs/DESIGN.md`, `docs/API.md`, `docs/DATA-MODEL.md`).
2. For UI work, open the matching screen in `design/` (see `design/README.md`) and follow it.
3. If the task touches more than one layer (SQL + API + web), plan the order: migration → entities → DTOs → endpoint → Angular model → service → component.

## Git flow and rules

Follow the "Git flow" and "Testing an integration" sections of `AGENTS.md` (branch per ticket in a worktree from `origin/develop01`, feature to `develop01` to `main`, conflict check before every PR, analyse and test every scenario first, watch long-running work).

## Subagents (`.claude/agents/`)

Use them for focused work; each knows its folder and rules.

| Agent | Use for |
|---|---|
| `backend-dotnet` | Endpoints, services, EF mapping, auth in `backend/` |
| `frontend-angular` | Pages, components, styles in `frontend/` |
| `database` | New migrations, seed data, query performance in `database/` |
| `matching-engine` | Anything that changes how candidates are scored or ranked |
| `devops` | Docker, CI, Render, Vercel, Supabase configuration |
| `code-reviewer` | Read-only review of the diff for bugs, weak tests and contract drift (run before every PR) |
| `security-reviewer` | Read-only review for secrets, roles, data leaks between candidates, uploads (run before every PR) |
| `qa-reviewer` | Reviewing a change against AGENTS.md before you call it done |
| `architect` | Plan and scenario list before a non-trivial change |
| `ux-designer` | Copy, layout and theme checks against `docs/DESIGN.md` |

## Slash commands (`.claude/commands/`)

- `/new-migration <what>`: add the next SQL migration and update entities and docs.
- `/add-endpoint <method> <path> <purpose>`: endpoint + DTO + Angular service method + docs.
- `/check`: run every build and test and report.

## Working style

- Make the change, then run `/check`. Don't report success without a green build.
- Keep diffs small and focused. One feature per branch.
- When unsure about product behaviour, check `docs/PRD.md`; if it isn't covered, ask.
- Don't edit `frontend/src/environments/environment.prod.ts` by hand; `scripts/set-env.mjs` writes it at build time.
