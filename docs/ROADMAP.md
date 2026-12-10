# Roadmap

## Now (demo, this repo)
- [x] Register, sign in, sign out; demo accounts; 55 and Industry themes
- [x] Candidate profile, skills, learning, project, booked hours, resume parsing
- [x] Requirements with automatic ranking and top-3 notifications
- [x] Ranked profiles with score breakdown, tailored notes, shortlist
- [x] Group and individual interview invites, reschedule, cancel, outcomes
- [x] Live notifications (SignalR); sales and candidate dashboards
- [x] CI, Docker, Render, Vercel, Supabase
- [x] Requirement lifecycle: edit, hold, close with a reason, reopen
- [x] Pipeline stages, RSVP with fixed reasons, clash check, 24 h and 1 h reminders
- [x] Structured feedback (attendance, ratings, result, reason, next round); candidates see the result only
- [x] Allocation from a selection; project end dates, "free within 30 days", days available, 60-day profile nudge
- [x] Email over SMTP with `.ics` invites, Teams channel alerts, Monday summary
- [x] Admin: users, roles, turn off accounts; client and skill rename/merge/aliases
- [x] Reports page, CSV exports, printable portfolio and pool (Save as PDF)
- [x] Resume builder: master resume, copies tailored to each requirement with keyword coverage, PDF and Word; Sales can build or edit them for a candidate, see keyword coverage in the pipeline, and request them

## Next
- **Teams direct messages and Outlook calendar sync** via Microsoft Graph (needs an Entra app registration): post to people rather than a channel, create Teams meeting links automatically.
- **Audit and privacy**: who viewed or downloaded a resume or portfolio; data export and delete for a candidate.
- **Matching weights in Admin**.

## Later
- **Mobile app**: the API is ready. Options: Angular + Capacitor (reuse this codebase), .NET MAUI, or Flutter. Start with the candidate side: notifications, interviews, quick hours update.
- **Smarter matching**: semantic skill similarity with embeddings (pgvector in Supabase), experience per skill from resume dates, seniority and location fit, learning from which shortlisted people get selected.
- **AI assistant for Sales**: draft tailored notes, summarise a resume against a requirement, turn a client email into a requirement.
- **Integrations**: Slack or Teams bot for notifications; HRMS sync for project allocation and hours; ATS export.
- **Reporting**: Power BI / Metabase on the reporting views.
