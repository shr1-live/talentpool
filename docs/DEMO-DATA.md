# Demo data: the story

The demo has one small team: **Sales** Paul Bennett and Emma Clarke, **admin** Sarah Mitchell, and **five candidates**.
Everything is connected, so each screen shows a real moment in the same story. Days are relative to today.
Same data in `database/seed/demo_seed.sql` (Supabase/Postgres) and `frontend/src/app/core/local/seed.ts` (browser mode).

| When | What happened | Who sees it |
|---|---|---|
| 150 days ago | Paul posts **Data Engineer (Spark)**. Daniel is interviewed, selected (tech 5, comm 4) and joins *Warehouse migration*, 40 h/week, ending in 12 days. | Reports, Daniel's portfolio |
| 70 days ago | Emma posts **Node.js Developer**. Chloe is interviewed and not selected (experience). Closed: no suitable candidates. | Reports (rejection and close reasons) |
| 40 days ago | Paul posts **Angular Front-End Developer**. James is not selected (technical); Chloe doesn't turn up. Client cancels. | Reports (no-shows), James's history |
| 20 days ago | Emma posts **QA Automation Engineer**. The client pauses it. | Requirements → On hold |
| 9 days ago | Paul posts **Senior Full-Stack Engineer (.NET + Angular)**. John and James are notified. John says he's interested and tailors his resume. | Paul: interest; John: Resume tab |
| 3 days ago | Round 1 (group): **John selected**, **James to round 2**. | Paul: Interviews → Allocate John; John: result |
| In 2 days | Round 2 for James (one-to-one). James has accepted. | Paul: RSVP; James: Interviews |
| 5 days ago | Emma posts **React Front-End Developer**. Sophie is interested; Emma builds Sophie's tailored resume. | Sophie: "Resume prepared by Emma" |
| Tomorrow | Group interview: Sophie accepted, **Chloe asked for another time** (time clash). | Emma: reschedule; Chloe: Interviews |
| Yesterday | Paul posts **Data Engineer, agentic AI pipeline**. Daniel is notified (free in 12 days) and hasn't replied. | Daniel: new match; Paul: ranked list |

## Things to try
- As **Paul**: Interviews → .NET role → **Allocate** John; check James's round 2; open John's tailored resume.
- As **Emma**: Interviews → React role → move the interview for Chloe (Reschedule), then record feedback after it.
- As **Daniel**: Opportunities → AI data role → **I'm interested** → **Tailor resume**.
- As **Chloe**: Profile → add TypeScript, then see her match for the React role go up.
