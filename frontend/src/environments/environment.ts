// Local development. Production values come from scripts/set-env.mjs (environment variables).
export const environment = {
  production: false,
  /** .NET API base URL */
  apiUrl: 'http://localhost:5080',
  /** Supabase project URL and anon (public) key. Leave empty to use demo sign-in only. */
  supabaseUrl: '',
  supabaseAnonKey: '',
  /** Shows one-click demo accounts on the sign-in page. Needs Auth:DemoMode=true on the API. */
  demoMode: true,
  /** 'auto': use the API when it answers /health, otherwise data saved in this browser. 'api' or 'local' to force one. */
  dataSource: 'auto',
  /** Optional Sentry DSN for browser error monitoring. */
  sentryDsn: '',
  release: 'local',
};
