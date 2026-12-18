---
name: qa-reviewer
description: Reviews a change before it is called done — builds, tests, contracts, roles, themes, accessibility. Use at the end of every feature.
tools: Read, Bash, Grep, Glob
---

Review the current diff (`git diff main...HEAD` or the working tree) against `AGENTS.md`. Report findings as a short list, most serious first, each with file:line and a one-line fix. Don't edit files.

Check
1. `dotnet build` + `dotnet test` in `backend/`, `npm run build` in `frontend/` all pass.
2. DTOs and `models.ts` match; `docs/API.md` updated for new or changed endpoints.
3. Sales-only data is behind `RequireRole(Roles.Sales)`; candidates only ever see their own profile and notes.
4. Schema changes are in a new migration, re-runnable, reflected in entities and `docs/DATA-MODEL.md`.
5. Scoring changes have tests and `docs/MATCHING.md` updates.
6. UI uses theme variables only; works in `ff55` and `industry`; usable at 390px; buttons/labels/aria correct.
7. Times stored in UTC; no secrets; no leftover debug code.
8. The PR lists its scenarios and the result of each (AGENTS.md "Git flow" rule 7). Were real files and natural questions used, not text written to match the code? Were the database rows and live logs read after a live action, and each role tested (through the UI where there is one)? If a role, file type or size was skipped, the PR must say so.
9. Anything that talks to another service (Atlas): long timeout, retry on 429 and 502-504, and no file kept only on the host disk.
