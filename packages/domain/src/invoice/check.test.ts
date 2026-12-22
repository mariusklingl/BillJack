import type { InvoiceCheckCode, InvoiceDraftContent } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { calculateInvoice } from './calculate.ts';
import { checkInvoice, type InvoiceCheckInput } from './check.ts';

const CONTACT_ID = '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b';

const content = (overrides: Partial<InvoiceDraftContent> = {}): InvoiceDraftContent => ({
  contactId: CONTACT_ID,
  recipient: {
    name: 'Tischlerei Holzwerk GmbH',
    contactPerson: 'Henrik Madsen',
    addressLines: ['Werftstraße 8', '24143 Kiel'],
    country: 'DE',
    vatId: null,
    number: '1003',
  },
  placeOfSupply: 'DE',
  invoiceDate: '2027-06-14',
  serviceDate: null,
  servicePeriodStart: '2027-06-01',
  servicePeriodEnd: '2027-06-30',
  paymentTermDays: 14,
  reference: null,
  subject: 'Website-Pflege Juni 2027',
  headerText: '{{contact.greeting}},\nvielen Dank für Ihren Auftrag.',
  footerText: 'Bitte überweisen Sie den Betrag bis zum {{invoice.due_date}}.',
  items: [
    {
      productId: null,
      name: 'Website-Pflege',
      description: null,
      quantityMilli: 3000,
      unit: 'Std.',
      unitPriceCents: 8500,
      discount: null,
    },
  ],
  totalDiscount: null,
  ...overrides,
});

function input(
  draft: InvoiceDraftContent = content(),
  overrides: Partial<InvoiceCheckInput> = {},
): InvoiceCheckInput {
  return {
    content: draft,
    calculation: calculateInvoice(draft.items, draft.totalDiscount, 'small_business'),
    companyMissing: [],
    taxMode: 'small_business',
    lastInvoice: { date: '2027-06-01', number: 'RE-2047' },
    threshold: {
      receivedCents: 15_005_07,
      openCents: 0,
      thisInvoiceCents: 0,
      totalCents: 15_005_07,
      limitCents: 100_000_00,
      level: 'ok',
    },
    billingEmail: 'buchhaltung@holzwerk.example',
    ...overrides,
  };
}

/** The three summands of a threshold; the tests below only look at the total and level. */
const PARTS = { receivedCents: 0, openCents: 0, thisInvoiceCents: 0 } as const;

const codes = (value: InvoiceCheckInput): InvoiceCheckCode[] =>
  checkInvoice(value).map((finding) => finding.code);

const item = content().items[0]!;

