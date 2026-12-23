import { defineConfig, devices } from '@playwright/test';

/** Browser tests against the production build with data in the browser, so they need no server and no secrets. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4310', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /pages\.spec\.ts/ },
  ],
  webServer: { command: 'node e2e/serve.mjs 4310', url: 'http://localhost:4310', reuseExistingServer: !process.env['CI'] },
});
