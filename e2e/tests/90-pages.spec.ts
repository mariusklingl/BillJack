// Every page of the settings, contacts and products with data, once per colour scheme: accessibility (axe, WCAG 2.1 AA,
// no rule switched off) and one reference image in light (1440 × 900). It runs last, so the
// data of the flows before it is on the pages. Dates the system writes (changed, member since,
// recorded, log time) are covered with `mask`; the content is the same on every run.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.use({ storageState: storageStatePath('owner'), viewport: { width: 1440, height: 900 } });

type PageSpec = {
  /** Used in the file name of the reference image. */
  name: string;
  open: (page: Page) => Promise<void>;
  /** What shows that the page has its data. */
  ready: (page: Page) => Locator;
};

const heading = (name: string) => (page: Page) =>
  page.getByRole('heading', { level: 1, name, exact: true });

const PAGES: readonly PageSpec[] = [
  {
    name: 'contacts-list',
    open: async (page) => {
      await page.goto('/contacts');
    },
    ready: (page) => page.getByRole('row', { name: /Seeblick Werkstätten GmbH/ }),
  },
  {
    name: 'contact-detail',
    open: async (page) => {
      await page.goto('/contacts');
      await page.getByRole('row', { name: /Seeblick Werkstätten GmbH/ }).click();
    },
    ready: heading('Seeblick Werkstätten GmbH'),
  },
  {
    name: 'contact-sheet',
    open: async (page) => {
      await page.goto('/contacts/new');
    },
    ready: (page) => page.getByRole('dialog', { name: 'Kontakt anlegen' }),
  },
  {
    name: 'products-list',
    open: async (page) => {
      await page.goto('/products');
    },
    ready: (page) => page.getByRole('row', { name: /Hosting-Paket/ }),
  },
  {
    name: 'product-sheet',
    open: async (page) => {
      await page.goto('/products/new');
    },
    ready: (page) => page.getByRole('dialog', { name: 'Produkt anlegen' }),
  },
  {
    name: 'settings-company',
    open: async (page) => {
      await page.goto('/settings/company');
    },
    ready: (page) => page.getByRole('row', { name: /Beispielbank Kiel/ }),
  },
  {
    name: 'settings-tax-status',
    open: async (page) => {
      await page.goto('/settings/tax-status');
    },
    ready: (page) => page.getByRole('region', { name: 'Aktueller Status' }).getByText('Gilt seit'),
  },
  {
    name: 'settings-number-sequences',
    open: async (page) => {
      await page.goto('/settings/number-sequences');
    },
    ready: (page) => page.getByRole('row', { name: /^Rechnungen/ }),
  },
  {
    name: 'settings-text-templates',
    open: async (page) => {
      await page.goto('/settings/text-templates');
    },
    ready: (page) => page.getByRole('row', { name: /Kurz/ }),
  },
  {
    name: 'settings-layout',
    open: async (page) => {
      await page.goto('/settings/layout');
    },
    ready: (page) => page.getByRole('article', { name: /Rechnung RE-/ }),
  },
  {
    name: 'settings-units',
    open: async (page) => {
      await page.goto('/settings/units');
    },
    ready: (page) => page.getByRole('textbox', { name: 'Bezeichnung der Einheit 7' }),
  },
  {
    name: 'settings-members',
    open: async (page) => {
      await page.goto('/settings/members');
    },
    ready: (page) => page.getByRole('row', { name: /Kai Lorenz/ }),
  },
  {
    name: 'settings-changes',
    open: async (page) => {
      await page.goto('/settings/changes');
    },
    ready: (page) => page.getByRole('row', { name: /Briefpapier/ }).first(),
  },
  {
    name: 'categories',
    open: async (page) => {
      await page.goto('/settings/categories');
    },
    ready: (page) => page.getByRole('row', { name: /Hosting & Domains/ }),
  },
  {
    name: 'category-sheet',
    open: async (page) => {
      await page.goto('/settings/categories');
      await page.getByRole('button', { name: 'Kategorie anlegen' }).click();
    },
    ready: (page) => page.getByRole('dialog', { name: 'Kategorie anlegen' }),
  },
];

async function show(page: Page, spec: PageSpec): Promise<void> {
  await spec.open(page);
  await expect(spec.ready(page)).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate('document.fonts.ready.then(() => true)');
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });
    for (const spec of PAGES) {
      test(`${spec.name}: no accessibility violation (WCAG 2.1 AA)`, async ({ page }) => {
        await show(page, spec);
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

test.describe('reference images', () => {
  // The reference images were taken on macOS. Every platform draws text a little differently, so
  // the pixels are compared there only; the tests above open and check the same pages everywhere.
  test.skip(process.platform !== 'darwin', 'Reference images exist for macOS only.');
  test.use({ colorScheme: 'light' });
  for (const spec of PAGES) {
    test(`${spec.name}: looks as the reference image`, async ({ page }) => {
      await show(page, spec);
      const dates = page.locator('td, dd, time').filter({
        hasText: /^\s*\d{2}\.\d{2}\.(\d{4}|\d{2})(,?\s+\d{2}:\d{2})?\s*$/,
      });
      await expect(page).toHaveScreenshot(`${spec.name}-light.png`, {
        mask: [dates, page.locator('time')],
      });
    });
  }
});
