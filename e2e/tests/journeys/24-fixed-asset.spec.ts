// A fixed asset from a receipt item: the receipt (a laptop for 1.800 €) is written in stone, the
// item is kept as an asset, the depreciation of the year is booked – the register shows it and the
// EÜR counts the depreciation as an expense (R-AFA).
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { berlinToday, euerRow, german, runId } from '../support/ui.ts';
import { sampleReceiptPdf } from '../../../scripts/demo-data/sample-pdf.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const SUPPLIER = `Laptop Händler ${id} GmbH`;
const year = Number(berlinToday().slice(0, 4));
const state = { expensesBefore: 0 };

test('the receipt item becomes a fixed asset', async ({ page }) => {
  await ensureCompanyReady(page);
  state.expensesBefore = await euerRow(page, 'Summe Betriebsausgaben', year);

  await page.goto('/receipts');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'laptop.pdf',
      mimeType: 'application/pdf',
      buffer: sampleReceiptPdf({
        supplier: SUPPLIER,
        number: `LP-${id}`,
        date: berlinToday(),
        grossCents: 180_000,
      }),
    });
  await expect(page).toHaveURL(/\/receipts\/[0-9a-f-]{36}$/);
  await page.getByRole('textbox', { name: 'Gegenseite' }).fill(SUPPLIER);
  await page.getByRole('textbox', { name: 'Belegnummer' }).fill(`LP-${id}`);
  await page.getByRole('textbox', { name: 'Belegdatum' }).fill(german(berlinToday()));
  await page.getByRole('button', { name: 'Kategorie' }).click();
  await page.getByRole('option', { name: /^Abschreibung Hardware/ }).click();
  const amount = page.getByRole('textbox', { name: 'Betrag' });
  await amount.fill('1.800,00');
  await amount.blur();
  await page.getByRole('button', { name: 'Festschreiben', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Festschreiben', exact: true })
    .click();
  await expect(page.getByText('Festgeschrieben').first()).toBeVisible();

  await page
    .getByRole('region', { name: 'Anlagegüter' })
    .getByRole('link', {
      name: 'Als Anlagegut führen',
    })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Anlagegut anlegen' })).toBeVisible();
  // The name comes from the receipt; the proposal for computers is one year.
  await expect(page.getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue(SUPPLIER);
  await page.getByRole('button', { name: 'Computer-Hardware: 12 Monate' }).click();
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: SUPPLIER })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Abschreibung je Jahr' })).toContainText('1.800,00');
});

test('the depreciation of the year is booked: the register and the EÜR show it', async ({
  page,
}) => {
  await page.goto('/assets');
  const row = page.getByRole('row', { name: new RegExp(SUPPLIER) });
  await expect(row).toBeVisible();
  await expect(page.getByText(/noch nicht gebucht/)).toBeVisible();
  await page.getByRole('button', { name: 'Jetzt buchen' }).click();
  await expect(page.getByText(/noch nicht gebucht/)).toHaveCount(0);
  // Depreciation 1.800,00 €, book value at the end of the year 0,00 €.
  await expect(row).toContainText('1.800,00');
  const cells = await row.getByRole('cell').allInnerTexts();
  expect(cells.at(-1)).toMatch(/^0,00\s€$/);

  // ("Jetzt buchen" books every asset of the year that is still open – on a stack with other
  // assets the growth can be larger than this laptop alone.)
  expect(await euerRow(page, 'Summe Betriebsausgaben', year)).toBeGreaterThanOrEqual(
    state.expensesBefore + 180_000,
  );
});
