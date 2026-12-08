# TalentPool web (Angular 18)

```bash
npm install
npm start          # http://localhost:4200, talks to http://localhost:5080
npm run build      # production build; reads NG_* environment variables via scripts/set-env.mjs
```

| Variable | Purpose |
|---|---|
| `NG_API_URL` | API base URL |
| `NG_SUPABASE_URL`, `NG_SUPABASE_ANON_KEY` | Enables email/password and Microsoft sign-in |
| `NG_DEMO_MODE` | Shows one-click demo accounts on the sign-in page |
| `NG_DATA_SOURCE` | `auto` (default): use the API when `/health` answers, otherwise data saved in the browser. `api` or `local` to force one |

Without the API running, `npm start` still gives a fully working app on local data (`src/app/core/local/`). After changing `database/migrations/0003_seed_skills.sql`, run `node scripts/gen-skills.mjs` to refresh the browser's skill list.

Local values live in `src/environments/environment.ts`. Structure and rules: `AGENTS.md` and `.claude/agents/frontend-angular.md`. Themes and components: `docs/DESIGN.md`.
