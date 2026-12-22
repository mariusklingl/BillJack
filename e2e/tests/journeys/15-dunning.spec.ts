// An overdue invoice appears in the dunning list with the step that is due. The letter is written
// with its own PDF – and nothing is sent: the mail view opens, the customer's mailbox stays empty
// until "Senden" is pressed (R-MAHN-01: no fee, no interest unless typed in).
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady, ensureMailAccount } from '../support/setup.ts';
import { berlinToday, createFinalizedInvoice, runId } from '../support/ui.ts';
import { mailsTo } from '../support/mailpit.ts';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ storageState: storageStatePath('owner') });

const id = runId();
const EMAIL = `mahn-${id}@kunde.example`;
const state = { number: '' };

test('an invoice that is overdue since weeks is listed with the due step', async ({ page }) => {
  await ensureCompanyReady(page);
  await ensureMailAccount(page);
  state.number = await createFinalizedInvoice(page, {
    customer: `Mahn Kunde ${id} GmbH`,
    email: EMAIL,
    subject: `Projekt ${id}`,
    items: [{ title: 'Beratung', quantity: '1', price: '300' }],
    invoiceDate: berlinToday(-40),
    termDays: '7',
  });
  await page.goto('/dunning');
  const row = page.getByRole('row', { name: new RegExp(state.number) });
  await expect(row).toContainText('Noch nichts');
  // Without an earlier letter the first step is the reminder, then one level at a time.
  await expect(row).toContainText('Zahlungserinnerung');
  await expect(row).toContainText('300,00 €');
});

test('the letter is written with a PDF and nothing is sent by itself', async ({ page }) => {
  await page.goto('/dunning');
  await page.getByRole('button', { name: `Schreiben erstellen: ${state.number}` }).click();
  const dialog = page.getByRole('dialog', { name: `Schreiben erstellen · ${state.number}` });
  await expect(dialog.getByText('Zu zahlen: 300,00 €')).toBeVisible();
  await dialog.getByRole('button', { name: 'Erstellen' }).click();

  // The mail view opens with the letter as attachment (the frozen PDF) – but sending is the
  // next, separate step.
  await expect(dialog).toBeHidden();
  const send = page.getByRole('dialog', { name: 'Per E-Mail senden' });
  await expect(send).toBeVisible();
  await expect(send).toContainText(
    new RegExp(`Zahlungserinnerung ${state.number}\\.pdf · \\d+ KB`),
  );
  await expect(send.getByRole('textbox', { name: /^An/ })).toHaveValue(EMAIL);
  await send.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(send).toBeHidden();

  // Nothing went out: no mail reached the customer's mailbox.
  expect(await mailsTo(EMAIL)).toHaveLength(0);
});
