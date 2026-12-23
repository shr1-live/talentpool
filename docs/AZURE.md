# Running TalentPool on Azure

**Short answer:** the app is Azure-ready today for hosting (API in a container, web app as static files, logs in
Application Insights). Data, sign-in and resume files can stay on Supabase, which works from Azure unchanged.
Moving those three to Azure-native services is a planned, separate step (phase 2 below).

## Phase 1: host on Azure (ready now)

| Piece | Azure service | Status |
|---|---|---|
| .NET 10 API | **Azure Container Apps** (the existing `backend/Dockerfile`, `/health` probes) | Ready: `infra/azure/main.bicep` |
| Angular web app | **Azure Static Web Apps** (SPA fallback and security headers in `frontend/staticwebapp.config.json`) | Ready |
| Logs, API errors, browser errors | **Log Analytics + Application Insights** (API errors and `/api/client-errors` go to the container log) | Ready |
| Secrets | Container App secrets (move to **Key Vault** references when IT wants central rotation) | Ready |
| Database, sign-in, resume files | **Supabase** (same project as today) | Unchanged |
| Email | Microsoft 365 SMTP or **Azure Communication Services** SMTP | Ready (any SMTP) |
| Outlook events and Teams links | Microsoft Graph (`Microsoft__*` settings) | Ready |
| CI/CD | GitHub Actions: `infra/azure/github-actions-azure.yml` (copy into `.github/workflows/`) | Ready |

### Steps
1. `az group create -n rg-talentpool -l centralindia`
2. Edit `infra/azure/main.parameters.json` (image, web address). Pass secrets on the command line or from Key Vault, never in the file.
3. `az deployment group create -g rg-talentpool -f infra/azure/main.bicep -p infra/azure/main.parameters.json -p databaseConnectionString=… supabaseServiceRoleKey=…`
4. Custom domains: `talentpool.<company domain>` on the Static Web App, `api.talentpool.<company domain>` on the Container App. Both give free managed certificates.
5. Set the GitHub secrets listed at the top of the workflow file; every push to `main` then deploys both parts.

### Size and cost (300 users, 120 available)
- Container App: 0.5 vCPU / 1 GB, one always-on replica. Ranking 300 people takes milliseconds; the database queries for the pool and ranking measured under 2 ms with the indexes in `0008_scale_indexes.sql`.
- Static Web Apps Standard (custom domain + private auth options), Log Analytics pay-as-you-go.
- Roughly **US$ 25–40 / month** with Supabase kept; add about US$ 15–25 for Azure PostgreSQL Burstable B1ms.

## Phase 2: fully Azure-native (plan)

| Step | Change | Effort |
|---|---|---|
| 1. Database | Azure Database for PostgreSQL Flexible Server (`usePostgresFlexible=true` in the Bicep). Run migrations 0001 and 0003–0008; replace 0002 (Supabase auth trigger and storage bucket) with a small Azure version. | 1 day |
| 2. Sign-in | **Microsoft Entra ID** (company accounts only, MFA and conditional access from IT). Frontend: MSAL for Angular. API: `AddMicrosoftIdentityWebApi`; profiles created on first sign-in from the token's email and name. Supabase Auth removed. | 2–3 days |
| 3. Resume files | **Azure Blob Storage** with private container and short-lived SAS links, replacing the Supabase Storage calls in `ResumeService`. Managed identity, no keys in config. | 1 day |
| 4. Live updates at more than one replica | **Azure SignalR Service** (`AddAzureSignalR()`), so several API replicas share live notifications. | ½ day |
| 5. Background jobs | Move reminders, email and weekly summary to a **Container Apps Job** on a schedule, so the API can scale out freely. | 1 day |
| 6. Secrets | **Key Vault** with managed identity for all secrets. | ½ day |
| 7. Private network (optional) | VNet integration, private endpoints for PostgreSQL and Blob, Front Door with WAF in front of both apps. | 1–2 days |

Total phase 2: about **1.5–2 weeks** including testing. None of it changes how people use the app.

## Scale notes (already in the code)
- Ranking stores results only when a profile or the requirement changed, so many Sales people opening the ranked list don't rewrite the cache each time.
- The ranked list returns all matches but shows 20 at a time; the talent pool shows 25 rows a page.
- JSON and CSV responses are compressed; rate limits protect AI calls and sign-in helpers.
- `database/seed/scale_seed.sql` (or **Account → Data → Add 300** in browser mode) loads 300 people, 120 available, to try it at company size.
