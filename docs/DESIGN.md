# Design system

Two themes, one set of components. Every colour, radius and font is a CSS variable in `frontend/src/styles.scss`; `<html data-theme="ff55|industry">` switches between them. The interactive prototype in `design/` is the visual reference (see `design/README.md`).

## Themes

| Token | 55 (in-house) | Industry (Apple-style) | Used for |
|---|---|---|---|
| `--bg` | `#F8F9FE` snow | `#F5F5F7` | Page background |
| `--surface` | `#FFFFFF` | `#FFFFFF` | Cards |
| `--ink` | `#000000` | `#1D1D1F` | Body text |
| `--muted` | 70% black | `#6E6E73` | Secondary text |
| `--head` | `#000090` navy | `#1D1D1F` | Headlines |
| `--primary` | `#000099` | `#0071E3` | Primary buttons, selected states |
| `--link` | `#000090` | `#0066CC` | Links, plain buttons |
| `--good` / `--good-bg` | `#1E6B2E` / `#E3FFF0` | `#1D7A35` / `#E3F6E8` | Matched skills, positive KPIs |
| `--warn` / `--warn-bg` | `#7A4300` / `#FFEDA9` | `#B64400` / `#FFF1E6` | Gaps, rescheduled |
| `--learn` / `--learn-bg` | `#000090` / `#D4DBFF` | `#6E3FC9` / `#F1EBFF` | Skills being learned |
| `--r-card` | 0 | 18px | Card corners |
| `--r-control` | 0 | 12px | Inputs, panels |
| `--r-pill` | 0 | 980px | Buttons, chips |
| `--font` | Plus Jakarta Sans | SF Pro Display → Inter | Headlines and body |
| `--font-ui` | Manrope | SF Pro Text → Inter | Buttons, labels, numbers |

55 follows the FiftyFive Design System: navy is the only saturated colour, corners are square, surfaces are flat with hairline borders, eyebrows are spaced caps. Industry follows Apple's web style: generous white space, one action blue, pill buttons, segmented controls with a raised white thumb, iOS switches, no shadows on chrome.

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
| Number with context | `<tp-kpi label value note tone>` |
| Proportion | `.track > span` or `<tp-bar-row>` |
| Trend over time | `<tp-line-chart [labels] [series]>`: smooth lines with light area fill, y-axis ticks, hover crosshair and tooltip, clickable legend to hide a series |
| Comparison across categories | `<tp-bar-chart [labels] [series]>`: grouped bars, hover tooltip |
| Share of a whole | `<tp-donut [slices]>`: centre total, hover shows the slice and %, legend with values |
| Steps / conversion | `<tp-funnel [steps]>`: bars with "% of previous step" |
| KPI with a trend | `<tp-kpi [spark] [delta]>`: sparkline and ▲/▼ change vs the previous period |
| Page title | `<tp-page-header eyebrow title subtitle>` with actions as content |
| Icon | `<tp-icon name size>` (stroke icons in `shared/icon.component.ts`) |
| Empty state | `<tp-empty icon title text>` with an optional action inside |
| Editable skill list | `<tp-skill-editor [(skills)]>`: type and press Enter, Backspace removes the last |
| Table | `.table` inside `.scroll-x`; numbers right-aligned with `.r` |
| Status messages | `.notice--good`, `.notice--warn`, `.notice--tint`; toasts via `UiService.say()` (success), `.info()` and `.fail()` (errors) |

## Page anatomy

1. One sticky frosted header: brand, section tabs with icons (underline marks the current page), view switch (demo/admin only), notifications dropdown, account menu (theme switch, My profile, Sign out). Below 1080px the tabs move to a second row and scroll sideways.
2. Page header (`<tp-page-header eyebrow title subtitle>`): small eyebrow, a short plain title ("Dashboard", "Your profile"), one-line subtitle, actions on the right.
3. Content in `.split` (main + side column) or `.grid` (auto-fit), so it stacks on phones.
4. Forms with many fields save through a sticky bottom bar that appears only when something changed. Multi-select actions (e.g. notifying several people) use the same bottom bar.
5. Sign in / Create account (`features/auth/login.component.ts`): one page with two tabs at the top.
   - Sign in: email, password (show/hide, "Forgot password?"), "Keep me signed in" (unchecked keeps the Supabase session in sessionStorage only), one primary button, then a "Demo" section with the two demo accounts and, in dev builds, links to preview with sample data.
   - Create account: role cards (Candidate / Sales), full name, email, password with a 4-step strength meter, and main skills for candidates only.
   - The right half is a decorative preview built from real chart components and it follows the form: dashboard cards for Sign in, matched roles for a new Candidate, a ranked shortlist for new Sales. Hidden below 900px.
   - No slogans or filler sentences anywhere: titles are nouns ("Dashboard", "Interviews"), helper text only where it prevents a mistake.

Charts live in `frontend/src/app/shared/charts.ts`. They are plain SVG drawn at the element's real width (ResizeObserver), so text stays crisp at any size; colours are the `--c1…--c4` tokens and bar corners follow `--chart-r` (square in 55, rounded in Industry). Line charts shade only the first series so overlapping areas stay clean; bar groups are capped at 150px wide and centred, so one or two categories don't spread across the card.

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
