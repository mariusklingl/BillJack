// Categories: the 31 start categories with the "not verified" hint, an own category
// with an EÜR line, the fixed line of a start category, a favourite that survives a reload.
import { expect, test, type Page } from '@playwright/test';
import { storageStatePath } from './support/accounts.ts';

test.describe.configure({ mode: 'serial' });
test.use({ storageState: storageStatePath('owner') });

test('R-EUR: 31 start categories, and the form is marked as not yet verified', async ({ page }) => {
  await page.goto('/settings/categories');
  await expect(page.getByRole('heading', { level: 1, name: 'Kategorien' })).toBeVisible();
  await expect(
    page.getByText(/Das Formular \d{4} ist noch nicht gegen den amtlichen Vordruck geprüft\./),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Bearbeiten: / })).toHaveCount(31);
  await expect(page.getByText('Start-Kategorie')).toHaveCount(31);
});

test('an own category with an EÜR line lands in its group', async ({ page }) => {
  await page.goto('/settings/categories');
  await page.getByRole('button', { name: 'Kategorie anlegen' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kategorie anlegen' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Zeitschriften-Abo Fachpresse');
  await sheet
    .getByRole('textbox', { name: 'Erklärung' })
    .fill('Fachzeitschriften für die Recherche.');
  await sheet.getByRole('combobox', { name: 'EÜR-Zeile' }).click();
  await page.getByRole('option').first().click();
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Kategorie angelegt', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Bearbeiten: / })).toHaveCount(32);
  const row = page.getByRole('row', { name: /Zeitschriften-Abo Fachpresse/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/Zeile \d+/);
  await expect(row).not.toContainText('Start-Kategorie');
});

test('a start category keeps its EÜR line, kind and line stay fixed', async ({ page }) => {
  await page.goto('/settings/categories');
  await page.getByRole('button', { name: 'Bearbeiten: Hosting & Domains' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kategorie bearbeiten' });
  await expect(
    sheet.getByText(/Das ist eine Start-Kategorie\. Art und EÜR-Zeile sind festgelegt/),
  ).toBeVisible();
  await expect(sheet.getByRole('combobox', { name: 'EÜR-Zeile' })).toBeDisabled();
  await expect(sheet.getByRole('combobox', { name: 'Art' })).toBeDisabled();
  // The name can be changed.
  await expect(sheet.getByRole('textbox', { name: 'Name' })).toBeEnabled();
  await sheet.getByRole('button', { name: 'Abbrechen' }).click();
});

async function favoritesOf(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const reply = await fetch('/api/v1/categories');
    const body = (await reply.json()) as { items: { name: string; isFavorite: boolean }[] };
    return body.items.filter((item) => item.isFavorite).map((item) => item.name);
  });
}

test('a favourite stays after a reload (the picker has no page yet: through the API of the page)', async ({
  page,
}) => {
  await page.goto('/settings/categories');
  expect(await favoritesOf(page)).toEqual([]);
  const status = await page.evaluate(async () => {
    const list = (await (await fetch('/api/v1/categories')).json()) as {
      items: { id: string; name: string }[];
    };
    const target = list.items.find((item) => item.name === 'Hosting & Domains');
    const reply = await fetch(`/api/v1/categories/${target?.id ?? ''}/favorite`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: true }),
    });
    return reply.status;
  });
  expect(status).toBe(200);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Kategorien' })).toBeVisible();
  expect(await favoritesOf(page)).toEqual(['Hosting & Domains']);
});
