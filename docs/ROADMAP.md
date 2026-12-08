# Roadmap

## Now (demo, this repo)
- [x] Register, sign in, sign out; demo accounts; 55 and Industry themes
- [x] Candidate profile, skills, learning, project, booked hours, resume parsing
- [x] Requirements with automatic ranking and top-3 notifications
- [x] Ranked profiles with score breakdown, tailored notes, shortlist
- [x] Group and individual interview invites, reschedule, cancel, outcomes
- [x] Live notifications (SignalR); sales and candidate dashboards
- [x] CI, Docker, Render, Vercel, Supabase

## Next
- **Real email** via SendGrid, Amazon SES or Microsoft Graph: implement `IEmailSender`, add templates for match, note, invite and reschedule.
- **Calendar invites**: attach an `.ics` file to invite and reschedule emails; optional Microsoft Graph or Google Calendar sync; auto-create Teams meeting links.
- **Admin area**: manage users and roles, clients, the skills taxonomy (merge "Other" skills, edit aliases), matching weights.
- **Requirement lifecycle**: edit, close, reopen; re-notify when someone becomes available.
- **Availability alerts**: when a candidate frees up hours, re-rank open requirements and notify Sales of new top matches.
- **Audit and privacy**: who viewed or downloaded a resume; data export and delete for a candidate.

## Later
- **Mobile app**: the API is ready. Options: Angular + Capacitor (reuse this codebase), .NET MAUI, or Flutter. Start with the candidate side: notifications, interviews, quick hours update.
- **Smarter matching**: semantic skill similarity with embeddings (pgvector in Supabase), experience per skill from resume dates, seniority and location fit, learning from which shortlisted people get selected.
- **AI assistant for Sales**: draft tailored notes, summarise a resume against a requirement, turn a client email into a requirement.
- **Integrations**: Slack or Teams bot for notifications; HRMS sync for project allocation and hours; ATS export.
- **Reporting**: Power BI / Metabase on the reporting views; scheduled weekly summary to Sales leads.
