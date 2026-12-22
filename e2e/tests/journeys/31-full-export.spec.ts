// The full export: an invoice and a receipt exist → the owner starts the export (after the fresh
// confirmation the app asks for) → the job is built in the background → the archive is downloaded
// once → it holds the manifest, the tables with the invoice and the receipt and both files.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import {
  berlinToday,
  confirmIdentity,
  createFinalizedInvoice,
  german,
  runId,
} from '../support/ui.ts';
import { readZip } from '../support/zip.ts';
import { sampleReceiptPdf } from '../../../scripts/demo-data/sample-pdf.ts';

test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const CUSTOMER = `Exportkunde ${id} GmbH`;
const SUPPLIER = `Exportlieferant ${id} AG`;
const RECEIPT_NUMBER = `EX-${id}`;
const state: { invoiceNumber: string; archive: Buffer | null } = {
  invoiceNumber: '',
  archive: null,
};

test('an invoice and a receipt are written in stone', async ({ page }) => {
  await ensureCompanyReady(page);
  state.invoiceNumber = await createFinalizedInvoice(page, {
    customer: CUSTOMER,
    email: `einkauf-${id}@exportkunde.example`,
    subject: `Export ${id}`,
    items: [{ title: 'Beratung für den Export', quantity: '1', price: '120' }],
  });

  await page.goto('/receipts');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'export-beleg.pdf',
      mimeType: 'application/pdf',
      buffer: sampleReceiptPdf({
        supplier: SUPPLIER,
        number: RECEIPT_NUMBER,
        date: berlinToday(),
        grossCents: 3_570,
      }),
    });
  await expect(page).toHaveURL(/\/receipts\/[0-9a-f-]{36}$/);
  await page.getByRole('textbox', { name: 'Gegenseite' }).fill(SUPPLIER);
  await page.getByRole('textbox', { name: 'Belegnummer' }).fill(RECEIPT_NUMBER);
  await page.getByRole('textbox', { name: 'Belegdatum' }).fill(german(berlinToday()));
  await page.getByRole('button', { name: /^Kategorie/ }).click();
  await page.getByRole('option', { name: /^Hosting & Domains/ }).click();
  const amount = page.getByRole('textbox', { name: /^Betrag/ });
  await amount.fill('35,70');
  await amount.blur();
  await page.getByRole('button', { name: 'Festschreiben', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Festschreiben', exact: true })
    .click();
  await expect(page.getByText('Festgeschrieben').first()).toBeVisible();
});

test('the full export is started, built and downloaded', async ({ page }) => {
  await page.goto('/settings/export');
  await expect(page.getByRole('heading', { level: 1, name: 'Export' })).toBeVisible();
  await page.getByRole('button', { name: 'Gesamtexport erstellen' }).click();
  // Starting needs a fresh confirmation (password + code); then the job is queued.
  await confirmIdentity(page, page.getByText('Export gestartet', { exact: true }));
  await expect(page.getByText('Export gestartet', { exact: true })).toBeVisible();

  // The newest archive that is ready and not yet fetched (older runs on the same stack left theirs).
  const ready = page
    .getByRole('table', { name: 'Exporte' })
    .getByRole('row')
    .filter({ hasText: 'Gesamtexport' })
    .filter({ has: page.getByRole('button', { name: 'Herunterladen' }) });
  await expect(ready.first()).toBeVisible({ timeout: 60_000 });
  const download = page.waitForEvent('download');
  await ready.first().getByRole('button', { name: 'Herunterladen' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('billjack-export.zip');
  const path = await file.path();
  const { readFileSync } = await import('node:fs');
  state.archive = readFileSync(path);
  // Each archive can be fetched once: the row says so.
  await expect(
    page
      .getByRole('table', { name: 'Exporte' })
      .getByRole('row')
      .filter({ hasText: 'Heruntergeladen' })
      .first(),
  ).toBeVisible();
});

test('the archive holds the manifest, the invoice, the receipt and both files', () => {
  expect(state.archive).not.toBeNull();
  const entries = readZip(state.archive as Buffer);
  const names = entries.map((entry) => entry.name);
  expect(names).toContain('manifest.json');
  expect(names).toContain('LIESMICH.txt');
  const manifest = JSON.parse(
    entries.find((entry) => entry.name === 'manifest.json')?.bytes.toString('utf8') ?? '{}',
  ) as { format: string; kind: string; tables: { path: string; rows: number }[] };
  expect(manifest.format).toBe('billjack-export');
  expect(manifest.kind).toBe('full');
  expect(manifest.tables.length).toBeGreaterThan(5);

  const tables = entries.filter((entry) => /^daten\/.+\.csv$/.test(entry.name));
  const holding = (needle: string): string[] =>
    tables.filter((entry) => entry.bytes.toString('utf8').includes(needle)).map((e) => e.name);
  expect(holding(state.invoiceNumber).some((name) => name.includes('invoices'))).toBe(true);
  expect(holding(RECEIPT_NUMBER).some((name) => name.includes('receipts'))).toBe(true);
  // The stored files: the invoice PDF and the receipt PDF (every file once, under its ID).
  const pdfs = entries.filter((entry) => /^dateien\/.+\.pdf$/i.test(entry.name));
  expect(pdfs.length).toBeGreaterThanOrEqual(2);
  expect(pdfs.some((entry) => entry.name.includes('export-beleg'))).toBe(true);
  // No secret in the archive: no field of the mailbox or AI key tables.
  expect(names.some((name) => /secret|password/i.test(name))).toBe(false);
});
