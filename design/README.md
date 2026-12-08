# Design reference

`screenshots/` shows the current Angular app (the source of truth): `ff_*` = 55 theme, `in_*` = Industry theme, `m_*` = phone (390px). The prototype below is the earlier concept the app was built from.

**Open it here:** https://claude.ai/artifact/SdUGKvfoZXERrVwzFMs7xu (sign in to Claude with the account that owns it, or ask the owner to share it).

What to look at
- Sign-in / register screen, then both views (header switch **Candidate | Sales**) and both themes (**55 | Industry**).
- Candidate: Overview, My profile, Opportunities, Interviews.
- Sales: Dashboard (period switch), Requirements, Ranked profiles, Talent pool, Shortlist and invites.
- Try: Sales › Shortlist and invites › change the time › Reschedule and notify, then switch to Candidate › Interviews.

Files in `prototype/`
- `Main.dc.html`: the whole prototype as one design-canvas component (markup, styles and the demo logic in the script block at the bottom, including the scoring formula and sample dashboard data).
- `Btn.dc.html`, `Field.dc.html`: the shared button and text field used in both themes.

These files run inside the Claude design canvas (they rely on its `support.js` runtime and the FiftyFive design-system bundle), so they won't open directly in a browser. Use them as a readable spec: the colours, spacing, copy and layout in them are what `frontend/` implements. The Angular app is the source of truth from here on; `docs/DESIGN.md` lists the tokens and components.

The 55 theme comes from the **FiftyFive Design System** (navy `#000090`, square corners, Plus Jakarta Sans and Manrope). The Industry theme follows Apple's web style (action blue `#0071E3`, pill buttons, segmented controls, iOS switches).
