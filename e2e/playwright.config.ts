import { defineConfig, devices } from '@playwright/test';
import { E2E_API_PORT, E2E_DB_PORT, E2E_WEB_PORT } from './ports.ts';

// End-to-end tests: the web app and the API on a throwaway
// database (stack/start-api.mjs – a fresh PostgreSQL container, migrated, without users).
// The web dev server of this run proxies /api to the test API, so it is never a reused one.
export const WEB_URL = `http://127.0.0.1:${E2E_WEB_PORT}`;
export const API_URL = `http://127.0.0.1:${E2E_API_PORT}`;
/** Invented; start-api.mjs passes the same value to the API. */
export const E2E_SETUP_TOKEN = 'e2e-only-setup-token-0123456789';

export default defineConfig({
  testDir: './tests',
  // One instance and one database for the whole run: the files run one after another in a fixed
  // order (the numbers in their names), each may rely on what the earlier ones created.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 2 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  expect: {
    // Page reference images (90-pages.spec.ts): text rendering differs by a few pixels at most.
    toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: 'disabled', caret: 'hide' },
  },
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    reducedMotion: 'reduce',
  },
  projects: [
    // 1. the first-start story: set-up, second factor, sign-in (creates the owner)
    {
      name: 'first-start',
      testMatch: 'first-start.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    // 2. the three roles, signed in once (browser states under test-results/)
    {
      name: 'accounts',
      testMatch: 'accounts.setup.ts',
      dependencies: ['first-start'],
      use: { ...devices['Desktop Chrome'] },
    },
    // 3. the flows of the modules, one file per topic
    {
      name: 'flows',
      testMatch: /\d\d-.*\.spec\.ts$/,
      testIgnore: /journeys\//,
      dependencies: ['accounts'],
      use: { ...devices['Desktop Chrome'] },
    },
    // 4. the journeys across modules: one file per journey, each prepares what it
    //    needs through the API and the interface, so a file also runs alone on a fresh stack
    //    (`--project=journeys --no-deps`). After the page reference images of `flows`, because the
    //    journeys add contacts, invoices and receipts that those pages would show.
    {
      name: 'journeys',
      testMatch: /journeys\/.*\.spec\.ts$/,
      dependencies: ['flows'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      // --bypass-lock: a dev server of this checkout may already run on another port.
      command: 'pnpm --filter @billjack/web dev --bypass-lock',
      url: WEB_URL,
      reuseExistingServer: Boolean(process.env['E2E_REUSE']),
      timeout: 60_000,
      env: { WEB_PORT: String(E2E_WEB_PORT), API_PORT: String(E2E_API_PORT) },
    },
    {
      command: 'node stack/start-api.mjs',
      url: `${API_URL}/api/v1/health`,
      // Always a fresh, empty instance: the setup test needs a database without users.
      reuseExistingServer: Boolean(process.env['E2E_REUSE']),
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        E2E_SETUP_TOKEN,
        E2E_API_PORT: String(E2E_API_PORT),
        E2E_DB_PORT: String(E2E_DB_PORT),
        E2E_PUBLIC_URL: WEB_URL,
      },
    },
  ],
});
