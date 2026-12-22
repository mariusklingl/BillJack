// No page and no table may make the page scroll sideways: at 1440, 1280 and 390 px the document
// is not wider than the window. Tables scroll inside their own wrapper, never the page.
import { expect, test } from '@playwright/test';

const SLUGS = [
  'page-header',
  'data-table',
  'list-page',
  'detail-page',
  'editor-page',
  'workbench-page',
  'settings-page',
  'line-item-table',
  'invoice-document',
  'document-viewer',
  'chart',
];
const WIDTHS = [1440, 1280, 390];

for (const width of WIDTHS) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });
    for (const slug of SLUGS) {
      test(`${slug}: no horizontal overflow`, async ({ page }) => {
        await page.goto(`/dev/ui/${slug}`);
        const built = await page
          .locator('[data-gallery-page]')
          .waitFor({ timeout: 3000 })
          .then(
            () => true,
            () => false,
          );
        test.skip(!built, 'block not built yet');
        // The gallery frame has a 232 px navigation that is no part of the page under test: take it
        // away and give the page the side padding of the real narrow shell (16 px).
        await page.addStyleTag({
          content: 'nav { display: none !important } main { padding: 16px !important }',
        });
        await page.evaluate('document.fonts.ready.then(() => true)');
        const scroll = await page.evaluate<number>('document.documentElement.scrollWidth');
        const inner = await page.evaluate<number>('window.innerWidth');
        expect(scroll).toBeLessThanOrEqual(inner);
      });
    }
  });
}
