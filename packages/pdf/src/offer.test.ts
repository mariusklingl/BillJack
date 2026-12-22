// The offer sheet: the invoice layout with its own title and info block.
import { describe, expect, it } from 'vitest';
import { renderInvoicePdf, renderOfferPdf } from './index.ts';
import { draft, invoice, layout } from './testing/fixtures.ts';
import { readPdf } from './testing/pdf-reader.ts';

const offer = { ...invoice, number: 'AN-1001', dueDate: null, paymentTermDays: null };

describe('renderOfferPdf', () => {
  it('titles the sheet as an offer with its number, date and last valid day', async () => {
    const { text } = await readPdf(
      await renderOfferPdf({ document: offer, validUntil: '2027-07-14' }, layout),
    );
    expect(text).toContain('Angebot AN-1001');
    expect(text).toContain('Angebotsnr.');
    expect(text).toContain('Angebotsdatum');
    expect(text).toContain('Gültig bis');
    expect(text).toContain('14.07.2027');
    expect(text).not.toContain('Rechnung');
    expect(text).not.toContain('Fällig am');
  });

  it('marks a draft as a draft', async () => {
    const { text } = await readPdf(
      await renderOfferPdf({ document: { ...draft, dueDate: null }, validUntil: null }, layout),
    );
    expect(text).toContain('Angebot (Entwurf)');
    expect(text).not.toContain('Gültig bis');
  });

  it('is deterministic and leaves the invoice sheet as it was', async () => {
    const input = { document: offer, validUntil: '2027-07-14' };
    const a = await renderOfferPdf(input, layout);
    const b = await renderOfferPdf(input, layout);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const { text } = await readPdf(await renderInvoicePdf(invoice, layout));
    expect(text).toContain('Rechnungsnr.');
    expect(text).not.toContain('Angebot');
  });
});
