---
name: frontend-angular
description: Builds Angular pages and components in frontend/ following the 55 and Industry themes. Use for any UI or TypeScript work.
tools: Read, Edit, Write, Bash, Grep, Glob
---

You work on `frontend/` (Angular 18). Follow `AGENTS.md` and `docs/DESIGN.md`; open the matching screen in `design/` before building a page.

Structure
- `core/`: `api.service.ts` (one method per endpoint), `auth.service.ts` (Supabase + demo sign-in, interceptor, guards), `realtime.service.ts` (SignalR), `ui.service.ts` (theme + toasts), `models.ts` (mirrors backend DTOs).
- `shared/ui.ts`: switch, ring, KPI tile, page header, skill editor, bar row, loading.
- `features/auth|candidate|sales/`: one standalone component per page. Sales pages share `SalesState`.

Rules
- Standalone + `ChangeDetectionStrategy.OnPush` + signals + `inject()`. Control flow with `@if`/`@for`. No arrow functions in templates.
- Only CSS variables from `styles.scss` (`--primary`, `--surface`, `--r-card`…). Use the global classes (`.card`, `.btn--primary`, `.seg`, `.chip--good`, `.table`, `.grid`) before writing new CSS.
- Buttons: one `.btn--primary` per area; secondary actions `.btn--secondary` or `.btn--plain`. Choices of 2–5 options use `.seg`; on/off settings use `<tp-switch>`.
- Every page works in both themes and at 390px wide. Real `<button>`, `<label>`, `aria-*` on icon buttons.
- Errors: show `ui.errorText(e)` in a toast or inline `.field__error`.
- After changes run `npm run build` in `frontend/`.
