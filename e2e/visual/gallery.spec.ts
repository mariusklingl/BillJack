// One screenshot and one axe run per gallery page and colour scheme. A building block that is
// added with a `<Name>.gallery.tsx` is picked up here without touching this file.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const uiRoot = path.join(import.meta.dirname, '..', '..', 'apps', 'web', 'src', 'ui');
const LEVELS = ['primitives', 'patterns', 'layouts'];

/** Same rule as ui/gallery/registry.ts (`ButtonSplit` → `button-split`). */
function toSlug(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .toLowerCase();
}

function gallerySlugs(): string[] {
  return LEVELS.flatMap((level) => {
    const levelDir = path.join(uiRoot, level);
    if (!existsSync(levelDir)) return [];
    return readdirSync(levelDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((folder) =>
        readdirSync(path.join(levelDir, folder.name))
          .filter((file) => file.endsWith('.gallery.tsx'))
          .map((file) => {
            const source = readFileSync(path.join(levelDir, folder.name, file), 'utf8');
            const name = /defineGallery\(\{\s*name:\s*'([^']+)'/.exec(source)?.[1];
            if (!name) throw new Error(`${file}: no gallery name found`);
            return toSlug(name);
          }),
      );
  });
}

async function openGallery(page: Page, slug: string): Promise<void> {
  await page.goto(`/dev/ui/${slug}`);
  await expect(page.locator('[data-gallery-page]')).toBeVisible();
  await page.evaluate('document.fonts.ready.then(() => true)');
}

const slugs = gallerySlugs();

test('the gallery lists the building blocks', () => {
  expect(slugs.length).toBeGreaterThan(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });

    for (const slug of slugs) {
      test(`${slug}: looks as the reference image`, async ({ page }) => {
        await openGallery(page, slug);
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        await expect(page.locator('[data-gallery-page]')).toHaveScreenshot(`${slug}-${scheme}.png`);
      });

      test(`${slug}: has no accessibility violation (WCAG 2.1 AA)`, async ({ page }) => {
        await openGallery(page, slug);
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
