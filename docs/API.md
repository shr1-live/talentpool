# API reference

Base URL: `http://localhost:5080` locally, your Render URL in the demo. Swagger UI at `/swagger` when `Swagger:Enabled` is true. JSON is camelCase. Errors are `{ "error": "…" }` or a validation problem `{ "errors": { "field": ["…"] } }`.

**Auth.** Send `Authorization: Bearer <Supabase access token>`. In demo mode you can send `X-Demo-Email: john.carter@demo.55` instead. SignalR uses `?access_token=` or `?demo_email=`.

## Public

| Method | Path | Returns |
|---|---|---|
| GET | `/health` | `{ status, database, demoMode }` |
| GET | `/api/skills` | `SkillDto[]` taxonomy |
| GET | `/api/demo/accounts` | seeded people (404 unless demo mode) |

## Signed-in person (`/api/me`)

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/me` | | `ProfileDto` |
| PUT | `/api/me/profile` | `UpdateProfileRequest` (all fields optional; `skills`/`learning` replace the lists; `projectEndDate` `yyyy-mm-dd`, `""` clears) | `ProfileDto`; freeing up hours checks open requirements and alerts Sales |
| POST | `/api/me/resume` | multipart `file` (PDF, DOCX, TXT ≤ 5 MB) | `ResumeParseResult` (skills found, skills added, years detected, profile) |
| GET | `/api/me/resume-url` | | `{ url }` signed for 10 minutes (Supabase) or 3 minutes (database file) |
| GET | `/api/files/db/{token}` | none (signed link) | The resume file. The token comes from a resume-url call, works for 3 minutes, and cannot be forged. Not rate-limited beyond the general limit. Replies `private, no-store` | 404 if expired or unknown |
| GET | `/api/me/overview` | | `CandidateOverviewDto` |
| GET | `/api/me/opportunities` | | `{ matched: OpportunityDto[], others: OpportunityDto[] }` |
| POST | `/api/me/opportunities/{requirementId}/interest` | | 204; notifies the poster |
| GET | `/api/me/interviews` | | `InterviewDto[]` (one-to-one interviews hide other people; ratings and reasons are never sent to candidates) |
| PUT | `/api/me/interviews/{id}/response` | `{ response: accepted \| declined \| reschedule_requested, reason?: on_leave \| time_clash \| project_deadline \| not_interested }` | 204; tells the organiser (and the Teams channel when not accepted) |
| GET | `/api/me/interviews/{id}/calendar` | | `text/calendar` `.ics` file |
| GET | `/api/me/portfolio` | | `PortfolioDto` (results only) |
| GET | `/api/me/resumes` | | `ResumeListItemDto[]` master first, then tailored copies |
| GET | `/api/me/resumes/master` or `/api/me/resumes/{requirementId}` | | `ResumeDocDto { resume, updatedAt, target, person, master }`; `resume` is null until saved, `target` lists the role's keywords |
| PUT | `/api/me/resumes/master` or `/api/me/resumes/{requirementId}` | `{ data: ResumeData }` (≤ 60 KB) | `{ updatedAt }` |
| DELETE | `/api/me/resumes/{requirementId}` | | 204; removes a tailored copy |
| GET | `/api/me/notifications` | | `NotificationDto[]` latest 50 |
| POST | `/api/me/notifications/read-all` | | 204 |

## Sales (role `sales` or `admin`)

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/api/requirements` | `?status=open \| on_hold \| closed` | `RequirementDto[]` with top score, notified, interviews, shortlist count |
| GET | `/api/requirements/{id}` | | `RequirementDto` |
| POST | `/api/requirements` | `CreateRequirementRequest` | 201 `{ requirement, ranked, notified }`; ranks and auto-notifies |
| PUT | `/api/requirements/{id}` | `CreateRequirementRequest` | `{ requirement, ranked, notified }`; re-ranks, notifies only new top people |
| PUT | `/api/requirements/{id}/status` | `{ status: open \| on_hold }` | 204 |
| POST | `/api/requirements/{id}/close` | `{ reason: filled \| cancelled \| no_candidates }` | `{ released }`; releases the pipeline, cancels upcoming interviews |
| POST | `/api/requirements/{id}/reopen` | | 204 |
| GET | `/api/requirements/{id}/pipeline` | | `PipelineEntryDto[]` with stage, RSVP, last result |
| PUT | `/api/requirements/{id}/pipeline/{profileId}` | `{ stage }` | 204 |
| POST | `/api/requirements/{id}/allocate` | `{ profileId, startDate, hoursPerWeek, endDate? }` | `AllocationDto`; books hours, sets project, releases the others when the role is filled |
| GET | `/api/requirements/{id}/matches` | `?learningCredit=true&hideBooked=false` | `MatchDto[]` ranked, with `params` breakdown |
| POST | `/api/requirements/{id}/notify` | `{ profileIds, message? }` | `{ sent }` tailored note |
| GET | `/api/requirements/{id}/shortlist` | | `PoolEntryDto[]` |
| PUT | `/api/requirements/{id}/shortlist/{profileId}` | | 204 |
| DELETE | `/api/requirements/{id}/shortlist/{profileId}` | | 204 |
| GET | `/api/requirements/{id}/interviews` | | `InterviewDto[]` |
| GET | `/api/requirements/{id}/resumes/{profileId}` | | `ResumeDocDto`; `resume` is null until someone saves a copy, so Sales can draft one |
| PUT | `/api/requirements/{id}/resumes/{profileId}` | `{ data: ResumeData }` | `{ updatedAt }`; Sales builds or edits the tailored copy, the candidate is notified |
| POST | `/api/client-errors` | `{ message, stack, url, release }` | 204; browser error report, rate limited |
| GET | `/api/resume-ai/status` | | `{ enabled }` (false unless `Ai:Provider` is set) |
| POST | `/api/resume-ai/bullet` \| `/summary` \| `/review` | `{ requirementId, resume, text? }` | `{ text }` or `{ score, strengths, gaps, suggestions }`; 503 when AI is off |
| POST | `/api/requirements/{id}/resume-request` | `{ profileId }` | 204; asks the candidate to tailor their resume |
| GET | `/api/interviews/clashes` | `?profileIds=a,b&startsAt=&durationMinutes=&ignoreInterviewId=` | `ClashDto[]` |
| GET | `/api/interviews/feedback-due` | | `FeedbackDueDto[]` past interviews without results |
| POST | `/api/requirements/{id}/interviews` | `{ mode: group \| individual, startsAt, durationMinutes, meetingUrl?, profileIds?, title?, allowClash? }` (defaults to the shortlist) | `InterviewDto[]`; 409 on a clash unless `allowClash`; notifies everyone with an `.ics` |
| PUT | `/api/interviews/{id}/reschedule` | `{ startsAt, reason? }` | `InterviewDto`; notifies and pings live pages |
| PUT | `/api/interviews/{id}/participants/{profileId}` | `{ attendance?, outcome?: selected \| rejected \| on_hold \| next_round, outcomeReason?, techRating?, commRating? }` (1–5) | 204; candidate is told the result only |
| DELETE | `/api/interviews/{id}` | | 204; cancels and notifies |
| GET | `/api/requirements/{id}/activity` | | `ActivityDto[]` |
| GET | `/api/activity` | | latest 30 across requirements |
| GET | `/api/profiles` | `?q=&skill=&minFreeHours=&availableSoon=true` | `PoolEntryDto[]` active people, with no-shows and availability |
| GET | `/api/profiles/{id}/portfolio` | | `PortfolioDto` with ratings and reasons |
| GET | `/api/reports` | `?period=30d \| 90d \| 12m` | `ReportDto` |
| GET | `/api/exports/pool.csv`, `/pipeline.csv`, `/interviews.csv` | `?period=` | CSV (UTF-8 with BOM, opens in Excel) |
| GET | `/api/profiles/{id}/resume-url` | | `{ url }` |
| GET | `/api/clients` | | `ClientDto[]` |
| GET | `/api/dashboard` | `?period=30d \| 90d \| 12m` | `DashboardDto` |
| GET | `/api/dashboard/details` | `?metric=interviews \| upcoming \| attended \| hired \| open \| available&period=` | `DashboardDetailDto`: the rows behind one card (at most 50). `total` always equals the card |

