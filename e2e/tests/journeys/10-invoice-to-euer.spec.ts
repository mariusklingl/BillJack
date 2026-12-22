// The main line of the app in one journey: write an invoice → write it in stone → send it (the
// mail with the PDF reaches the mail catcher) → import the bank statement → assign the payment →
// the invoice is paid and the EÜR shows the amount.
import { attachmentOf, waitForMail } from '../support/mailpit.ts';
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady, ensureMailAccount } from '../support/setup.ts';
import {
  berlinToday,
  createContact,
  ensureBankAccount,
  euerRow,
  fillInvoiceDraft,
  finalizeInvoice,
  importBankFile,
  runId,
} from '../support/ui.ts';
import { n26Csv } from '../../../scripts/demo-data/bank-files.ts';
import { inventedIban } from '../../../scripts/demo-data/iban.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const CUSTOMER = `Hafenlicht Verlag ${id} GmbH`;
const CUSTOMER_MAIL = `einkauf-${id}@hafenlicht.example`;
const TOTAL_CENTS = 109_000; // 2 × 450,00 € + 1 × 190,00 €
const state: { number: string; year: number } = {
  number: '',
  year: Number(berlinToday().slice(0, 4)),
};

test('company, mailbox and customer are ready', async ({ page }) => {
  await ensureCompanyReady(page);
  await ensureMailAccount(page);
  await createContact(page, { name: CUSTOMER, email: CUSTOMER_MAIL });
});

test('an invoice with two items is written and written in stone with the next number', async ({
  page,
}) => {
  await fillInvoiceDraft(page, {
    contact: CUSTOMER,
    subject: `Relaunch ${id}`,
    items: [
      { title: 'Relaunch Unternehmensseite', quantity: '2', price: '450' },
      { title: 'Wartungspauschale', quantity: '1', price: '190' },
    ],
  });
  await expect(
    page.getByRole('definition').filter({ hasText: '1.090,00 €' }).first(),
  ).toBeVisible();
  state.number = await finalizeInvoice(page);
  await expect(page.getByRole('region', { name: 'Angaben zur Rechnung' })).toContainText(
    '1.090,00 €',
  );
  await expect(page.getByRole('link', { name: 'PDF öffnen' })).toBeVisible();
  // No way to change it any more.
  await expect(page.getByRole('button', { name: 'Festschreiben …' })).toHaveCount(0);
});

test('the invoice is sent: the mail has the PDF attached and the log shows it', async ({
  page,
}) => {
  await page.goto('/invoices');
  await page.getByRole('row', { name: new RegExp(state.number) }).click();
  await page.getByRole('button', { name: 'Senden' }).click();
  const dialog = page.getByRole('dialog', { name: 'Per E-Mail senden' });
  await expect(dialog.getByRole('textbox', { name: 'An' })).toHaveValue(CUSTOMER_MAIL);
  await expect(dialog.getByRole('textbox', { name: 'Betreff' })).toHaveValue(
    new RegExp(`Rechnung ${state.number}`),
  );
  await dialog.getByRole('button', { name: 'Senden' }).click();

  const mail = await waitForMail(CUSTOMER_MAIL, state.number);
  expect(mail.Attachments).toHaveLength(1);
  const attachment = mail.Attachments[0];
  expect(attachment?.ContentType).toBe('application/pdf');
  expect(attachment?.FileName).toContain(state.number);
  const bytes = await attachmentOf(mail, attachment?.PartID ?? '');
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(mail.Text).toContain('1.090,00');

  await expect(
    page
      .getByRole('region', { name: 'Versand' })
      .getByText(/Gesendet|gesendet/)
      .first(),
  ).toBeVisible({ timeout: 30_000 });
});

test('the bank statement is imported, the payment assigned: the invoice is paid, the EÜR grows', async ({
  page,
}) => {
  const before = await euerRow(page, 'Summe Betriebseinnahmen', state.year);
  const iban = inventedIban(1_000_000_001);
  await ensureBankAccount(page, { name: 'Geschäftskonto', iban });
  const csv = n26Csv(
    [
      {
        date: berlinToday(),
        name: CUSTOMER,
        iban: inventedIban(2_000_000_002),
        reference: `${state.number} Relaunch`,
        cents: TOTAL_CENTS,
      },
    ],
    'Geschäftskonto',
  );
  await importBankFile(page, 'Geschäftskonto', {
    name: 'umsaetze.csv',
    mimeType: 'text/csv',
    content: csv,
  });

  await page.goto('/allocation');
  const row = page.getByRole('row', { name: new RegExp(`${CUSTOMER}.*${state.number}`) });
  await row.click();
  const suggestion = page.getByRole('region', { name: 'Vorschlag' });
  // The invoice number in the reference makes this the one safe suggestion, listed first.
  await expect(suggestion).toContainText(`Rechnung ${state.number}`);
  await expect(suggestion.getByText('sicher', { exact: true })).toBeVisible();
  await suggestion.getByRole('button', { name: 'Zuordnen', exact: true }).first().click();
  await expect(page.getByText(/zugeordnet/i).first()).toBeVisible();

  await page.goto('/invoices');
  await page.getByRole('row', { name: new RegExp(state.number) }).click();
  await expect(page.getByRole('heading', { level: 1, name: state.number })).toBeVisible();
  await expect(page.getByText('Bezahlt', { exact: true }).first()).toBeVisible();

  const after = await euerRow(page, 'Summe Betriebseinnahmen', state.year);
  expect(after - before).toBe(TOTAL_CENTS);
});
