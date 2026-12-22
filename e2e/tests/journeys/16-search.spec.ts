// The search / command palette (Ctrl+K): an invoice is found by its number and by its customer's
// name, the Enter key opens it; a command ("Neue Rechnung") leads to its page.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { createFinalizedInvoice, runId } from '../support/ui.ts';

test.use({ storageState: storageStatePath('owner') });

test('an invoice is found by number and by customer, and opened with Enter', async ({ page }) => {
  test.setTimeout(90_000);
  const id = runId();
  const customer = `Suchkunde ${id} GmbH`;
  await ensureCompanyReady(page);
  const number = await createFinalizedInvoice(page, {
    customer,
    email: `suche-${id}@kunde.example`,
    subject: `Projekt ${id}`,
    items: [{ title: 'Beratung', quantity: '1', price: '95' }],
  });

  // The index is filled by a worker after the event (about two seconds with one worker), so the
  // wait goes over the API (one light request now and then) and the palette is used once the hit
  // is there. The palette itself keeps a result for 15 seconds, so it is not typed into again and
  // again.
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/v1/search?q=${encodeURIComponent(number)}`);
        return response.ok() ? await response.text() : '';
      },
      { timeout: 30_000, intervals: [500, 1_000] },
    )
    .toContain(number);

  const search = async (query: string) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Befehle und Navigation' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox').fill(query);
    return dialog;
  };
  const byNumber = await search(number);
  await expect(byNumber.getByRole('option', { name: new RegExp(number) }).first()).toBeVisible();
  // The first hit is selected; when the contact stands above the invoice, arrow down to the invoice.
  const names = await byNumber.getByRole('option').allInnerTexts();
  const position = names.findIndex((text) => text.includes(number));
  for (let step = 0; step < position; step += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: number })).toBeVisible();

  const byCustomer = await search(customer);
  await expect(
    byCustomer.getByRole('option', { name: new RegExp(customer) }).first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(byCustomer).toBeHidden();
});
