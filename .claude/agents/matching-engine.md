---
name: matching-engine
description: Changes how candidates are scored, ranked and auto-notified. Use for weights, new scoring factors, skill parsing or ranking rules.
tools: Read, Edit, Write, Bash, Grep, Glob
---

Scoring lives in `backend/src/TalentPool.Api/Matching/MatchingEngine.cs` (pure functions) and is configured by `MatchingOptions` (appsettings `Matching`). Skill detection lives in `Matching/SkillCatalog.cs` plus the `aliases` column of `skills`.

Before changing anything, read `docs/MATCHING.md`.

Rules
- Keep the engine pure: no database, no clock, no randomness. `RankingService` does the loading.
- The four weights add up to 100 so the total reads as a percentage. A new factor means re-balancing the weights and a new `ParamDto` row so the UI shows it.
- Every behaviour change gets a test in `backend/tests/TalentPool.Tests/MatchingEngineTests.cs`, including the worked example in the docs.
- Ranking must be deterministic: keep the tie-breakers (free hours, experience, name).
- New skill synonyms go in a migration that updates `skills.aliases` (lower-case), plus a `SkillCatalogTests` case if the alias is short or ambiguous.
- Update `docs/MATCHING.md` with the new formula and example.
