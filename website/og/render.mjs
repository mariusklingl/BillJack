// Renders the social preview images (public/og-image*.png, 1200 × 630) from the SVG sources in
// this folder, with the site's own font. Uses Playwright from the e2e package – no extra
// dependency for the website:
//   pnpm --filter @billjack/e2e exec node ../website/og/render.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(process.cwd(), 'package.json'));
const { chromium } = require('@playwright/test');

// Embedded as a data URL: a page set from a string may not load file:// resources.
const font = `data:font/woff2;base64,${readFileSync(
  join(here, '..', 'public', 'fonts', 'source-sans-3-latin-wght-normal.woff2'),
).toString('base64')}`;
const targets = [
  ['og-image.de.svg', 'og-image.png'],
  ['og-image.en.svg', 'og-image-en.png'],
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [source, target] of targets) {
  const svg = readFileSync(join(here, source), 'utf8');
  await page.setContent(
    `<!doctype html><html><head><style>
      @font-face { font-family: 'Source Sans 3'; src: url('${font}') format('woff2'); font-weight: 200 900; }
      html, body { margin: 0; }
    </style></head><body>${svg}</body></html>`,
  );
  // Runs in the browser page, where `document` exists.
  // eslint-disable-next-line no-undef -- browser global inside page.evaluate
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(here, '..', 'public', target) });
  console.log(`wrote public/${target}`);
}
await browser.close();
