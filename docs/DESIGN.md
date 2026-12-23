# Design system

Two themes, one set of components. Every colour, radius and font is a CSS variable in `frontend/src/styles.scss`; `<html data-theme="ff55|industry">` switches between them. The interactive prototype in `design/` is the visual reference (see `design/README.md`).

## Themes

| Token | 55 (in-house) | Industry | Used for |
|---|---|---|---|
| `--bg` | `#F6F7FC` snow | `#F3F5F8` | Page background |
| `--ink` / `--muted` | `#0A0A23` / `#4D4D63` | `#17202B` / `#465160` | Text |
| `--primary` | `#000099` navy | `#1F5F9E` steel blue | Primary buttons, selected states |
| `--link` | `#000090` | `#1A528A` | Links, plain buttons |
| `--rail-bg` | `#00005C` | `#1B2733` | Side rail |
| `--badge-bg` | `#FFD95A` | `#F5B942` | Waiting counts |
| `--good` / `--good-bg` | `#1F2F9E` / `#E6E9FB` | `#0B6338` / `#DEF3E7` | Matched, positive |
| `--warn` / `--warn-bg` | `#7A4300` / `#FFEDA9` | `#7D4300` / `#FDEBCD` | Gaps, needs attention |
| `--learn` / `--learn-bg` | `#000090` / `#D4DBFF` | `#4A3FA8` / `#EBE9FB` | Skills being learned |
| `--o-hired`, `--o-attended`, `--o-missed`, `--o-waiting` | `#2A3FD0`, `#2AA7C9`, `#E07B16`, `#C3C8D6` | `#12874E`, `#4F86D1`, `#D9731A`, `#C6CED8` | Interview outcomes |
| `--r-card` / `--r-control` | 0 / 0 | 12px / 8px | Corners |
| `--font` | Plus Jakarta Sans, Manrope | Inter | Type |

55 follows the FiftyFive Design System: navy is the only saturated colour, corners are square, surfaces are flat with hairline borders, eyebrows are spaced caps. Industry is slate and steel blue with soft corners: blue means "you can press this", green is kept for good news. Avatars follow the theme instead of the stored per-person colour.

## Components (global classes and `shared/ui.ts`)

| Need | Use |
|---|---|
| Group of content | `.card` (`.card--tight`, `.card--accent` for the top result) |
| Main action | `.btn.btn--primary`, one per area |
| Secondary action | `.btn.btn--secondary` (outlined) or `.btn.btn--plain` (text link with ›) |
| 2–5 mutually exclusive choices | `.seg` with `aria-pressed` / `aria-checked` buttons |
| Filter tags | `.pill` with `aria-pressed` |
| On/off setting | `<tp-switch label help>` |
| Skill | `.chip` (`--good` has, `--learn` learning, `--warn` gap, `--brand` badge, `--tint` info) |
| Match score | `<tp-ring [value]>` |
| Number with context | `<tp-kpi label value note progress link>`: with `link` the whole card opens the people or items behind the number |
| Proportion | `.track > span` or `<tp-bar-row>` |
| Interview outcomes over time | `<tp-outcome-chart [points] [focus]>`: one bar per slice of the period, split by outcome; the bars add up to the card |
| Steps / conversion | `<tp-pipeline-flow [steps]>`: one narrowing band; a list of bars on a narrow screen |
| Page title | `<tp-page-header eyebrow title subtitle>` with actions as content |
| Icon | `<tp-icon name size>` (stroke icons in `shared/icon.component.ts`) |
| Empty state | `<tp-empty icon title text>` with an optional action inside |
| Editable skill list | `<tp-skill-editor [(skills)]>`: type and press Enter, Backspace removes the last |
| Table | `.table` inside `.scroll-x`; numbers right-aligned with `.r` |
| Status messages | `.notice--good`, `.notice--warn`, `.notice--tint`; toasts via `UiService.say()` (success), `.info()` and `.fail()` (errors) |

## Page anatomy

1. A side rail (`--rail-w`) with the brand and pages, and a slim bar with notifications and the account menu. Below 1024px the rail becomes a bottom bar (`--dock-h`) with the first four pages and More. Anything fixed to the bottom of the screen must sit above `var(--dock-h)`.
2. Page header (`<tp-page-header eyebrow title subtitle>`): small eyebrow, a short plain title ("Dashboard", "Your profile"), one-line subtitle, actions on the right.
3. Content in `.split` (main + side column) or `.grid` (auto-fit), so it stacks on phones.
4. Forms with many fields save through a sticky bottom bar that appears only when something changed. Multi-select actions (e.g. notifying several people) use the same bottom bar.
5. Sign in / Create account (`features/auth/login.component.ts`): one page with two tabs at the top.
   - Sign in: email, password (show/hide, "Forgot password?"), "Keep me signed in" (unchecked keeps the Supabase session in sessionStorage only), one primary button, then a "Demo" section with the two demo accounts and, in dev builds, links to preview with sample data.
   - Create account: role cards (Candidate / Sales), full name, email, password with a 4-step strength meter, and main skills for candidates only.
   - The right half is a decorative preview built from real chart components and it follows the form: dashboard cards for Sign in, matched roles for a new Candidate, a ranked shortlist for new Sales. Hidden below 900px.
   - No slogans or filler sentences anywhere: titles are nouns ("Dashboard", "Interviews"), helper text only where it prevents a mistake.

Outcomes keep one colour each everywhere: `--o-hired`, `--o-attended`, `--o-missed`, `--o-waiting`, checked for colour-blind separation in both themes. They always come with a written label and number. Every chart also has a table for screen readers. A number on screen must open what it counts.

## Writing

- Plain words, short sentences, sentence case.
- Buttons say what happens: "Post and auto-match", "Send group invite", "Reschedule and notify", "I'm interested".
- No exclamation marks, no emoji, no "Submit".
- Empty states say what will appear and how to get it.

## Accessibility

- Text contrast at least 4.5:1 in both themes (checked for the tokens above).
- Touch targets at least 44px; visible focus ring (`:focus-visible`).
- Every input has a `<label>`; icon-only buttons have `aria-label`; switches use `role="switch"`.
- Charts have an `aria-label` that reads out the numbers.
