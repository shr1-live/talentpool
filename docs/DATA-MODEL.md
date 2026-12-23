# Data model

PostgreSQL. Source of truth: `database/migrations/`. Every table, view and function lives in the **`talentpool` schema** (so the app can share a Supabase project); the API sets it as EF Core's default schema. Statuses are `text` with `check` constraints.

```
skill_categories 1─* skills
profiles 1─* profile_skills *─1 skills            (kind: has | learning)
clients 1─* requirements 1─* requirement_skills *─1 skills   (kind: must | nice, source: manual | jd)
requirements 1─* match_scores *─1 profiles         (cached ranking)
requirements 1─* interests *─1 profiles            ("I'm interested")
requirements 1─* shortlists *─1 profiles
requirements 1─* interviews 1─* interview_participants *─1 profiles
profiles 1─* notifications                         (recipient; sender_id → profiles)
requirements 1─* activity_log
```

## Tables

| Table | Key columns | Notes |
|---|---|---|
| `skill_categories` | slug, name, sort_order | Frontend, Backend: .NET, Backend: Java, JavaScript / MERN, Data Engineering, Data Science & AI, Databases, Cloud, DevOps & Platform, Testing & QA, Mobile, Practices, Other |
| `skills` | slug, name, category_id, aliases[] | 94 seeded. `aliases` (lower-case) drive resume and JD parsing |
| `profiles` | user_id (Supabase auth id), email, full_name, role, title, years_experience, location, current_project, project_role, hours_booked (0–40), project_end_date, available_since, active, last_nudged_at, open_to_work, notify_in_app, notify_email, resume_path, resume_file_name, resume_updated_at, avatar_hue | One row per person, created by the auth trigger on sign-up. `available_since` is set when free hours reach 20+, cleared when booked |
| `profile_skills` | profile_id, skill_id, kind, source | `source = resume` when added by parsing |
| `clients` | name, location | Created on the fly when a requirement names a new client |
| `requirements` | title, short_title, client_id, description, min_experience, hours_needed, start_date, status (open, on_hold, closed), closed_reason (filled, cancelled, no_candidates), closed_at, auto_notify, learning_credit, created_by | |
| `requirement_skills` | requirement_id, skill_id, kind, source | `source = jd` when found in the description |
| `match_scores` | requirement_id, profile_id, total, must_score, nice_score, exp_score, bandwidth_score, rank, computed_at | Replaced whenever a requirement is ranked with default settings |
| `interests` | requirement_id, profile_id | |
| `shortlists` | requirement_id, profile_id, added_by, stage (shortlisted, interview, selected, joined, released), stage_changed_at | The pipeline |
| `interviews` | requirement_id, mode (group, individual), title, starts_at, duration_minutes, status (scheduled, rescheduled, cancelled, completed), previous_starts_at, meeting_url, round, reminded_24h_at, reminded_1h_at, ical_sequence | Individual invites create one row per person |
| `interview_participants` | interview_id, profile_id, attendance (pending, appeared, no_show), outcome (pending, selected, rejected, on_hold, next_round), outcome_reason, tech_rating, comm_rating (1–5), feedback_by, feedback_at, rsvp (pending, accepted, declined, reschedule_requested), rsvp_reason, rsvp_at | Feeds every interview KPI. Ratings and reasons are internal |
| `allocations` | profile_id, requirement_id, project, hours_per_week, start_date, end_date, created_by | Written when a selected person is allocated |
| `availability_alerts` | requirement_id, profile_id, sent_at | At most one "now available" alert per person per requirement per week |
| `resumes` | profile_id, requirement_id (null = master), data (jsonb: headline, summary, skills, experience, projects, education, certifications), updated_by (Sales person, null when the candidate saved), updated_at | Resume builder. One master and one tailored copy per requirement per person |
| `resume_files` | path, content (bytea), content_type, created_at | Uploaded resume files kept in the database when Supabase Storage is not configured (a host disk is wiped on every deploy). Path is saved on the profile as `db:<path>`. Locked down: only the API reads it |
| `data_protection_keys` | id, friendly_name, xml | Signing keys for the 3-minute resume download links, so a link still works after a restart. Locked down |
| `email_outbox` | to_email, subject, html, ics, status, attempts, last_error, sent_at | Queued email; the API's email worker sends it |
| `notifications` | profile_id, type (match, note, invite, reschedule, interest, system, available, reminder, result, rsvp, nudge, closed), title, body, requirement_id, interview_id, sender_id, read_at | |
| `activity_log` | actor_id, requirement_id, message | Shown on the invites page |

## Views

- `v_interview_facts`: one row per interview participant with client and outcome (for reporting tools).
- `v_skill_supply_demand`: per skill, open-requirement demand and candidate supply.

## KPI definitions

| KPI | Definition |
|---|---|
| Registered profiles | `profiles` with role candidate |
| With 32 h+ free | candidates with `hours_booked ≤ 8` |
| Interviews scheduled | participant rows on non-cancelled interviews starting in the period (up to 60 days ahead) |
| Interviews appeared | participants with attendance `appeared` whose interview has started |
| Show rate | appeared ÷ past participants |
| Selected | participants with outcome `selected` |
| Selection rate | selected ÷ appeared |
| Avg time to shortlist | average of `shortlists.created_at − requirements.created_at` in the period |
| Demand (tech) | open requirements with the skill as a must-have |
| Supply (tech) | candidates who have the skill |

## resource_requests and resource_request_links (0010)

`resource_requests`: Sales asks a lead whether a candidate is free. `profile_id`, `requirement_id` (null = general), `requested_by`, `approver_id` (null = any manager), `hours_per_week`, `start_date`, `note`, `status` (pending, approved, declined, cancelled), `decision_note`, `decided_by`, `decided_via` (app, email, teams, mobile), `decided_at`, `reminded_at`. Only one pending request per person and requirement.

`resource_request_links`: one secret token per lead per request for the one-tap page. Expires after 14 days and stops working once the request is answered.

`notifications.type` adds `approval`.

## projects, profiles.manager_id, profiles.project_id (0014)

`projects`: `name` (unique, case-insensitive), `client_name`, `manager_id` (owner), `status` (active, closed). `profiles.manager_id` is who a person reports to; `profiles.project_id` is the project they are on, and `current_project` keeps its name. The migration turns existing free-text projects into rows and links people to them.

## Migration record and guardrails (0016)

- `schema_migrations`: which files ran. `database/migrate.sh` applies each file once, in its own transaction. Never paste old migrations again by hand.
- `profiles.requested_role`: `sales` or `manager` asked for at sign-up, null once an admin has answered.
- Every "who did this" column (`created_by`, `sender_id`, `actor_id`, `feedback_by`...) becomes null when that person is deleted; the history stays.
- `demo_seed.sql` replaces rows marked `is_demo` only.
