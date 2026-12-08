# Copilot instructions

Follow `AGENTS.md` at the repository root: commands, ground rules, code style and definition of done.

Key points:
- Schema changes go in a new numbered file in `database/migrations/`. No EF migrations.
- `backend/src/TalentPool.Api/Contracts/Dtos.cs` and `frontend/src/app/core/models.ts` must stay in sync.
- Scoring lives only in `Matching/MatchingEngine.cs`, with tests in `backend/tests/TalentPool.Tests`.
- Styles use CSS variables from `frontend/src/styles.scss`; both themes (`ff55`, `industry`) must work.
- Angular: standalone components, OnPush, signals, `inject()`, `@if`/`@for`.
- C#: minimal APIs, async with `CancellationToken`, `AsNoTracking()` for reads, UTC times.
