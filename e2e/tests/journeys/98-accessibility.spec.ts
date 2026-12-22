// Accessibility of every main page of the modules, with the data the journeys before have left
// on them: axe with WCAG 2.1 AA, no rule switched off, in both colour schemes. (The pages of the
// settings, contacts and products have their own run in 90-pages.spec.ts.)
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';

test.use({ storageState: storageStatePath('owner'), viewport: { width: 1440, height: 900 } });

type Main = { path: string; heading: string | RegExp };

const MAIN_PAGES: readonly Main[] = [
  { path: '/', heading: 'Übersicht' },
  { path: '/work', heading: 'Zu erledigen' },
  { path: '/invoices', heading: 'Rechnungen' },
  { path: '/corrections', heading: 'Korrekturen' },
  { path: '/offers', heading: 'Angebote' },
  { path: '/recurring', heading: 'Wiederkehrende Rechnungen' },
  { path: '/dunning', heading: 'Mahnwesen' },
  { path: '/settings/dunning', heading: 'Mahnstufen' },
  { path: '/bank', heading: 'Bank' },
  { path: '/bank/import', heading: 'Kontoauszug importieren' },
  { path: '/bank/imports', heading: /Import/ },
  { path: '/allocation', heading: 'Zuordnen' },
  { path: '/receipts', heading: 'Belege' },
  { path: '/receipts/inbox', heading: /Eingang|Posteingang/ },
  { path: '/assets', heading: /Anlage/ },
  { path: '/reports/euer', heading: /Einnahmen-Überschuss-Rechnung|EÜR/ },
  { path: '/history', heading: 'Verlauf' },
  { path: '/settings/mail', heading: /E-Mail-Versand/ },
  { path: '/settings/inbox', heading: /Posteingang/ },
  { path: '/settings/tax', heading: /Steuer/ },
  { path: '/settings/ai', heading: 'KI-Belegerkennung' },
  { path: '/settings/api', heading: 'API und Integrationen' },
  { path: '/settings/export', heading: 'Export' },
  { path: '/settings/migration', heading: 'Datenübernahme' },
  { path: '/reports/year-end', heading: /Jahresabschluss/ },
  { path: '/contacts', heading: 'Kontakte' },
  { path: '/profile/notifications', heading: /Benachrichtigungen/ },
];

// App findings, not repaired here: the page is listed with the exact violation, the test is
// switched off with test.fixme and runs again when it is fixed.
const KNOWN_APP_FINDINGS: Readonly<Record<string, string>> = {};

for (const scheme of ['light', 'dark'] as const) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });
    for (const { path, heading } of MAIN_PAGES) {
      test(`${path}: no accessibility violation (WCAG 2.1 AA)`, async ({ page }) => {
        const finding = KNOWN_APP_FINDINGS[path];
        test.fixme(finding !== undefined, finding);
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1, name: heading }).first()).toBeVisible();
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await page.evaluate('document.fonts.ready.then(() => true)');
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(
          violations.map(
            (v) =>
              `${v.id}: ${v.help} (${String(v.nodes.length)}×) ${v.nodes[0]?.target.join(' ') ?? ''}`,
          ),
        ).toEqual([]);
      });
    }
  });
}
