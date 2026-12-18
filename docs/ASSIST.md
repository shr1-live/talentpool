# Atlas assistant

Atlas is a separate service that answers questions over documents. Talent Pool is one tenant of it. When the assistant is on, people see an Ask button in the app. Candidates ask about their own resume. Sales, managers and admins ask about the candidates in the talent pool.

The assistant is off by default. The app runs the same without it.

## First time setup

1. Register Talent Pool in the Atlas Apps page. Atlas shows the private key once.
2. On Render, set `Assist__BaseUrl`, `Assist__TenantId` and `Assist__PrivateKeyPem` for the API.
3. Deploy.
4. Resumes sync by themselves within a few minutes. Or sign in as an admin, open Admin, and press Send resumes to Atlas now.

Details follow.

## Setup

1. In the Atlas admin page "Apps", register Talent Pool. Atlas shows the private key once and gives you the widget snippet.
2. In the Render dashboard for the API, set the three variables below. Paste the key there, nowhere else.
3. Deploy. Existing resumes are sent to Atlas by themselves a few minutes after the server starts (see Automatic backfill). The admin button does the same on demand.

| Variable | Meaning |
|---|---|
| `Assist__BaseUrl` | Atlas address, for example `https://atlas.onrender.com` |
| `Assist__TenantId` | The tenant id registered in Atlas. Default `talentpool` |
| `Assist__PrivateKeyPem` | The RSA private key (PEM). Real line breaks or literal `\n` both work |
| `Assist__KeyId` | Optional. Sent as the token header `kid` if Atlas holds several keys for the tenant |
| `Assist__AutoBackfill` | Optional. `false` turns off the automatic backfill after each start. Default `true` |
| `Assist__SyncTimeoutSeconds` | Optional. Time limit for each push to Atlas. Default 5 |

The assistant is on only when `BaseUrl`, `TenantId` and a valid `PrivateKeyPem` are all present. The key is read from configuration or the environment only. No file in the repository holds it. Never put it in `appsettings.json`.

The web app needs no setting. It asks the API (`GET /api/assist/token`) and shows the controls only when the answer says `enabled`.

The Content Security Policy in `frontend/vercel.json` (and `staticwebapp.config.json`) allows scripts from `https://*.onrender.com`, so the widget can load from an Atlas on Render. If Atlas runs on another domain, add that origin to `script-src` in both files. `connect-src` already allows any https host.

## How it works

```
browser  --GET /api/assist/token (signed in)-->  Talent Pool API
browser  <-- { enabled, token (5 min), apiUrl } --
browser  --load {apiUrl}/widget/atlas-assist.js-->  Atlas
browser  --POST {apiUrl}/v1/assist/ask  Bearer token-->  Atlas   (the widget)

Talent Pool API --PUT/DELETE /v1/assist/documents/{id}  Bearer ingest token--> Atlas   (resume sync)
```

The token is an RS256 JWT signed with the private key. Claims: `iss` tenant id, `aud` `atlas-assist`, `sub` the person's id (32 hex characters), `iat`, `exp` (5 minutes ahead), `labels`, `scope` (`ask` for people, `ingest` for the sync). Atlas holds the public key.

Right after sign-in the app also sends one plain GET to `{apiUrl}/v1/assist/health`. The answer is not read. It wakes a sleeping free-tier server so the first question is not slow.

In local data mode (no API) the token route answers `enabled: false` and the app never contacts Atlas.

## Who can read what (labels)

Labels are chosen on the server from the signed-in person's role. The request cannot add or change them.

Each resume becomes up to two Atlas documents, each with one label:

| Document id | Label | Read by |
|---|---|---|
| `resume-{id}` | `p-{id}` | only that person |
| `resume-sales-{id}` | `sales-real` (`sales-demo` for seeded demo people) | Sales, managers and admins |

Tokens carry:

| Role | Labels in the token |
|---|---|
| candidate | `p-{own id}` |
| sales, manager, admin | `sales-real`, or `sales-demo` for a demo sign-in |

The sales document exists only for people with the role candidate, which is the talent pool. Today every Sales, manager and admin account sees every candidate in the pool (the Team page narrows only the team view), so one role label matches exactly what they can see. Demo and real data never mix, the same split the API applies with its data scope.

Why this scheme: a per-candidate label list on a Sales token would grow with the pool and pass the 50 label limit. One role label keeps every token at one label. The cost is that each resume is stored twice in Atlas, once per audience.