describe('checkInvoice', () => {
  it('R-RE-02: a complete draft has no findings', () => {
    expect(checkInvoice(input())).toEqual([]);
  });

  it.each<[string, InvoiceDraftContent, InvoiceCheckCode, string | null]>([
    ['no contact', content({ contactId: null }), 'contact_missing', 'contactId'],
    ['no recipient', content({ recipient: null }), 'recipient_name_missing', 'recipient.name'],
    [
      'no recipient name',
      content({ recipient: { ...content().recipient!, name: ' ' } }),
      'recipient_name_missing',
      'recipient.name',
    ],
    [
      'no recipient address',
      content({ recipient: { ...content().recipient!, addressLines: [''] } }),
      'recipient_address_missing',
      'recipient.addressLines',
    ],
    ['no invoice date', content({ invoiceDate: null }), 'invoice_date_missing', 'invoiceDate'],
    [
      'no service date or period',
      content({ servicePeriodStart: null, servicePeriodEnd: null }),
      'service_date_missing',
      'serviceDate',
    ],
    [
      'only the start of the period',
      content({ servicePeriodEnd: null }),
      'service_period_invalid',
      'servicePeriodEnd',
    ],
    [
      'end before start',
      content({ servicePeriodEnd: '2027-05-30' }),
      'service_period_invalid',
      'servicePeriodEnd',
    ],
    [
      'a date and a period',
      content({ serviceDate: '2027-06-10' }),
      'service_period_invalid',
      'servicePeriodStart',
    ],
    [
      'no payment term',
      content({ paymentTermDays: null }),
      'payment_term_missing',
      'paymentTermDays',
    ],
    ['no subject', content({ subject: null }), 'subject_missing', 'subject'],
    ['no items', content({ items: [] }), 'items_missing', 'items'],
    [
      'an item without a name',
      content({ items: [item, { ...item, name: '' }] }),
      'item_name_missing',
      'items.1.name',
    ],
    [
      'an item with quantity 0',
      content({ items: [{ ...item, quantityMilli: 0 }] }),
      'item_quantity_invalid',
      'items.0.quantityMilli',
    ],
    [
      'a line discount above the line',
      content({ items: [{ ...item, discount: { type: 'amount', cents: 30000 } }] }),
      'discount_too_large',
      'items.0.discount',
    ],
    [
      'a total discount above the subtotal',
      content({ totalDiscount: { type: 'amount', cents: 30000 } }),
      'discount_too_large',
      'totalDiscount',
    ],
    [
      'a negative total',
      content({ items: [{ ...item, unitPriceCents: -100 }] }),
      'total_negative',
      null,
    ],
  ])('R-RE-02: %s → blocker', (_name, draft, code, path) => {
    const findings = checkInvoice(input(draft));
    expect(findings).toContainEqual({ code, severity: 'blocker', path });
  });

  it('R-RE-02: a missing tax number and VAT ID of the company → company_incomplete', () => {
    expect(checkInvoice(input(content(), { companyMissing: ['tax_id'] }))).toEqual([
      {
        code: 'company_incomplete',
        severity: 'blocker',
        path: null,
        detail: { missing: ['tax_id'] },
      },
    ]);
  });

  it('R-KU-03: no tax status on the service date → company_incomplete (tax_status)', () => {
    const [finding] = checkInvoice(input(content(), { taxMode: null }));
    expect(finding).toMatchObject({
      code: 'company_incomplete',
      detail: { missing: ['tax_status'] },
    });
  });

  it('standard taxation cannot be finalized yet', () => {
    expect(codes(input(content(), { taxMode: 'standard' }))).toContain('tax_regime_not_supported');
  });

  it('R-KU-08: a tax statement in a text blocks; the § 19 notice does not', () => {
    const blocked = checkInvoice(input(content({ footerText: 'Alle Preise zzgl. 19 % MwSt.' })));
    expect(blocked).toEqual([
      {
        code: 'tax_statement_in_text',
        severity: 'blocker',
        path: 'footerText',
        detail: { excerpt: 'zzgl. 19 % MwSt.' },
      },
    ]);
    const notice = content({
      footerText: 'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).',
    });
    expect(checkInvoice(input(notice))).toEqual([]);
    const inItem = content({ items: [{ ...item, description: 'inkl. USt' }] });
    expect(checkInvoice(input(inItem))[0]).toMatchObject({ path: 'items.0.description' });
  });

  it('an unknown placeholder blocks, a correction placeholder on an invoice too', () => {
    const findings = checkInvoice(
      input(content({ headerText: '{{kunde.anrede}} {{correction.invoice_number}}' })),
    );
    expect(findings).toEqual([
      {
        code: 'unknown_placeholder',
        severity: 'blocker',
        path: 'headerText',
        detail: { excerpt: '{{kunde.anrede}}' },
      },
      {
        code: 'unknown_placeholder',
        severity: 'blocker',
        path: 'headerText',
        detail: { excerpt: '{{correction.invoice_number}}' },
      },
    ]);
  });

  describe('R-KU-10: place of supply', () => {
    const abroad = (country: string | null, vatId: string | null = null) =>
      content({ recipient: { ...content().recipient!, country, vatId } });

    it('EU_B2B needs a country in another member state and a VAT ID', () => {
      expect(codes(input({ ...abroad('DK', 'DK12345678'), placeOfSupply: 'EU_B2B' }))).toEqual([]);
      expect(codes(input({ ...abroad('DK'), placeOfSupply: 'EU_B2B' }))).toEqual([
        'recipient_vat_id_missing',
      ]);
      expect(codes(input({ ...abroad(null, 'DK12345678'), placeOfSupply: 'EU_B2B' }))).toEqual([
        'recipient_country_missing',
      ]);
      expect(codes(input({ ...abroad('DE', 'DE123456789'), placeOfSupply: 'EU_B2B' }))).toEqual([
        'place_of_supply_mismatch',
      ]);
      expect(codes(input({ ...abroad('CH', 'CHE123'), placeOfSupply: 'EU_B2B' }))).toEqual([
        'place_of_supply_mismatch',
      ]);
    });

    it('NON_EU_B2B needs a country outside the EU', () => {
      expect(codes(input({ ...abroad('CH'), placeOfSupply: 'NON_EU_B2B' }))).toEqual([]);
      expect(codes(input({ ...abroad('AT'), placeOfSupply: 'NON_EU_B2B' }))).toEqual([
        'place_of_supply_mismatch',
      ]);
      expect(codes(input({ ...abroad('DE'), placeOfSupply: 'NON_EU_B2B' }))).toEqual([
        'place_of_supply_mismatch',
      ]);
    });

    it('DE for a business abroad is a deliberate choice and allowed', () => {
      expect(codes(input(abroad('DK', 'DK12345678')))).toEqual([]);
    });
  });

  it('R-RE-08: a date before the last invoice needs a confirmation', () => {
    const findings = checkInvoice(input(content({ invoiceDate: '2027-05-31' })));
    expect(findings).toEqual([
      {
        code: 'date_before_last_invoice',
        severity: 'confirm',
        path: 'invoiceDate',
        detail: { lastInvoiceDate: '2027-06-01', lastInvoiceNumber: 'RE-2047' },
      },
    ]);
    expect(codes(input(content({ invoiceDate: '2027-06-01' })))).toEqual([]);
  });

  it('R-KU-07: an exceeded limit needs a confirmation; R-KU-04: near is information', () => {
    const exceeded = {
      ...PARTS,
      totalCents: 101_250_00,
      limitCents: 100_000_00,
      level: 'exceeded' as const,
    };
    expect(checkInvoice(input(content(), { threshold: exceeded }))).toEqual([
      {
        code: 'threshold_exceeded',
        severity: 'confirm',
        path: null,
        detail: { level: 'exceeded' },
      },
    ]);
    const near = {
      ...PARTS,
      totalCents: 96_000_00,
      limitCents: 100_000_00,
      level: 'near_95' as const,
    };
    expect(checkInvoice(input(content(), { threshold: near }))).toEqual([
      { code: 'threshold_near', severity: 'info', path: null, detail: { level: 'near_95' } },
    ]);
    expect(codes(input(content(), { threshold: null }))).toEqual([]);
  });

  it('R-KU-04: a year before above 25.000 € needs a confirmation while the regime is small business', () => {
    const priorYearOverLimit = { year: 2026, turnoverCents: 25_000_01 };
    expect(checkInvoice(input(content(), { priorYearOverLimit }))).toEqual([
      {
        code: 'prior_year_over_limit',
        severity: 'confirm',
        path: null,
        detail: { year: 2026, turnoverCents: 25_000_01 },
      },
    ]);
    expect(codes(input(content(), { priorYearOverLimit: null }))).toEqual([]);
    // Under standard taxation there is nothing to warn about.
    expect(codes(input(content(), { priorYearOverLimit, taxMode: 'standard' }))).not.toContain(
      'prior_year_over_limit',
    );
  });

  it('a contact without billing e-mail is information', () => {
    expect(checkInvoice(input(content(), { billingEmail: null }))).toEqual([
      { code: 'billing_email_missing', severity: 'info', path: null },
    ]);
  });
});
