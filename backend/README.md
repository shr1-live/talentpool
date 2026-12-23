# TalentPool API (.NET 10)

```bash
docker compose up -d db                                 # Postgres with schema and demo data
dotnet run --project src/TalentPool.Api                # http://localhost:5080/swagger
dotnet test                                             # matching and skill-parsing tests
```

Configuration (appsettings.json, or environment variables with `__`):

| Key | Purpose |
|---|---|
| `ConnectionStrings:Default` | Npgsql connection string |
| `Supabase:Url` | Project URL; enables JWT validation via the project's JWKS |
| `Supabase:JwtSecret` | Optional legacy HS256 secret |
| `Supabase:ServiceRoleKey` | Server-side key for resume storage (without it, resumes go to `./uploads` in development) |
| `Auth:DemoMode` | Allows `X-Demo-Email` sign-in. Development only |
| `Cors:Origins` | Comma-separated origins; `*.vercel.app` style wildcards allowed |
| `Matching:*` | Weights and auto-notify rules (docs/MATCHING.md) |

`TalentPool.http` has ready-made requests. Architecture: `docs/ARCHITECTURE.md`. Endpoints: `docs/API.md`.
