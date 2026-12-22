import { defineConfig, devices } from '@playwright/test';
import { WEB_PORT } from './ports.ts';

// Visual regression and accessibility of the UI gallery (/dev/ui) in light and dark.
// Separate from `pnpm test:e2e` (own command: `pnpm test:visual`) and without the API: the
// gallery needs only the web dev server. The reference images live next to the tests, one set
// per platform (suffix -darwin / -linux): see apps/web/src/ui/README.md for how to renew them.
const baseURL = `http://127.0.0.1:${WEB_PORT}`;

export default defineConfig({
  testDir: './visual',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 2 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  expect: {
    // Text rendering differs by a few pixels between runs of the same machine at most.
    toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: 'disabled', caret: 'hide' },
  },
  use: {
    baseURL,
    trace: 'on-first-retry',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    // --bypass-lock: a dev server of this checkout may already run on another port.
    command: 'pnpm --filter @billjack/web dev --bypass-lock',
    url: baseURL,
    reuseExistingServer: !process.env['CI'],
    timeout: 60_000,
    env: { WEB_PORT: String(WEB_PORT) },
  },
});
