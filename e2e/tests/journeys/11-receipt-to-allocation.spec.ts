// A receipt from the file to the books: upload the PDF → fill in → split over two categories →
// write it in stone → the payment from the bank statement is assigned to it → the EÜR shows the
// expense. (The AI suggestion has its own journey.)
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import {
  berlinToday,
  ensureBankAccount,
  euerRow,
  german,
  importBankFile,
  runId,
} from '../support/ui.ts';
import { n26Csv } from '../../../scripts/demo-data/bank-files.ts';
import { inventedIban } from '../../../scripts/demo-data/iban.ts';
import { sampleReceiptPdf } from '../../../scripts/demo-data/sample-pdf.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const SUPPLIER = `Cloudhost Muster ${id} AG`;
const NUMBER = `CH-${id}`;
const TOTAL_CENTS = 4_760;
const year = Number(berlinToday().slice(0, 4));

test('the PDF is uploaded and split over two categories, then written in stone', async ({
  page,
}) => {
  await ensureCompanyReady(page);
  await page.goto('/receipts');
  await expect(page.getByRole('heading', { level: 1, name: 'Belege' })).toBeVisible();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'cloudhost.pdf',
      mimeType: 'application/pdf',
      buffer: sampleReceiptPdf({
        supplier: SUPPLIER,
        number: NUMBER,
        date: berlinToday(),
        grossCents: TOTAL_CENTS,
      }),
    });
  await expect(page).toHaveURL(/\/receipts\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('region', { name: 'Datei des Belegs' })).toBeVisible();

  await page.getByRole('textbox', { name: 'Gegenseite' }).fill(SUPPLIER);
  await page.getByRole('textbox', { name: 'Belegnummer' }).fill(NUMBER);
  await page.getByRole('textbox', { name: 'Belegdatum' }).fill(german(berlinToday()));

  const items = page.getByRole('list', { name: 'Positionen' }).getByRole('listitem');
  // With one position the fields are called "Kategorie" and "Betrag", with more "… · Position N".
  const pick = async (index: number, category: RegExp, amount: string) => {
    const item = items.nth(index);
    const label = (field: string) => new RegExp(`^${field}( · Position ${String(index + 1)})?$`);
    await item.getByRole('button', { name: label('Kategorie') }).click();
    await page.getByRole('option', { name: category }).click();
    const input = item.getByRole('textbox', { name: label('Betrag') });
    await input.fill(amount);
    await input.blur();
  };
  await pick(0, /^Hosting & Domains/, '30,00');
  await page.getByRole('button', { name: 'Betrag aufteilen' }).click();
  await expect(items).toHaveCount(2);
  await pick(1, /^Software, Abos & Lizenzen/, '17,60');
  await expect(page.getByRole('region', { name: 'Positionen' })).toContainText('47,60');

  await page.getByRole('button', { name: 'Festschreiben', exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('button', { name: 'Festschreiben', exact: true }).click();
  await expect(page.getByText('Festgeschrieben').first()).toBeVisible();
  // Written in stone: no input field of the form is left.
  await expect(page.getByRole('textbox', { name: 'Gegenseite' })).toHaveCount(0);
});

test('the payment is assigned to the receipt: it is paid and the EÜR shows the expense', async ({
  page,
}) => {
  const before = await euerRow(page, 'Summe Betriebsausgaben', year);
  await ensureBankAccount(page, { name: 'Geschäftskonto', iban: inventedIban(1_000_000_001) });
  await importBankFile(page, 'Geschäftskonto', {
    name: 'umsaetze-ausgaben.csv',
    mimeType: 'text/csv',
    content: n26Csv(
      [
        {
          date: berlinToday(),
          name: SUPPLIER,
          iban: inventedIban(3_000_000_003),
          reference: `${NUMBER} Hosting`,
          cents: -TOTAL_CENTS,
        },
      ],
      'Geschäftskonto',
    ),
  });

  await page.goto('/allocation');
  const row = page.getByRole('row', { name: new RegExp(`${SUPPLIER}.*${NUMBER}`) });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click();
  const suggestion = page.getByRole('region', { name: 'Vorschlag' });
  await expect(suggestion).toContainText(NUMBER);
  const assigned = page.waitForResponse(
    (response) =>
      response.url().includes('/allocation/allocations') && response.request().method() === 'POST',
  );
  await suggestion.getByRole('button', { name: 'Zuordnen', exact: true }).first().click();
  const response = await assigned;
  expect(response.status(), await response.text()).toBeLessThan(300);

  await expect
    .poll(async () => (await euerRow(page, 'Summe Betriebsausgaben', year)) - before, {
      timeout: 20_000,
      intervals: [500, 1000],
    })
    .toBe(TOTAL_CENTS);
});
