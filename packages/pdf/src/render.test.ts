import { crc32 } from 'node:zlib';
import { formatMoney } from '@billjack/domain';
import { describe, expect, it } from 'vitest';
import { renderInvoicePdf } from './index.ts';
import {
  cancellation,
  draft,
  foreignInvoice,
  invoice,
  invoiceWithItems,
  layout,
  makeItem,
  specialCharacters,
  withItems,
} from './testing/fixtures.ts';
import { jpegLogo, pngLogo } from './testing/logo.ts';
import { countOf, readPdf } from './testing/pdf-reader.ts';

const render = async (...args: Parameters<typeof renderInvoicePdf>) =>
  readPdf(await renderInvoicePdf(...args));
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

describe('address field and info block (DIN 5008 form B)', () => {
  it('puts the recipient into the window, the return line above it, the info block to the right', async () => {
    const { pages } = await render(invoice, layout);
    const runs = pages[0]!.runs;
    const name = runs.find((run) => run.text === 'Tischlerei Holzwerk GmbH')!;
    const returnLine = runs.find((run) =>
      run.text.startsWith('Nordlicht Webstudio · Hafenstraße'),
    )!;
    const label = runs.find((run) => run.text === 'Rechnungsnr.')!;
    expect(name.leftMm).toBeGreaterThan(24);
    expect(name.leftMm).toBeLessThan(26);
    expect(name.baselineMm).toBeGreaterThan(45);
    expect(name.baselineMm).toBeLessThan(90);
    expect(returnLine.baselineMm).toBeLessThan(name.baselineMm);
    expect(returnLine.baselineMm).toBeGreaterThan(45);
    expect(label.leftMm).toBeGreaterThan(124);
    expect(label.leftMm).toBeLessThan(126);
    expect(label.baselineMm).toBeGreaterThan(45);
  });

  it('names a foreign country in German, but not Germany', async () => {
    expect((await render(foreignInvoice, layout)).text).toContain('FRANKREICH');
    expect((await render(invoice, layout)).text).not.toContain('DEUTSCHLAND');
  });

  it('shows the return line only when the layout asks for it', async () => {
    const { text } = await render(invoice, { ...layout, returnAddressLine: false });
    expect(text).not.toContain('Nordlicht Webstudio · Hafenstraße');
  });
});

describe('pages', () => {
  it('one item gives one page without a page number', async () => {
    const { pages, text } = await render(invoice, layout);
    expect(pages).toHaveLength(1);
    expect(text).not.toContain('Seite');
  });

  it.each([
    [24, 2],
    [80, 5],
  ])('%i items give %i pages with number, header and footer on each', async (count, expected) => {
    const { pages } = await render(invoiceWithItems(count), layout);
    expect(pages).toHaveLength(expected);
    pages.forEach((page, index) => {
      expect(page.text).toContain(`Seite ${index + 1} von ${expected}`);
      expect(page.text).toContain('IBAN DE89 3704 0044 0532 0130 00');
      if (page.text.includes('Leistung Nr.')) {
        expect(page.text).toContain('Pos. Bezeichnung Menge Einheit Einzelpreis Betrag');
      }
    });
    // Only the first page carries the address field; the later ones a small header.
    expect(pages[1]!.text).not.toContain('Tischlerei Holzwerk GmbH');
    expect(pages[1]!.text).toContain('Rechnung RE-1001');
  });

  it('60 items: every name once, the total once, nothing torn', async () => {
    const document = invoiceWithItems(60);
    const { text } = await render(document, layout);
    for (let position = 1; position <= 60; position += 1) {
      expect(text.match(new RegExp(`Leistung Nr\\. ${position}(?!\\d)`, 'gu'))).toHaveLength(1);
    }
    expect(countOf(text, formatMoney(document.grossCents).replace('\u00a0', ' '))).toBe(1);
    expect(countOf(text, 'Gesamtbetrag')).toBe(1);
  });

  it('keeps the total, the notices and the closing text together after the last item', async () => {
    const { pages } = await render(invoiceWithItems(60), layout);
    const last = pages[pages.length - 1]!;
    expect(last.text).toMatch(/Leistung Nr\. 60[\s\S]*Gesamtbetrag[\s\S]*§ 19 UStG/u);
  });
});

describe('characters', () => {
  it('returns special characters as text', async () => {
    const { text } = await render(specialCharacters, layout);
    for (const part of [
      'Größe',
      'Maß',
      '€',
      '§ 19',
      '–',
      '„Zitat“',
      'é',
      'ñ',
      'ß',
      'Ł',
      'Ż',
      'Č',
      'š', // Latin Extended falls back glyph by glyph
    ]) {
      expect(text).toContain(part);
    }
  });

  it('sets text as text: markup and braces stay as written', async () => {
    const document = withItems(invoice, [makeItem(1, { name: '<b>fett</b> {{x}} \\(a\\)' })]);
    expect((await render(document, layout)).text).toContain('<b>fett</b> {{x}} \\(a\\)');
  });
});

