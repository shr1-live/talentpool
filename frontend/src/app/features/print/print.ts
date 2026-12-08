/** Shared look for the printable pages: A4 sheet on screen, clean paper when printed or saved as PDF. */
export const PRINT_STYLES = `
  :host { display: block; background: var(--surface-2); min-height: 100vh; padding: 24px 16px 48px; }
  .bar { max-width: 820px; margin: 0 auto 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .sheet { max-width: 820px; margin: 0 auto; background: #fff; color: #111; padding: 44px 48px; box-shadow: var(--shadow-card); font: 400 13px/1.5 var(--font-ui); }
  .sheet h1 { font: 700 24px/1.2 var(--font); margin: 0; color: #111; letter-spacing: -0.01em; }
  .sheet h2 { font: 700 11px/1 var(--font-ui); letter-spacing: .08em; text-transform: uppercase; color: #555; margin: 26px 0 10px; padding-bottom: 6px; border-bottom: 1px solid #ddd; }
  .sheet .sub { color: #444; margin-top: 4px; }
  .sheet .meta { display: flex; flex-wrap: wrap; gap: 4px 18px; color: #555; margin-top: 10px; font-size: 12px; }
  .sheet table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .sheet th { text-align: left; font-weight: 600; color: #555; padding: 6px 8px 6px 0; border-bottom: 1px solid #ddd; }
  .sheet td { padding: 6px 8px 6px 0; border-bottom: 1px solid #eee; vertical-align: top; }
  .sheet .tags { display: flex; flex-wrap: wrap; gap: 4px; }
  .sheet .tag { border: 1px solid #ccc; padding: 1px 8px; border-radius: 3px; font-size: 12px; }
  .sheet .tag--learn { border-style: dashed; color: #555; }
  .sheet .facts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .sheet .facts div { border: 1px solid #e3e3e3; padding: 10px 12px; }
  .sheet .facts b { display: block; font: 700 18px var(--font); color: #111; }
  .sheet .facts span { color: #666; font-size: 11px; }
  .sheet .foot { margin-top: 28px; color: #888; font-size: 11px; display: flex; justify-content: space-between; }
  @media print {
    :host { background: #fff; padding: 0; }
    .bar { display: none; }
    .sheet { box-shadow: none; padding: 0; max-width: none; }
  }
`;
