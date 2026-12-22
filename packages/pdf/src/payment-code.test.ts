// R-PAY-01: the GiroCode on the sheet. The QR code is drawn from the payload it is given and from
// nothing else; without one the document is byte for byte what it was before the feature.
import type { DocumentSnapshot } from '@billjack/contracts';
import { buildEpcPayload, documentPaymentCode, formatMoney } from '@billjack/domain';
import { describe, expect, it } from 'vitest';
import { renderInvoicePdf } from './index.ts';
import { qrMatrix, qrPath } from './qr.ts';
import { cancellation, draft, invoice, invoiceWithItems, layout } from './testing/fixtures.ts';
import { pngLogo } from './testing/logo.ts';
import { readPdf } from './testing/pdf-reader.ts';

const CAPTION = 'Mit der Banking-App scannen';
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
const codeOf = (document: DocumentSnapshot, enabled = true) =>
  documentPaymentCode(document, { enabled });

describe('R-PAY-01: without a code nothing changes', () => {
  it('no code, `null` and an omitted field give the same bytes', async () => {
    const without = await renderInvoicePdf(invoice, layout);
    expect(same(without, await renderInvoicePdf(invoice, layout, { logo: null }))).toBe(true);
    expect(
      same(without, await renderInvoicePdf(invoice, layout, { logo: null, paymentCode: null })),
    ).toBe(true);
    const withLogo = await renderInvoicePdf(invoice, layout, { logo: pngLogo });
    expect(
      same(withLogo, await renderInvoicePdf(invoice, layout, { logo: pngLogo, paymentCode: null })),
    ).toBe(true);
  });

  it('a code changes the bytes, the same code gives the same bytes', async () => {
    const assets = { logo: null, paymentCode: codeOf(invoice) };
    const first = await renderInvoicePdf(invoice, layout, assets);
    expect(same(first, await renderInvoicePdf(invoice, layout, assets))).toBe(true);
    expect(same(first, await renderInvoicePdf(invoice, layout))).toBe(false);
  });
});

describe('R-PAY-01: the code on the sheet', () => {
  it('stands below the table next to the total, with its line, drawn as paths (no image)', async () => {
    const plain = await readPdf(await renderInvoicePdf(invoice, layout));
    const withCode = await readPdf(
      await renderInvoicePdf(invoice, layout, { logo: null, paymentCode: codeOf(invoice) }),
    );
    const page = withCode.pages[0]!;
    expect(withCode.pages).toHaveLength(1);
    expect(page.images).toBe(0);
    expect(page.pathOperators).toBeGreaterThan(plain.pages[0]!.pathOperators);
    const caption = page.runs.find((run) => run.text === CAPTION)!;
    const total = page.runs.find((run) => run.text === 'Gesamtbetrag')!;
    const lastItem = page.runs.find((run) => run.text === 'Website-Pflege')!;
    expect(caption).toBeDefined();
    // Left of the total, below the item table, inside the text area (25 … 190 mm).
    expect(caption.rightMm).toBeLessThan(total.leftMm);
    expect(caption.leftMm).toBeGreaterThan(25);
    expect(caption.baselineMm).toBeGreaterThan(lastItem.baselineMm);
    // The code (about 28 mm plus quiet zone) lies between the total and its caption.
    expect(caption.baselineMm - total.baselineMm).toBeGreaterThan(25);
    expect(caption.baselineMm - total.baselineMm).toBeLessThan(40);
    expect(plain.text).not.toContain(CAPTION);
  });

  it('on a document of several pages it stands once, on the page of the total', async () => {
    const document = invoiceWithItems(24);
    const { pages } = await readPdf(
      await renderInvoicePdf(document, layout, { logo: null, paymentCode: codeOf(document) }),
    );
    const withCaption = pages.filter((page) => page.text.includes(CAPTION));
    expect(withCaption).toHaveLength(1);
    expect(withCaption[0]!.text).toContain('Gesamtbetrag');
  });

  it('the amount in the code is the total printed on the sheet – one snapshot for both', async () => {
    const code = codeOf(invoice)!;
    const { text } = await readPdf(
      await renderInvoicePdf(invoice, layout, { logo: null, paymentCode: code }),
    );
    const [euros, cents] = code.payload.split('\n')[7]!.replace('EUR', '').split('.');
    expect(`${euros!},${cents!} €`).toBe(formatMoney(invoice.grossCents).replace('\u00a0', ' '));
    expect(text).toContain(`Gesamtbetrag ${euros!},${cents!} €`);
    expect(code.payload.split('\n')[6]).toBe(invoice.issuer.bank!.iban);
    expect(code.payload.split('\n')[10]).toBe(invoice.number);
  });
});

describe('R-PAY-01: which documents carry the block (decision 4)', () => {
  const zero: DocumentSnapshot = { ...invoice, grossCents: 0, netCents: 0, subtotalCents: 0 };
  const noBank: DocumentSnapshot = { ...invoice, issuer: { ...invoice.issuer, bank: null } };
  const badIban: DocumentSnapshot = {
    ...invoice,
    issuer: {
      ...invoice.issuer,
      bank: { ...invoice.issuer.bank!, iban: 'DE88370400440532013000' },
    },
  };

  it.each([
    ['a finalized invoice', invoice, true, true],
    ['the switch is off', invoice, false, false],
    ['a draft', draft, true, false],
    ['a cancellation', cancellation, true, false],
    ['a total of 0', zero, true, false],
    ['no bank account', noBank, true, false],
    ['an invalid IBAN', badIban, true, false],
  ])('%s → block %s', async (_case, document, enabled, expected) => {
    const paymentCode = codeOf(document, enabled);
    expect(paymentCode !== null).toBe(expected);
    const { text } = await readPdf(
      await renderInvoicePdf(document, layout, { logo: null, paymentCode }),
    );
    expect(text.includes(CAPTION)).toBe(expected);
  });
});

describe('R-PAY-01: the QR matrix', () => {
  it('error correction M fits the longest payload in version 13 at most (69 modules)', () => {
    const payload = buildEpcPayload({
      name: 'N'.repeat(70),
      iban: 'DE89370400440532013000',
      bic: 'BJEXDE2KXXX',
      amountCents: 99_999_999_999,
      remittance: 'ü'.repeat(104),
    })!;
    expect(new TextEncoder().encode(payload).length).toBeLessThanOrEqual(331);
    const { size } = qrMatrix(payload);
    expect((size - 17) % 4).toBe(0);
    expect(size).toBeLessThanOrEqual(17 + 4 * 13);
  });

  it('the path covers exactly the dark modules, shifted by the quiet zone', () => {
    const matrix = qrMatrix(codeOf(invoice)!.payload);
    let dark = 0;
    for (let row = 0; row < matrix.size; row += 1) {
      for (let column = 0; column < matrix.size; column += 1) {
        if (matrix.isDark(row, column)) dark += 1;
      }
    }
    const runs = [...qrPath(matrix, 4).matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/gu)];
    expect(runs.reduce((sum, run) => sum + Number(run[3]), 0)).toBe(dark);
    // The finder pattern in the top left corner starts at the quiet zone: 7 dark modules.
    expect(runs[0]!.slice(1)).toEqual(['4', '4', '7', '7']);
  });

  it('umlauts are written as UTF-8 bytes: a longer code than the same text in ASCII', () => {
    // 150 two-byte characters need more room than 150 one-byte ones.
    expect(qrMatrix('ü'.repeat(150)).size).toBeGreaterThan(qrMatrix('u'.repeat(150)).size);
  });
});