describe('R-KU-02 and R-KU-10', () => {
  it('R-KU-02: the notice follows the total; no tax line, no tax word, no percent sign', async () => {
    const { text } = await render(invoice, layout);
    expect(text.indexOf('§ 19 UStG')).toBeGreaterThan(text.indexOf('Gesamtbetrag'));
    expect(text).not.toMatch(/MwSt|Umsatzsteuer\s+\d|Netto|Brutto/u);
    expect(text).not.toMatch(/USt(?!-IdNr|G)/u);
    expect(text).not.toContain('%');
  });

  it('R-KU-10: EU B2B shows the notice and the customer VAT id, a domestic invoice does not', async () => {
    const { text } = await render(foreignInvoice, layout);
    expect(text).toContain(
      'Nicht im Inland steuerbare Leistung. Steuerschuldnerschaft des Leistungsempfängers.',
    );
    expect(text).toContain('Ihre USt-IdNr. FR12345678901');
    expect(text.indexOf('Nicht im Inland')).toBeGreaterThan(text.indexOf('§ 19 UStG'));
    expect((await render(invoice, layout)).text).not.toContain('Ihre USt-IdNr.');
  });

  it('prints a percent sign only when there is a discount', async () => {
    const discounted = withItems(invoice, [
      makeItem(1, {
        discount: { type: 'percent', basisPoints: 750 },
        discountCents: 1913,
        netCents: 23587,
        grossCents: 23587,
      }),
    ]);
    const { text } = await render(discounted, layout);
    expect(text).toContain('7,5 %');
    expect(text).toContain('Rabatt');
  });

  it('shows subtotal and total discount only when there is one', async () => {
    const document = {
      ...withItems(invoice, [makeItem(1)]),
      subtotalCents: 25500,
      totalDiscount: { type: 'amount', cents: 500 } as const,
      totalDiscountCents: 500,
      netCents: 25000,
      grossCents: 25000,
    };
    const { text } = await render(document, layout);
    expect(text).toContain('Zwischensumme');
    expect(text).toContain('Gesamtrabatt');
    expect(text).toContain('250,00 €');
    expect((await render(invoice, layout)).text).not.toContain('Zwischensumme');
  });

  it('refuses a document with tax: this layout has no tax line (instead of hiding the tax)', async () => {
    const taxed = { ...invoice, taxCents: 1900 };
    await expect(renderInvoicePdf(taxed, layout)).rejects.toThrow(/tax/u);
  });
});

describe('formatting', () => {
  it('prints quantities without unnecessary zeros and amounts like R-GELD-04', async () => {
    const document = withItems(invoice, [
      makeItem(1, {
        quantityMilli: 1500,
        unitPriceCents: 123456,
        netCents: 185184,
        grossCents: 185184,
      }),
      makeItem(2, { quantityMilli: 3000 }),
    ]);
    const { text } = await render(document, layout);
    expect(text).toContain('1,5 Stunden 1.234,56 € 1.851,84 €');
    expect(text).toContain('3 Stunden 85,00 € 255,00 €');
    expect(text).toContain('14.06.2027');
  });

  it('titles invoice, storno and draft as the plan asks; never "Gutschrift"', async () => {
    expect((await render(invoice, layout)).text).toContain('Rechnung RE-1001');
    const storno = (await render(cancellation, layout)).text;
    expect(storno).toContain('Stornorechnung ST-1001');
    expect(storno).toContain('zur Rechnung RE-1001 vom 14.06.2027');
    expect(storno).not.toContain('Gutschrift');
    const partial = {
      ...cancellation,
      correction: { ...cancellation.correction!, kind: 'partial' as const },
    };
    expect((await render(partial, layout)).text).toContain('Rechnungskorrektur ST-1001');
    expect((await render(draft, layout)).text).toContain('Rechnung (Entwurf)');
  });
});

describe('deterministic bytes and metadata', () => {
  it('gives the same bytes for the same input, other bytes for another number', async () => {
    const first = await renderInvoicePdf(invoiceWithItems(24), layout, { logo: pngLogo });
    const second = await renderInvoicePdf(invoiceWithItems(24), layout, { logo: pngLogo });
    expect(same(first, second)).toBe(true);
    const other = await renderInvoicePdf({ ...invoiceWithItems(24), number: 'RE-1002' }, layout, {
      logo: pngLogo,
    });
    expect(same(first, other)).toBe(false);
  });

  it('writes title, author, producer, language and the invoice date as creation date', async () => {
    const { info } = await render(invoice, layout);
    expect(info).toMatchObject({
      Title: 'Rechnung RE-1001',
      Author: 'Nordlicht Webstudio',
      Producer: 'BillJack',
      Creator: 'BillJack',
      Language: 'de-DE',
      CreationDate: 'D:20270614000000Z',
    });
    expect((await render(draft, layout)).info).toMatchObject({
      Title: 'Rechnung (Entwurf)',
      CreationDate: 'D:20000101000000Z',
    });
  });
});

