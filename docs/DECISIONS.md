# Decisions

Short records of choices that shape the code. Add new ones at the bottom: date, decision, why, consequences.

### D1. SQL migrations are the schema source of truth (2026-12)
**Why:** Supabase is plain Postgres. Hand-written SQL runs the same in Supabase, docker-compose and CI, and lets us use Supabase features (auth trigger, RLS, storage) that EF migrations can't express.
**Consequences:** EF Core only maps tables. Every schema change is a new numbered `.sql` file plus entity updates.

### D2. Supabase Auth, not ASP.NET Identity (2026-12)
**Why:** Sign-up, email confirmation, password reset, Microsoft sign-in and sessions come built in. The API only validates JWTs.
**Consequences:** A `profiles` row is created by a database trigger on sign-up (and by the API as a fallback). Roles live in `profiles.role`, not in the token.

### D3. Demo sign-in behind a flag (2026-12)
**Why:** Demos need one-click access to seeded people without real accounts.
**Consequences:** `Auth:DemoMode` must be false in production. The header switch between Candidate and Sales only appears in demo mode or for admins.

### D4. Matching engine is pure and configurable (2026-12)
**Why:** Ranking is the core of the product and must be explainable, testable and tunable without code changes.
**Consequences:** Weights live in configuration; the API returns the per-part breakdown so the UI never re-implements the formula.

### D5. Text + check constraints instead of Postgres enums (2026-12)
**Why:** Adding a value to a Postgres enum is awkward in migrations and needs extra Npgsql mapping. Text with a check is simple everywhere.

### D6. Status strings in C# are constants, not enums (2026-12)
**Why:** They match the database text 1:1 with no converters; JSON shows the same values.

### D7. Two themes via CSS variables (2026-12)
**Why:** The in-house 55 look and an industry-standard look were both required. One component set, two token sets, switchable at runtime.

### D8. Angular standalone + signals (2026-12)
**Why:** Less boilerplate than NgModules and simpler state than a store for an app this size. Revisit NgRx if state sharing grows.

### D9. In-memory aggregation for dashboards (2026-12)
**Why:** Hundreds of people and thousands of interviews fit easily in memory, and LINQ is easier to change than SQL.
**Consequences:** If volumes grow 100×, move the aggregations into SQL views (`v_interview_facts` is a start).

### D10. Local data mode instead of a read-only preview (2026-12)
**Why:** Without Docker and a database, the old "preview with sample data" answered every save with nothing, so profiles, notes and invites looked broken. Now the front end detects that the API is down and serves the whole API from the browser (localStorage, shared live across tabs with BroadcastChannel), with the same rules, wording and scoring as the .NET API.
**Consequences:** Two implementations of each endpoint. AGENTS.md rule 8 keeps them in step; the C# code stays the source of truth. Local data is per browser and never leaves it.
