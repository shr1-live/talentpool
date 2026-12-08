# API reference

Base URL: `http://localhost:5080` locally, your Render URL in the demo. Swagger UI at `/swagger` when `Swagger:Enabled` is true. JSON is camelCase. Errors are `{ "error": "…" }` or a validation problem `{ "errors": { "field": ["…"] } }`.

**Auth.** Send `Authorization: Bearer <Supabase access token>`. In demo mode you can send `X-Demo-Email: ankit.sharma@demo.55` instead. SignalR uses `?access_token=` or `?demo_email=`.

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
| PUT | `/api/me/profile` | `UpdateProfileRequest` (all fields optional; `skills`/`learning` replace the lists) | `ProfileDto` |
| POST | `/api/me/resume` | multipart `file` (PDF, DOCX, TXT ≤ 5 MB) | `ResumeParseResult` (skills found, skills added, years detected, profile) |
| GET | `/api/me/resume-url` | | `{ url }` signed for 10 minutes |
| GET | `/api/me/overview` | | `CandidateOverviewDto` |
| GET | `/api/me/opportunities` | | `{ matched: OpportunityDto[], others: OpportunityDto[] }` |
| POST | `/api/me/opportunities/{requirementId}/interest` | | 204; notifies the poster |
| GET | `/api/me/interviews` | | `InterviewDto[]` upcoming (one-to-one interviews hide other people) |
| GET | `/api/me/notifications` | | `NotificationDto[]` latest 50 |
| POST | `/api/me/notifications/read-all` | | 204 |

## Sales (role `sales` or `admin`)

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/api/requirements` | `?status=open` | `RequirementDto[]` with top score, notified, interviews, shortlist count |
| GET | `/api/requirements/{id}` | | `RequirementDto` |
| POST | `/api/requirements` | `CreateRequirementRequest` | 201 `{ requirement, ranked, notified }`; ranks and auto-notifies |
| PUT | `/api/requirements/{id}/status` | `{ status: open \| on_hold \| closed }` | 204 |
| GET | `/api/requirements/{id}/matches` | `?learningCredit=true&hideBooked=false` | `MatchDto[]` ranked, with `params` breakdown |
| POST | `/api/requirements/{id}/notify` | `{ profileIds, message? }` | `{ sent }` tailored note |
| GET | `/api/requirements/{id}/shortlist` | | `PoolEntryDto[]` |
| PUT | `/api/requirements/{id}/shortlist/{profileId}` | | 204 |
| DELETE | `/api/requirements/{id}/shortlist/{profileId}` | | 204 |
| GET | `/api/requirements/{id}/interviews` | | `InterviewDto[]` |
| POST | `/api/requirements/{id}/interviews` | `{ mode: group \| individual, startsAt, durationMinutes, meetingUrl?, profileIds?, title? }` (defaults to the shortlist) | `InterviewDto[]`; notifies everyone |
| PUT | `/api/interviews/{id}/reschedule` | `{ startsAt, reason? }` | `InterviewDto`; notifies and pings live pages |
| PUT | `/api/interviews/{id}/participants/{profileId}` | `{ attendance?, outcome? }` | 204 |
| DELETE | `/api/interviews/{id}` | | 204; cancels and notifies |
| GET | `/api/requirements/{id}/activity` | | `ActivityDto[]` |
| GET | `/api/activity` | | latest 30 across requirements |
| GET | `/api/profiles` | `?q=&skill=&minFreeHours=` | `PoolEntryDto[]` |
| GET | `/api/profiles/{id}/resume-url` | | `{ url }` |
| GET | `/api/clients` | | `ClientDto[]` |
| GET | `/api/dashboard` | `?period=30d \| 90d \| 12m` | `DashboardDto` |
| POST | `/api/admin/recompute` | | re-ranks all open requirements |

## SignalR `/hubs/notifications`

Server → client messages:
- `notification` (`NotificationDto`): a new notification for this person.
- `changed` (`string` topic, e.g. `interviews`): refetch that data.

Shapes are defined in `backend/src/TalentPool.Api/Contracts/Dtos.cs` and `frontend/src/app/core/models.ts`. Try requests with `backend/TalentPool.http` (VS Code REST Client).
