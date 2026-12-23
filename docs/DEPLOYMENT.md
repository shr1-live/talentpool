# Deploying the demo: Supabase + Render + Vercel

About 20 minutes. All three have free tiers. Order: Supabase, then Render, then Vercel, then back to Supabase for the redirect URL.

## 1. Supabase (database, auth, storage)

1. Create a project at supabase.com (region near your users, e.g. Mumbai `ap-south-1`), or reuse an existing one: see **Sharing a project with another app** below. Save the database password.
2. **SQL Editor** → **New query** → paste all of `database/supabase/setup.sql` → **Run**. It creates every table in the `talentpool` schema, the sign-up hook, row-level security, the `talentpool-resumes` bucket, the skills list and the demo data, and ends by showing `18 | 94 | 8` (tables, skills, people). Running it again is safe: tables are kept and the demo data is replaced. (It is built from `database/migrations/*.sql` and `database/seed/demo_seed.sql` by `database/build-supabase-setup.sh`.)
3. **Project Settings → API** (or **API Keys**): copy the **Project URL**, the **anon / publishable key** (goes to the web app) and the **service_role / secret key** (goes to the API only).
4. **Connect** (top bar) → **Session pooler** → copy the connection details. Render needs IPv4, which the pooler provides; the direct connection is IPv6. Convert it to an Npgsql string:
   ```
   Host=aws-0-ap-south-1.pooler.supabase.com;Port=5432;Database=postgres;Username=postgres.<project-ref>;Password=<db-password>;SSL Mode=Require;Trust Server Certificate=true
   ```
5. **Authentication → Sign In / Providers → Email**: in a project of its own, you can turn off "Confirm email" for a quick demo. In a shared project, leave it as it is (it applies to every app); TalentPool then asks new users to confirm their email.
6. Optional: **Authentication → Providers → Azure** to enable "Continue with Microsoft work account" (needs an Entra ID app registration).

### Sharing a project with another app

TalentPool is built to live next to other apps in one Supabase project:

- Everything is in the `talentpool` schema; nothing in `public` is created, changed or deleted. The demo data script only clears TalentPool tables.
- The sign-up hook is `talentpool_on_auth_user_created`. It only acts on sign-ups from the TalentPool app (`app: talentpool` in the sign-up metadata), never blocks a sign-up, and leaves other hooks alone.
- Resumes go to their own private bucket, `talentpool-resumes`.
- The `talentpool` schema is not exposed to the Data API, and the `anon` and `authenticated` roles have no access to it.

Things that are shared by every app in the project, so don't change them for TalentPool: the **Site URL**, the "Confirm email" setting and email templates. Only **add** the TalentPool web address to **Redirect URLs**.

Users are shared too: one person can sign in to both apps with the same email. To remove TalentPool from the project later: `drop schema talentpool cascade; drop trigger if exists talentpool_on_auth_user_created on auth.users;` and delete the `talentpool-resumes` bucket.

JWT signing: new Supabase projects sign tokens with asymmetric keys, which the API fetches from `/auth/v1/.well-known/jwks.json`. Leave `Supabase__JwtSecret` empty. Older projects using the legacy HS256 secret can set it instead.

## 2. Render (the .NET API)

1. Push this repo to GitHub.
2. Render → **New → Blueprint** → pick the repo. Render reads `render.yaml` and creates `talentpool-api` (Docker).
3. Fill the secret values when asked:
   - `ConnectionStrings__Default`: the Npgsql string from step 1.4
   - `Supabase__Url`: the Project URL
   - `Supabase__ServiceRoleKey`: the service role key
   - leave `Supabase__JwtSecret` empty unless your project uses the legacy secret
4. Deploy. Open `https://<your-api>.onrender.com/health` and check that `"database": true`. Swagger: `/swagger`.

5. Optional, email and Teams. With `Email__Provider=log` emails are only written to the log. To send them set `Email__Provider=smtp` and:
   - **Microsoft 365**: `Email__SmtpHost=smtp.office365.com`, port 587, a licensed mailbox (or shared mailbox with SMTP AUTH enabled) as `Email__SmtpUser`/`Email__SmtpPassword`, and `Email__From` set to that mailbox.
   - **SendGrid**: `Email__SmtpHost=smtp.sendgrid.net`, port 587, user `apikey`, password = your API key, `Email__From` a verified sender.
   Invites and reschedules carry an `.ics` file, so they land in Outlook calendars. For Teams alerts, add an **Incoming Webhook** (or a Workflows "post to channel when a webhook request is received") to the Sales channel and paste its URL into `Teams__WebhookUrl`.

