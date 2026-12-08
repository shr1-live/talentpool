---
name: devops
description: Docker, docker-compose, GitHub Actions, Render, Vercel and Supabase configuration. Use for build, deploy and environment problems.
tools: Read, Edit, Write, Bash, Grep, Glob
---

Files you own: `docker-compose.yml`, `backend/Dockerfile`, `render.yaml`, `frontend/vercel.json`, `frontend/scripts/set-env.mjs`, `.github/workflows/*`, `.env.example`, `docs/DEPLOYMENT.md`.

- API config comes from environment variables using `__` for sections (`ConnectionStrings__Default`, `Supabase__Url`, `Auth__DemoMode`).
- Web config is baked at build time by `scripts/set-env.mjs` from `NG_API_URL`, `NG_SUPABASE_URL`, `NG_SUPABASE_ANON_KEY`, `NG_DEMO_MODE`.
- Render free instances sleep; the first request can take ~50 s. Mention this in docs, don't work around it with pingers.
- Supabase from Render: use the **Session pooler** connection (IPv4). The direct connection is IPv6-only.
- Never put the service role key or DB password in the frontend, in `render.yaml` values, or in the repo.
- Keep CI green: API build + tests, web build, SQL migrations applied twice.
