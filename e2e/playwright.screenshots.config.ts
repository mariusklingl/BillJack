import { defineConfig, devices } from '@playwright/test';
import { E2E_API_PORT, E2E_DB_PORT, E2E_WEB_PORT } from './ports.ts';

// The run that takes the screenshots for the README, the documentation and the website
// (`pnpm --filter @billjack/e2e screenshots`): its own instance (with the worker: the search index
// and the reading of receipts are jobs), first start and accounts as in the normal run, then the
// demo data (scripts/demo-seed.ts) and the pictures.
export const WEB_URL = `http://127.0.0.1:${E2E_WEB_PORT}`;
const API_URL = `http://127.0.0.1:${E2E_API_PORT}`;

export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: WEB_URL,
    reducedMotion: 'reduce',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
  },
  projects: [
    {
      name: 'first-start',
      testMatch: 'tests/first-start.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'accounts',
      testMatch: 'tests/accounts.setup.ts',
      dependencies: ['first-start'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'screenshots',
      testMatch: 'screenshots/*.spec.ts',
      dependencies: ['accounts'],
      // The full browser (new headless mode): it has the PDF viewer, which the receipt pages embed.
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @billjack/web dev --bypass-lock',
      url: WEB_URL,
      reuseExistingServer: Boolean(process.env['E2E_REUSE']),
      timeout: 60_000,
      env: { WEB_PORT: String(E2E_WEB_PORT), API_PORT: String(E2E_API_PORT) },
    },
    {
      command: 'node stack/start-api.mjs',
      url: `${API_URL}/api/v1/health`,
      reuseExistingServer: Boolean(process.env['E2E_REUSE']),
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        E2E_SETUP_TOKEN: 'e2e-only-setup-token-0123456789',
        E2E_API_PORT: String(E2E_API_PORT),
        E2E_DB_PORT: String(E2E_DB_PORT),
        E2E_PUBLIC_URL: WEB_URL,
        E2E_WORKERS: process.env['E2E_WORKERS'] ?? '2',
        // The AI stand-in answers like a provider: no test marker in its reasons.
        E2E_FAKE_AI_NATURAL: '1',
      },
    },
  ],
});
