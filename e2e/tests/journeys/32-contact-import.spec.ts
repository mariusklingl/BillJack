// The takeover of contacts from a CSV file of another program: the columns have names of their
// own and are assigned by hand → the preview changes nothing → the import creates the contacts →
// the same file a second time creates none again.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { runId } from '../support/ui.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const FIRST = `Importkunde Alpha ${id} GmbH`;
const SECOND = `Importkunde Beta ${id} KG`;
const THIRD = `Importkunde Gamma ${id} e. K.`;
const FILE = {
  name: `kontakte-${id}.csv`,
  mimeType: 'text/csv',
  // Invented data; the column names are deliberately not the app's own words.
  buffer: Buffer.from(
    [
      'Kundschaft;Anschrift;Postleitzahl;Standort;Elektropost',
      `${FIRST};Hafenweg 1;24103;Kiel;alpha-${id}@importkunde.example`,
      `${SECOND};Marktplatz 2;23552;Lübeck;beta-${id}@importkunde.example`,
      `${THIRD};Dorfstraße 3;18055;Rostock;gamma-${id}@importkunde.example`,
      '',
    ].join('\n'),
    'utf8',
  ),
};

async function pickColumn(page: Page, field: string, column: string) {
  await page.getByRole('combobox', { name: field, exact: true }).click();
  await page.getByRole('option', { name: new RegExp(`^${column}`) }).click();
}

async function mapAndPreview(page: Page): Promise<void> {
  await page.goto('/settings/migration');
  await expect(page.getByRole('heading', { level: 1, name: 'Datenübernahme' })).toBeVisible();
  // The first upload field of the page is the one for contacts.
  await page.locator('input[type=file]').first().setInputFiles(FILE);
  await expect(page.getByRole('heading', { name: 'Datei', exact: true })).toBeVisible();
  await pickColumn(page, 'Firma', 'Kundschaft');
  await pickColumn(page, 'PLZ', 'Postleitzahl');
  await pickColumn(page, 'Ort', 'Standort');
  await pickColumn(page, 'E-Mail', 'Elektropost');
  // The street may take several columns: its first choice is "Straße, Spalte 1".
  await page.getByRole('combobox', { name: 'Straße, Spalte 1' }).click();
  await page.getByRole('option', { name: /^Anschrift/ }).click();
  await page.getByRole('button', { name: 'Vorschau' }).click();
}

test('the columns are assigned, the preview changes nothing, the import creates the contacts', async ({
  page,
}) => {
  await ensureCompanyReady(page);
  await mapAndPreview(page);
  await expect(page.getByText('Vorschau – es wurde nichts geändert')).toBeVisible();
  await expect(page.getByText('3 Zeilen: 3 neu, 0 schon da, 0 nicht lesbar.')).toBeVisible();

  // Nothing was written yet.
  const api = page.context().request;
  const before = await api.get('/api/v1/contacts?limit=200');
  expect(JSON.stringify(await before.json())).not.toContain(FIRST);

  await page.getByRole('button', { name: 'Jetzt übernehmen' }).click();
  await expect(page.getByRole('heading', { name: 'Übernommen' })).toBeVisible();
  await expect(page.getByText('3 Zeilen: 3 neu, 0 schon da, 0 nicht lesbar.')).toBeVisible();

  await page.goto('/contacts');
  for (const name of [FIRST, SECOND, THIRD]) {
    await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
  }
  await page.getByRole('row', { name: new RegExp(SECOND) }).click();
  await expect(page.getByRole('heading', { level: 1, name: SECOND })).toBeVisible();
  await expect(page.locator('main')).toContainText('Marktplatz 2');
  await expect(page.locator('main')).toContainText('23552');
  await expect(page.locator('main')).toContainText('Lübeck');
  await expect(page.locator('main')).toContainText(`beta-${id}@importkunde.example`);
});

test('the same file a second time creates nothing twice', async ({ page }) => {
  await mapAndPreview(page);
  await expect(page.getByText('3 Zeilen: 0 neu, 3 schon da, 0 nicht lesbar.')).toBeVisible();
  await expect(page.getByText('Name und PLZ gibt es schon.').first()).toBeVisible();
  // Nothing to create: there is no button to import.
  await expect(page.getByRole('button', { name: 'Jetzt übernehmen' })).toHaveCount(0);
  await expect(page.getByText('Nichts Neues zu übernehmen.')).toBeVisible();

  await page.goto('/contacts');
  await expect(page.getByRole('row', { name: new RegExp(FIRST) })).toHaveCount(1);
});