describe('draft', () => {
  it('marks every page of a draft, and no page of a finalized document', async () => {
    const pages = (await render({ ...invoiceWithItems(24), number: null }, layout)).pages;
    expect(pages).toHaveLength(2);
    for (const page of pages) expect(countOf(page.text, 'Entwurf')).toBeGreaterThanOrEqual(2);
    const final = await render(invoiceWithItems(24), layout);
    expect(final.text).not.toContain('Entwurf');
  });
});

describe('layout options', () => {
  it('fold marks on and off', async () => {
    const on = (await render(invoice, layout)).pages[0]!;
    const off = (await render(invoice, { ...layout, foldMarks: false })).pages[0]!;
    // Three marks, each drawn as a path and its stroke.
    expect(on.pathOperators - off.pathOperators).toBe(6);
  });

  it('footer columns on and off', async () => {
    const noBank = (await render(invoice, { ...layout, footerBank: false })).text;
    expect(noBank).not.toContain('IBAN');
    expect(noBank).not.toContain('DE89');
    expect(noBank).toContain('Steuernr.');
    expect(noBank).toContain('E-Mail');
    const noContact = (await render(invoice, { ...layout, footerContact: false })).text;
    expect(noContact).not.toContain('E-Mail');
    expect(noContact).toContain('IBAN');
    const noCompany = (await render(invoice, { ...layout, footerCompany: false })).text;
    expect(noCompany).not.toContain('Steuernr.');
    const none = await render(invoice, {
      ...layout,
      footerCompany: false,
      footerContact: false,
      footerBank: false,
    });
    expect(none.text).not.toMatch(/IBAN|E-Mail|Steuernr/u);
  });

  it('leaves out footer parts that are empty, without a gap', async () => {
    const bare = {
      ...invoice,
      issuer: { ...invoice.issuer, owner: null, phone: null, website: null, bank: null },
    };
    const { text } = await render(bare, layout);
    expect(text).not.toMatch(/Tel\.|Web |Inh\.|IBAN/u);
    expect(text).toContain('E-Mail hallo@nordlicht.example');
  });

  it.each([
    ['PNG', pngLogo],
    ['JPEG', jpegLogo],
  ])('embeds a %s logo', async (_name, logo) => {
    const without = await renderInvoicePdf(invoice, layout);
    const withLogo = await renderInvoicePdf(invoice, layout, { logo });
    expect(withLogo.length).toBeGreaterThan(without.length);
    const read = await readPdf(withLogo);
    expect(read.pages[0]!.images).toBe(1);
    // With a logo the company name is no longer printed as a letterhead (the footer still has it).
    expect(countOf(read.text, 'Nordlicht Webstudio')).toBeLessThan(
      countOf((await readPdf(without)).text, 'Nordlicht Webstudio'),
    );
  });

  it('fails on broken logo bytes instead of delivering half a PDF', async () => {
    const garbage = { bytes: new Uint8Array([1, 2, 3, 4, 5]), mime: 'image/png' as const };
    await expect(renderInvoicePdf(invoice, layout, { logo: garbage })).rejects.toThrow(/logo/u);
    await expect(
      renderInvoicePdf(invoice, layout, { logo: { ...garbage, mime: 'image/jpeg' } }),
    ).rejects.toThrow(/logo/u);
    await expect(
      renderInvoicePdf(invoice, layout, { logo: { bytes: pngLogo.bytes, mime: 'image/jpeg' } }),
    ).rejects.toThrow(/logo/u);
    const truncated = { bytes: pngLogo.bytes.slice(0, 60), mime: 'image/png' as const };
    await expect(renderInvoicePdf(invoice, layout, { logo: truncated })).rejects.toThrow(/logo/u);
  });

  it('refuses a logo with too many pixels before the PDF library unpacks it', async () => {
    // The header claims 30000 × 30000 pixels (3,6 GB once decoded); the checksum is made to fit.
    const bytes = pngLogo.bytes.slice();
    const view = new DataView(bytes.buffer);
    view.setUint32(16, 30_000);
    view.setUint32(20, 30_000);
    view.setUint32(29, crc32(bytes.subarray(12, 29)));
    await expect(
      renderInvoicePdf(invoice, layout, { logo: { bytes, mime: 'image/png' } }),
    ).rejects.toThrow(/too many pixels/u);
  });

  it('rejects an accent colour that is not a hex colour', async () => {
    await expect(renderInvoicePdf(invoice, { ...layout, accentColor: 'red' })).rejects.toThrow(
      /colour/u,
    );
  });
});

