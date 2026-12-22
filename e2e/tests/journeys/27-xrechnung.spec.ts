// The XRechnung of a finalized invoice: generated on request, a well-formed XML document that
// carries the invoice number and the total, and a download link that keeps working.
import { expect, test } from '../support/fixtures.ts';
import { storageStatePath } from '../support/accounts.ts';
import { ensureCompanyReady } from '../support/setup.ts';
import { createFinalizedInvoice, runId } from '../support/ui.ts';

test.use({ storageState: storageStatePath('owner') });

test('the XRechnung is generated from the finalized invoice and is well-formed XML', async ({
  page,
}) => {
  const id = runId();
  await ensureCompanyReady(page);
  const number = await createFinalizedInvoice(page, {
    customer: `XRechnung Kunde ${id} GmbH`,
    email: `xrechnung-${id}@kunde.example`,
    subject: `Projekt ${id}`,
    items: [{ title: 'Beratung', quantity: '2', price: '155' }],
  });
  const card = page.getByRole('region', { name: 'E-Rechnung' });
  await expect(card).toContainText('Ohne amtliche Validierung geprüft.');
  await card.getByRole('button', { name: 'XRechnung erzeugen' }).click();
  const download = card.getByRole('link', { name: /XRechnung \(XML\)/ });
  await expect(download).toBeVisible();

  const href = await download.getAttribute('href');
  expect(href).toMatch(/^\/api\/v1\/invoices\/[0-9a-f-]{36}\//);
  const reply = await page.request.get(href ?? '');
  expect(reply.ok()).toBe(true);
  expect(reply.headers()['content-type']).toContain('xml');
  const xml = await reply.text();
  expect(xml.startsWith('<?xml')).toBe(true);
  // Well-formed: the browser's own parser accepts it.
  const errors = await page.evaluate((source) => {
    const parser = new (
      globalThis as unknown as {
        DOMParser: new () => {
          parseFromString(
            text: string,
            type: string,
          ): { getElementsByTagName(name: string): { length: number } };
        };
      }
    ).DOMParser();
    return parser.parseFromString(source, 'application/xml').getElementsByTagName('parsererror')
      .length;
  }, xml);
  expect(errors).toBe(0);
  expect(xml).toContain('CrossIndustryInvoice');
  expect(xml).toContain(number);
  expect(xml).toContain('310.00');
  expect(xml).toContain('Kleinunternehmer');
});
