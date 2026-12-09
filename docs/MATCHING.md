# Matching and ranking

How the portal decides who fits a requirement, in what order, and who gets notified.

Code: `backend/src/TalentPool.Api/Matching/MatchingEngine.cs` (pure, unit-tested), configured by the `Matching` section of `appsettings.json`.

## 1. Inputs

**From the candidate's profile**
- Skills they **have** (from their resume and what they typed)
- Skills they are **learning**
- Years of experience
- Hours **booked** per week (0–40), so free hours = 40 − booked
- **Open to new projects** (on/off)

**From the requirement**
- **Must-have** skills
- **Nice-to-have** skills (plus any skill found in the job description text that wasn't listed)
- Minimum years of experience
- Hours per week needed
- Whether learners get part credit (on by default)

Skill names are normalised through the skills taxonomy, so "dotnet", ".NET 8" and "ASP.NET Core" all count as **.NET Core** (see `SKILL-TAXONOMY.md`).

## 2. The score (0–100)

| Part | Weight | How it's worked out |
|---|---|---|
| Must-have skills | 50 | Each must-have skill: has it = 1, learning it = 0.25, neither = 0. Average across the must-haves. |
| Nice-to-have skills | 10 | Same, but learning = 0.5. |
| Experience | 15 | Years ÷ minimum years, capped at 1. |
| Bandwidth | 25 | Free hours ÷ hours needed, capped at 1. |

```
total = must% × 50 + nice% × 10 + experience% × 15 + bandwidth% × 25   (rounded to a whole number)
```

An empty skill list counts as fully met. A requirement with no minimum experience gives full experience points.

## 3. Worked example

Requirement: **Senior Full-Stack Engineer (.NET + Angular)**. Must have Angular, .NET Core and SQL Server; nice to have Azure; 5+ years; 24 hours a week.

| | John | James | Olivia | Michael |
|---|---|---|---|---|
| Must-haves | 3 of 3 → **50** | 3 of 3 → **50** | Angular, SQL Server, learning .NET → (1 + 0.25 + 1) ÷ 3 → **37.5** | .NET, SQL Server, learning Angular → **37.5** |
| Azure (nice) | has → **10** | learning → **5** | – → **0** | has → **10** |
| Experience | 8 ÷ 5 → capped → **15** | 4 ÷ 5 → **12** | 5 ÷ 5 → **15** | 10 ÷ 5 → **15** |
| Bandwidth | 20 free ÷ 24 → **20.8** | 24 ÷ 24 → **25** | 40 ÷ 24 → **25** | 8 ÷ 24 → **8.3** |
| **Total** | **96** | **92** | **78** | **71** |

So the ranking is John, James, Olivia, Michael. The tests in `MatchingEngineTests.cs` check John's 96.

## 4. Ranking order

1. Higher total first.
2. Ties: more free hours first, then more experience, then name (so the order never jumps between page loads).
3. People who switched **off** "Open to new projects" are left out of the ranking entirely. They still see the role on their Opportunities page, without a rank.

Sales can try "what if" from the Ranked profiles page:
- **Count skills people are learning**: off removes all learner credit.
- **Hide fully booked people**: hides anyone with 0 free hours.

## 5. Automatic notifications

When Sales posts a requirement with **Notify the top 3 automatically** on:

- the top **3** (`AutoNotifyTopN`) in the ranking
- with a score of at least **60** (`AutoNotifyMinScore`)
- who haven't already been notified for this requirement

each get an in-app notification ("You might want to check this"), pushed live over SignalR, plus an email if they opted in. Sales can also tick any number of people and send a **tailored note**. That note appears on the candidate's Opportunities card ("Note from Paul Bennett: …").

## 6. Where the score shows up

- **Sales › Ranked profiles**: rank, ring with the total, the four parts with points (for example `20 h free · 20.83/25`), and chips: green = has, purple = learning, amber = gap.
- **Candidate › Opportunities**: their own score and rank, the same chips, and any personal note.
- **Dashboard › Hiring funnel**: "Matched automatically" counts scores of 50 or more on requirements posted in the period.

Scores are cached in `match_scores` each time a requirement is ranked with its default settings. The dashboard uses this cache; pages always recompute live.

## 7. Changing the rules

- Weights and thresholds: edit `Matching` in `appsettings.json` (or `Matching__MustWeight` and similar environment variables on Render). Keep the four weights adding up to 100.
- New factor (for example location or seniority): add it to `MatchingEngine.Score`, re-balance the weights, add a `ParamDto` row in `RankingService.ToDtoAsync` so the UI shows it, write tests, and update this file. The `matching-engine` subagent knows the steps.
- Better skill detection: add aliases to `skills.aliases` in a migration.