Proof: `AssistLabelProofTests` in `backend/tests/TalentPool.Tests/AssistTokenTests.cs` builds a set of candidates, sales, manager and admin people (real and demo), applies Atlas's rule (a label document is readable only by a token holding its label) and checks that a candidate reads exactly their own document, and that sales, manager and admin tokens read exactly the candidate documents of their own data set. `AssistEndpointTests` checks the token the real endpoint returns, including that labels in the request are ignored.

## Keeping Atlas in step

Pushes are idempotent upserts, so repeating one is safe.

| Event | What happens |
|---|---|
| Resume uploaded and parsed | Both documents are pushed with the new text |
| Profile saved, or a manager edits a person | Documents are rebuilt. The resume text is read back from storage |
| Admin changes a role or turns someone off | Documents are rebuilt, or removed when the person is off |
| `POST /api/assist/backfill` (admin) | Every active person with a resume is pushed, one at a time, in the background |
| Server start (automatic backfill) | About 45 seconds after start, the same backfill runs once |

### Automatic backfill

`AssistAutoBackfill` (a hosted service) runs once per process start when the assistant is on and `Assist:AutoBackfill` is not `false`. It never blocks startup and never throws.

1. Wait 45 seconds, so the free-tier server and database are warm.
2. Call `GET {BaseUrl}/v1/assist/health` to wake Atlas. A free Atlas can take about a minute. If it does not answer, wait 10, 20, 40, 60 and 60 seconds and try again (about 3 minutes in all).
3. When Atlas answers, run the same backfill as the admin button. If Atlas never answers, it logs one line and stops. Press the admin button later.

Guard: it runs once per process, so there is no loop. A restart pushes everything again. That is safe: pushes are upserts, and Atlas does not embed text again when it has not changed. Two instances starting together each push once. Logs hold ids and counts only, never resume text.

### Admin status and button

Admin, then the Atlas assistant card, shows whether the assistant is on, whether Atlas answered a health check, and the result of the last backfill (sent and failed, since the server last started). Send resumes to Atlas now calls `POST /api/assist/backfill` and then reads `GET /api/assist/status` until the result changes. In local data mode the card says it is off.

A document is the profile facts (name, title, years, location, skills, hours free) plus the resume text, so a question like who has Kubernetes experience can use both.

Failure behaviour: pushes run in the background with a short time limit (5 seconds each). If Atlas is down, slow or refuses, the user's request still succeeds. The failure is logged with the person or document id and the status code or error type. Resume text is never logged. A failed push is not retried by itself. The backfill that runs after each start, or the admin button, catches up.

## In the app

- The Ask button sits bottom right, above the page bars on wide screens. On phones it steps aside while the profile save bar or the ranked note bar is open, because those bars take two or three rows. Toasts move up to clear it.
- Talent pool rows have Ask about this candidate. Ranked cards have Why this match. Both open the panel with the question filled in.
- Everything is hidden when the assistant is off, in local data mode, and until the widget script has loaded.

## Assumptions about Atlas (not checked against a live Atlas)

The contract gives the route names, the token claims and the element tag. These parts are assumptions, kept in `frontend/src/app/core/assist.service.ts`:

- The element accepts a `token` attribute and property, and a `tokenProvider` property (a function returning a token). The app sets all of these, plus `token-url`, because the token route needs the signed-in session and a plain URL cannot send it. If the widget only supports `token-url`, Atlas needs to accept a token that the host sets.
- The element can be opened with a question: an `open({ question })` method, or else an `atlas-assist:open` event and a `question` attribute. If the widget has neither, the contextual buttons will open nothing and the floating button still works.
- `suggestions` is a JSON array of strings.
- The widget draws its own button and panel inside the element, and the host element can be positioned with CSS.
- `document_id` in `/ask` is not used. Questions name the candidate instead.

## Honest limits

- Resume text is not stored in the Talent Pool database. It is read from the stored file when it is needed. A person whose file is gone is skipped, and the backfill reports it as failed in the log.
- Only the uploaded resume file is sent. Resumes built in the resume builder are not.
- Scanned PDFs without text give an empty document.
- There is no queue. A restart can drop a push that was in flight. The next automatic backfill sends it again.
- Nobody here has run this against a live Atlas. The token, the sync calls and the labels are covered by tests with fakes. The widget behaviour is not.
- Answers come from Atlas and can be wrong. People should check the resume.
