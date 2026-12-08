# Product requirements: 55 TalentPool

## Problem

Sales gets client requirements faster than it can find the right people. Skills live in old resumes and spreadsheets, nobody knows who has free hours, and interview changes get lost in chat.

## Goal

One portal where candidates keep their profile current and Sales can, in minutes, find the best-fitting available people, tell them, and run interviews.

## Users

| Role | Who | Main jobs |
|---|---|---|
| Candidate | Engineers, data people, QA, DevOps, whether on a project or available | Keep skills, learning, project and hours current; react to matched roles; see interviews |
| Sales | Sales leads and account managers | Post requirements; review ranked profiles; notify, shortlist and invite; track outcomes |
| Admin | Delivery or HR lead | Everything Sales can do, plus see both areas |

## Features

### Accounts
- Register with name, work email, password and role (Candidate or Sales). Candidates can enter their main skills at sign-up.
- Sign in with email and password or a Microsoft work account (Supabase Auth). Forgot password by email.
- Sign out from every page.
- Demo mode: one-click sign-in as seeded people, for demos only.
- Theme switch: **55** (in-house) or **Industry** (Apple-style), remembered per browser.

### Candidate
1. **Overview**: profile strength, matches in the last 30 days, interviews appeared, times selected, free hours; next interview; "open to new projects" switch; demand for each of their skills; matches per month; interview history with outcomes.
2. **My profile**: name, title, years, location; skill set (chips with suggestions from the taxonomy); tech they're learning; current project and role; hours booked (0–40 slider) with live free-hours display; resume upload (PDF, DOCX, TXT, up to 5 MB) that adds detected skills and fills in years of experience; notification preferences. Saved changes are visible to Sales immediately.
3. **Opportunities**: "Hey {name}, you might want to check this" cards for requirements they were notified about, with match score, rank, matched skills, gaps, learning credit, hours fit and any personal note from Sales. One click "I'm interested" tells the poster. Other open roles are listed with their score.
4. **Interviews**: upcoming interviews with date, time, length, client, group members (group invites only), meeting link, and a clear "Rescheduled, was …" banner. Live updates list.

### Sales
1. **Dashboard** (30 days / quarter / year):
   - KPIs: registered profiles, people with 32+ free hours, open requirements, interviews scheduled, interviews appeared (show rate), selected (selection rate), average days to shortlist.
   - Highlights: most hired tech stack, client that hired the most, biggest skill gap, show rate.
   - Interview trend (scheduled / appeared / selected per week or month).
   - Hiring funnel: matched, notified, interested, shortlisted, appeared, selected.
   - Tech stack table: demand vs supply, interviews, selections, status (most hired, short supply, balanced, oversupplied).
   - Clients table sorted by selections, with conversion and top stack.
   - Availability: how many people have how many free hours.
2. **Requirements**: post a requirement (title, client, must-have and nice-to-have skills, minimum years, hours per week, start date, job description, auto-notify switch, learning-credit switch). Posting ranks everyone and notifies the top 3. The feed shows each requirement's top score and status.
3. **Ranked profiles**: pick a requirement; ranked list with score ring, four-part breakdown, skill chips; shortlist; select people and send a tailored note; open their resume. Switches for hiding fully booked people and for learner credit.
4. **Talent pool**: search by name or skill, filter by tech stack and "20 h+ free".
5. **Shortlist and invites**: shortlist for the chosen requirement; **group invite** (one interview, everyone sees each other, like adding people to a group) or **individual invites** (back-to-back one-to-one slots); date, time, length, meeting link; reschedule with an optional reason (everyone is notified and sees the old time crossed out); cancel; record attendance and outcome per person (feeds the dashboard); activity log.

### Notifications
- Stored per person; bell with unread count; live push over SignalR; email if the person opted in (email sender is a stub until a provider is chosen).
- Types: match, note, invite, reschedule, interest, system.

## Non-functional
- Web first, responsive down to 390px. App later (see ROADMAP).
- Accessible: keyboard use, visible focus, labels, 4.5:1 text contrast.
- A candidate never sees another candidate's data. Resumes are private and served with 10-minute signed links.
- Ranking for a few hundred profiles returns in well under a second.

## Out of scope (for now)
Payroll and rates, client-side portal, calendar sync, native apps, AI-written job descriptions. See ROADMAP.