describe('long content', () => {
  it('lets nothing run over the right margin', async () => {
    const document = withItems(
      {
        ...invoice,
        headerText: 'Wort '.repeat(300),
        footerText: `https://nordlicht.example/${'abc'.repeat(80)}`,
      },
      [
        makeItem(1, { name: 'Beratungsleistung'.repeat(12), description: 'x'.repeat(200) }),
        makeItem(2, {
          name: 'Bezeichnung',
          description: Array.from({ length: 40 }, (_, line) => `Zeile ${line + 1}`).join('\n'),
        }),
        makeItem(3, {
          name: 'URL',
          description: `https://www.nordlicht.example/${'sehr-lange-adresse-'.repeat(8)}`,
        }),
      ],
    );
    const { pages } = await render(document, layout);
    for (const page of pages) {
      for (const run of page.runs) expect(run.rightMm, run.text).toBeLessThanOrEqual(190.5);
    }
    expect(pages.map((page) => page.text).join(' ')).toContain('Zeile 40');
  });

  // The body ends 46 mm above the sheet edge (297 − 46 = 251); below it stands only the footer.
  const BODY_END_MM = 251.5;
  const tallDescription = Array.from({ length: 200 }, (_, line) => `Zeile ${line + 1}`).join('\n');

  it.each([
    ['as the only item', [makeItem(1, { description: tallDescription })]],
    [
      'between other items',
      [makeItem(1), makeItem(2, { description: tallDescription }), makeItem(3)],
    ],
  ])('breaks an item taller than a page across pages, %s: no line is lost', async (_, items) => {
    const { pages, text } = await render(withItems(invoice, items), layout);
    expect(pages.length).toBeGreaterThan(3);
    for (let line = 1; line <= 200; line += 1) {
      expect(text.match(new RegExp(`Zeile ${line}(?!\\d)`, 'gu')), `Zeile ${line}`).toHaveLength(1);
    }
    for (const page of pages) {
      for (const run of page.runs.filter((run) => run.text.startsWith('Zeile '))) {
        expect(run.baselineMm, run.text).toBeLessThanOrEqual(BODY_END_MM);
      }
    }
    expect(countOf(text, 'Gesamtbetrag')).toBe(1);
    expect(pages[pages.length - 1]!.text).toContain('Gesamtbetrag');
  });

  it('keeps every character of a description without any space', async () => {
    const { pages } = await render(
      withItems(invoice, [makeItem(1, { description: 'x'.repeat(4000) })]),
      layout,
    );
    // A line broken inside the word ends with a hyphen.
    const runs = pages.flatMap((page) => page.runs.filter((run) => /^x+-?$/u.test(run.text)));
    expect(runs.reduce((sum, run) => sum + countOf(run.text, 'x'), 0)).toBe(4000);
    for (const run of runs) {
      expect(run.baselineMm).toBeLessThanOrEqual(BODY_END_MM);
      expect(run.rightMm).toBeLessThanOrEqual(190.5);
    }
  });

  it('keeps the largest document the contract allows in order: 200 items, long texts', async () => {
    const items = Array.from({ length: 200 }, (_, index) =>
      makeItem(index + 1, { name: `Position ${index + 1}` }),
    );
    const { pages, text } = await render(
      withItems(
        { ...invoice, headerText: 'Kopf '.repeat(1000), footerText: 'Schluss '.repeat(600) },
        items,
      ),
      layout,
    );
    for (let position = 1; position <= 200; position += 1) {
      expect(text.match(new RegExp(`Position ${position}(?!\\d)`, 'gu'))).toHaveLength(1);
    }
    expect(countOf(text, 'Kopf')).toBe(1000);
    expect(countOf(text, 'Schluss')).toBe(600);
    for (const page of pages) {
      for (const run of page.runs.filter((run) => /^(Kopf|Schluss|Position) /u.test(run.text))) {
        expect(run.baselineMm, run.text).toBeLessThanOrEqual(BODY_END_MM);
      }
    }
  }, 60_000);
});

describe('speed', () => {
  // The fastest of several runs: a busy machine (other test suites in parallel) slows single
  // runs down, the best one still shows what the renderer needs.
  it('renders a one-page invoice in under a second', async () => {
    await renderInvoicePdf(invoice, layout);
    const runs: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      await renderInvoicePdf(invoice, layout);
      runs.push(performance.now() - started);
    }
    const best = Math.min(...runs);
    console.log(`render time: best of five ${Math.round(best)} ms`);
    expect(best).toBeLessThan(1000);
  }, 60_000);
});