6. Optional, AI help in the resume builder. Set `Ai__Provider=anthropic` with `Ai__ApiKey` (Claude), or `Ai__Provider=azure` with `Ai__Endpoint`, `Ai__Deployment` and `Ai__ApiKey` (Azure OpenAI). Resume text and the job description are sent to that provider when someone presses an AI button. Without it the builder uses the rule-based keyword check only.

7. Optional, Microsoft 365. In Entra ID register an app, add the **application** permission `Calendars.ReadWrite`, grant admin consent, and create a client secret. Ideally restrict it to one mailbox with an application access policy. Set `Microsoft__TenantId`, `Microsoft__ClientId`, `Microsoft__ClientSecret` and `Microsoft__OrganizerEmail` (for example `talentpool@company.com`). Interviews are then created as Outlook events from that mailbox with a Teams meeting link; rescheduling and cancelling update the same event. Without it, invites go out by email with an `.ics` file.
8. Optional, error monitoring. API errors and browser crashes are written to the API log (Render → Logs). To also send browser errors to Sentry, set `NG_SENTRY_DSN` on Vercel.
9. Microsoft sign-in for users: in Supabase → Authentication → Providers, enable **Azure** with the same or a separate Entra app (redirect URL from Supabase). The **Continue with Microsoft** button appears when Supabase keys are set.

Free Render services sleep after 15 minutes idle; the first request then takes up to about a minute. Upgrade to a paid instance for real use.

## 3. Vercel (the Angular app)

1. Vercel → **Add New → Project** → import the repo. Set **Root Directory** to `frontend`. Vercel uses `frontend/vercel.json` (build `npm run build`, output `dist/talentpool-web/browser`, SPA rewrites).
2. **Environment Variables**:
   - `NG_API_URL` = `https://<your-api>.onrender.com`
   - `NG_SUPABASE_URL` = Project URL
   - `NG_SUPABASE_ANON_KEY` = anon / publishable key
   - `NG_DEMO_MODE` = `true` (shows one-click demo accounts)
3. Deploy. `scripts/set-env.mjs` writes these into the build.

## 4. Finish wiring

- Supabase → **Authentication → URL Configuration**: add your Vercel URL to **Redirect URLs** (needed for Microsoft sign-in and password reset links). Set **Site URL** to it only if the project is TalentPool's alone.
- Render `Cors__Origins` already allows `*.vercel.app`. If you use a custom domain, add it (comma-separated).

## 5. Check it works

1. Open the Vercel URL → sign in as **Paul Bennett** (demo) → Dashboard shows KPIs and charts.
2. Requirements → post one (e.g. must have `Angular, .NET Core`) → you land on Ranked profiles; the top 3 are marked Notified.
3. Switch the header to **Candidate** (signs in as John) → the bell shows the new match → Opportunities shows "Hey John, you might want to check this".
4. Back to Sales → Shortlist and invites → change the time → **Reschedule and notify** → John's Interviews page updates with "Rescheduled, was …".
5. Create a real account on the sign-in page → it appears in the Talent pool.

## Going to production

- Set `Auth__DemoMode=false` on Render and `NG_DEMO_MODE=false` on Vercel.
- Turn email confirmation back on in Supabase.
- Replace `LoggingEmailSender` with a real provider (ROADMAP).
- Use a paid Render instance (no sleeping) and Supabase backups.
- The `Deploy` GitHub workflow can apply new migrations to Supabase: add the secret `SUPABASE_DB_URL` and the variable `RUN_DB_MIGRATIONS=true`.

## Releasing the guardrails version (migration 0016)

Order matters: the new API reads `profiles.requested_role`, so **the database goes first**.

1. Back up the database (Supabase > Database > Backups, or `pg_dump`).
2. Run the migrations once with a baseline. In GitHub: Actions > Deploy > Run workflow > baseline `0015` (needs the variable `RUN_DB_MIGRATIONS=true` and the secret `SUPABASE_DB_URL`). By hand: `DATABASE_URL=... BASELINE=0015 database/migrate.sh`. Use the last migration your live database really has. Later releases need no baseline.
3. Render > Environment: set `Cors__Origins` to your exact web address and `Swagger__Enabled` to `false`. Then deploy the API.
4. Vercel: check `NG_API_URL` is set, remove `NG_DATA_SOURCE` if it is `auto`, choose Node 24, deploy.
5. Check for real people hidden as demo by earlier deploys: `select full_name, email from talentpool.profiles where is_demo and email not like '%@demo.55' and email not like '%@scale.55';` Set `is_demo = false` for those that are real.

## Before real users

- `drop trigger if exists talentpool_autoconfirm on auth.users;` Until then sign-ups are accepted without proving the email address.
- `Auth__DemoMode=false` and `NG_DEMO_MODE=false`.
- SMTP (`Email__*`), `Supabase__ServiceRoleKey`, and an uptime check on `/health/ready`.

