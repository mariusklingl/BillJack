// A paid invoice is cancelled: the cancellation invoice (own number, in stone at once) turns the
// payment into a refund that is due; the refund from the bank statement is assigned to it. The
// original is never changed – the correction is a new document.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import {
  acceptSuggestionFor,
  berlinToday,
  createFinalizedInvoice,
  euerRow,
  importRows,
  runId,
} from '../support/ui.ts';
import { inventedIban } from '../../../scripts/demo-data/iban.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const CUSTOMER = `Storno Kunde ${id} GmbH`;
const state = { number: '', correction: '', euerBefore: 0 };
const year = Number(berlinToday().slice(0, 4));

test('a paid invoice is cancelled with a reason: the refund is due, the original stays', async ({
  page,
  guard,
}) => {
  await ensureCompanyReady(page);
  state.euerBefore = await euerRow(page, 'Summe Betriebseinnahmen', year);
  state.number = await createFinalizedInvoice(page, {
    customer: CUSTOMER,
    email: `storno-${id}@kunde.example`,
    subject: `Projekt ${id}`,
    items: [{ title: 'Beratung', quantity: '1', price: '500' }],
  });
  await importRows(page, [
    {
      date: berlinToday(),
      name: CUSTOMER,
      iban: inventedIban(2_000_000_002),
      reference: state.number,
      cents: 50_000,
    },
  ]);
  await acceptSuggestionFor(page, guard, new RegExp(state.number));

  await page.goto('/invoices');
  await page.getByRole('row', { name: new RegExp(state.number) }).click();
  await expect(page.getByRole('heading', { level: 1, name: state.number })).toBeVisible();
  await expect(page.getByText('Bezahlt', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Stornieren' }).click();

  const dialog = page.getByRole('alertdialog', { name: `Rechnung ${state.number} stornieren?` });
  // The reason is a duty: without it the button does nothing but explain.
  await dialog.getByRole('button', { name: 'Stornorechnung erstellen' }).click();
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('textbox', { name: 'Grund des Stornos' })
    .fill('Auftrag wurde zurückgezogen');
  await expect(dialog.getByText('Erstattung fällig: 500,00 €')).toBeVisible();
  await dialog.getByRole('button', { name: 'Stornorechnung erstellen' }).click();

  // The page stays on the original: it is locked now and lists the cancellation invoice.
  await expect(page.getByText('Gesperrt: Diese Rechnung ist storniert.')).toBeVisible();
  const corrections = page.getByRole('region', { name: 'Korrekturen' });
  await expect(corrections).toContainText('Erstattung fällig');
  const link = corrections.getByRole('link', { name: /^RK-\d+$/ });
  state.correction = (await link.innerText()).trim();
  expect(state.correction).not.toBe(state.number);
  // The original stays as it was: same number, still the full amount, nothing to change.
  await expect(page.getByRole('heading', { level: 1, name: state.number })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stornieren' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Korrigieren' })).toHaveCount(0);

  await link.click();
  await expect(page).toHaveURL(/\/corrections\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: state.correction })).toBeVisible();
});

test('the refund from the statement is assigned to the cancellation, the EÜR is back at zero', async ({
  page,
  guard,
}) => {
  await importRows(page, [
    {
      date: berlinToday(),
      name: CUSTOMER,
      iban: inventedIban(2_000_000_002),
      reference: `Erstattung ${state.correction}`,
      cents: -50_000,
    },
  ]);
  await acceptSuggestionFor(page, guard, new RegExp(`${CUSTOMER}.*Erstattung`));
  await page.goto('/invoices');
  await page.getByRole('row', { name: new RegExp(state.number) }).click();
  const corrections = page.getByRole('region', { name: 'Korrekturen' });
  await expect(corrections).toContainText(state.correction);
  await expect(corrections).not.toContainText('Erstattung fällig');
  // Payment and refund cancel out: the year's income is where it was before the invoice.
  expect(await euerRow(page, 'Summe Betriebseinnahmen', year)).toBe(state.euerBefore);
});