## Admin (role `admin`)

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/api/admin/users` | `?q=` | `AdminUserDto[]` |
| PUT | `/api/admin/users/{id}` | `{ role?, active? }` | 204; turned-off people can't sign in and aren't matched |
| GET | `/api/admin/clients` | | `AdminClientDto[]` |
| PUT | `/api/admin/clients/{id}` | `{ name }` | 204 |
| POST | `/api/admin/clients/{id}/merge` | `{ intoId }` | 204 |
| GET | `/api/admin/skills` | `?q=` | `AdminSkillDto[]` |
| GET | `/api/admin/skill-categories` | | `string[]` |
| PUT | `/api/admin/skills/{id}` | `{ name?, aliases?, category? }` | 204 |
| POST | `/api/admin/skills/{id}/merge` | `{ intoId }` | `{ people, requirements }` |
| POST | `/api/admin/recompute` | | re-ranks all open requirements |

## SignalR `/hubs/notifications`

Server → client messages:
- `notification` (`NotificationDto`): a new notification for this person.
- `changed` (`string` topic, e.g. `interviews`): refetch that data.

Shapes are defined in `backend/src/TalentPool.Api/Contracts/Dtos.cs` and `frontend/src/app/core/models.ts`. Try requests with `backend/TalentPool.http` (VS Code REST Client).

## Resource approvals

Sales asks a team lead to confirm a person is free. Leads answer in one tap from the app, the email, the Teams card or a phone. Approving adds the person to the requirement's shortlist.

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/approvals?box=inbox\|sent\|all&status=` | Sales, manager, admin | Requests with what a lead needs to answer (free hours, current project, interviews ahead) |
| GET | `/api/approvals/summary` | Sales, manager, admin | `{ toDecide, waiting }` for the nav badge |
| GET | `/api/approvals/approvers` | Sales, manager, admin | Leads who can answer |
| POST | `/api/approvals` | Sales, manager, admin | Ask about one or more people. Hours and start date default from the requirement. A second ask for the same person and requirement returns the open one |
| POST | `/api/approvals/{id}/decision` | Manager, admin | `{ decision: approved\|declined, note?, via? }` |
| POST | `/api/approvals/decisions` | Manager, admin | Approve or decline several at once |
| POST | `/api/approvals/{id}/remind` | Sales | Ask again (at most every two hours) |
| DELETE | `/api/approvals/{id}` | Asker or manager | Withdraw an open request |
| GET, POST | `/api/approval-links/{token[,token…]}` | No sign-in | The one-tap page behind email buttons. The token says which lead is answering. Opening it never answers; the POST does |

