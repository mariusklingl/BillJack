// The GiroCode (payment QR code) on the invoice PDF follows the switch "GiroCode drucken" of the
// invoice: with it the PDF carries the code and is larger than without it, for the same content.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { createContact, fillInvoiceDraft, finalizeInvoice, runId } from '../support/ui.ts';

test.use({ storageState: storageStatePath('owner') });

async function pdfSize(page: Page): Promise<number> {
  const href = await page.getByRole('link', { name: 'PDF öffnen' }).getAttribute('href');
  const reply = await page.request.get(href ?? '');
  expect(reply.ok()).toBe(true);
  const bytes = await reply.body();
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  return bytes.length;
}

test('the payment code is on the PDF when the switch is on, and not when it is off', async ({
  page,
}) => {
  const id = runId();
  await ensureCompanyReady(page);
  const contact = `GiroCode Kunde ${id} GmbH`;
  await createContact(page, { name: contact, email: `girocode-${id}@kunde.example` });

  const sizes: Record<'on' | 'off', number> = { on: 0, off: 0 };
  for (const mode of ['on', 'off'] as const) {
    await fillInvoiceDraft(page, {
      contact,
      subject: `Projekt ${id}`,
      items: [{ title: 'Beratung', quantity: '1', price: '120' }],
    });
    const switchCode = page.getByRole('switch', { name: /^GiroCode drucken/ });
    await expect(switchCode).toBeChecked();
    if (mode === 'off') await switchCode.uncheck();
    await finalizeInvoice(page);
    sizes[mode] = await pdfSize(page);
  }
  expect(sizes.on).toBeGreaterThan(sizes.off);
});