Requirements: `POST /api/requirements`, `PUT /api/requirements/{id}`, `PUT …/status`, `POST …/close` and `POST …/reopen` are refused for managers (403). Sales posts requirements.

`GET /api/team` now lists every active candidate with project, role, hours booked and free, skills, interviews attended and ahead, next interview and latest approval. `GET /api/profiles` adds `interviewsAppeared`, `upcomingInterviews` and `approval`.

## Reporting lines and projects

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/directory/managers` | Anyone signed in | Managers and team leads to report to, with team size |
| GET | `/api/directory/projects` | Anyone signed in | Active projects to pick from |
| PUT | `/api/me/profile` | Anyone | Also takes `managerId`, `projectId` ("" clears) and `newProjectName` (creates the project and picks it) |
| GET, POST | `/api/team/projects` | Manager, admin | All projects with owner, people and hours booked; add one |
| PUT | `/api/team/projects/{id}` | Manager, admin | Rename, change client, owner or status (active, closed) |
| PUT | `/api/team/candidates/{id}` | Manager, admin | Edit a candidate: manager, project, role, hours booked, end date, open to work. The candidate is notified |

## Atlas assistant (`/api/assist`)

Off until `Assist__BaseUrl`, `Assist__TenantId` and `Assist__PrivateKeyPem` are set. Setup and the label scheme: `docs/ASSIST.md`.

| Method | Path | Who | Returns |
|---|---|---|---|
| GET | `/api/assist/token` | Anyone signed in; rate limited (30 a minute per client, `RateLimit:AssistPerMinute`) | `AssistTokenDto` `{ enabled, token, expiresAt, apiUrl }`. A 5 minute RS256 token for the widget. When the assistant is not set up: `{ enabled: false, token: null, expiresAt: null, apiUrl: null }`. Labels are chosen on the server from the person's role; nothing in the request can change them |
| POST | `/api/assist/backfill` | Admin | 202 `{ status: "started" }`. Re-pushes every active person's resume to Atlas in the background (idempotent). 409 when the assistant is not set up, 403 for everyone else |

Resume sync is not an endpoint: uploading a resume, saving a profile, a manager editing a person, and an admin changing a role or turning someone off each push or remove that person's resume documents in the background. A failure never fails the request.

Local data mode answers `GET /api/assist/token` with `enabled: false`, so the app shows no assistant controls.

## Health

`GET /health` says the process is up (hosts restart the app when it fails). `GET /health/ready` answers 503 when the database is unreachable: point uptime monitoring there. Every response carries `X-Request-Id`; the same id is in the logs and in the 500 message.

## Staff access

A role chosen at sign-up is stored as `requestedRole` on the profile and gives no access. `PUT /api/admin/users/{id}` with `role` answers it: the asked-for role grants it, `candidate` declines it.
