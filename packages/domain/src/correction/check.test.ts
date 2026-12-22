import type { CorrectionDraftContent } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import type { CorrectionBase } from './calculate.ts';
import { checkCorrection, type CorrectionCheckInput } from './check.ts';

const base: CorrectionBase = {
  items: [
    {
      position: 1,
      quantityMilli: 3000,
      unitPriceCents: 8500,
      discount: null,
      amountCents: 25500,
      netCents: 25500,
      creditedAmountCents: 0,
      creditedDiscountCents: 0,
    },
  ],
  subtotalCents: 25500,
  totalDiscount: null,
  totalDiscountCents: 0,
  grossCents: 25500,
  creditedSubtotalCents: 0,
  creditedTotalDiscountCents: 0,
  creditedCents: 0,
};

const content: CorrectionDraftContent = {
  reason: 'Eine Stunde zu viel berechnet',
  invoiceDate: '2027-07-02',
  subject: 'Korrektur zu Website-Pflege Juni',
  headerText: 'Wir korrigieren die Rechnung {{correction.invoice_number}}.',
  footerText: null,
  items: [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
};

const input = (change: Partial<CorrectionCheckInput> = {}): CorrectionCheckInput => ({
  content,
  base,
  invoiceDate: '2027-06-14',
  companyMissing: [],
  taxMode: 'small_business',
  ...change,
});

const codes = (change: Partial<CorrectionCheckInput>) =>
  checkCorrection(input(change)).findings.map((finding) => [finding.code, finding.path]);

describe('checkCorrection', () => {
  it('R-KOR-04: a complete draft has no finding and is calculated', () => {
    const result = checkCorrection(input());
    expect(result.findings).toEqual([]);
    expect(result.calculation?.grossCents).toBe(-8500);
  });

  it('R-KOR-01: needs a complete sender and a recorded tax status', () => {
    expect(checkCorrection(input({ taxMode: null })).findings).toEqual([
      {
        code: 'company_incomplete',
        severity: 'blocker',
        path: null,
        detail: { missing: ['tax_status'] },
      },
    ]);
  });

  it('R-KOR-01: the recipient needs an address (R-RE-02)', () => {
    expect(codes({ recipientAddressLines: [] })).toEqual([['recipient_address_missing', null]]);
    expect(codes({ recipientAddressLines: null })).toEqual([['recipient_address_missing', null]]);
    expect(codes({ recipientAddressLines: ['  '] })).toEqual([['recipient_address_missing', null]]);
    expect(codes({ recipientAddressLines: ['Werftstraße 8', '24143 Kiel'] })).toEqual([]);
  });

  it('COR-02: the reason is required', () => {
    expect(codes({ content: { ...content, reason: '  ' } })).toEqual([
      ['reason_missing', 'reason'],
    ]);
  });

  it('R-KOR-01: is dated, never before the invoice', () => {
    expect(codes({ content: { ...content, invoiceDate: null } })).toEqual([
      ['invoice_date_missing', 'invoiceDate'],
    ]);
    expect(codes({ content: { ...content, invoiceDate: '2027-06-13' } })).toEqual([
      ['invoice_date_before_invoice', 'invoiceDate'],
    ]);
  });

  it('R-KOR-04: reports what the selection does wrong, with the path of the field', () => {
    expect(codes({ content: { ...content, items: [] } })).toEqual([['items_missing', 'items']]);
    const result = checkCorrection(
      input({
        content: {
          ...content,
          items: [{ position: 1, quantityMilli: 4000, unitPriceCents: 8500 }],
        },
      }),
    );
    expect(result.calculation).toBeNull();
    expect(result.findings.map((f) => f.code)).toEqual(['item_quantity_exceeded']);
    expect(codes({ base: { ...base, creditedCents: 20000 } })).toEqual([
      ['total_exceeded', 'items'],
    ]);
  });

  it('R-KU-08: no tax statement in subject, reason or texts; no unknown placeholder', () => {
    const findings = checkCorrection(
      input({
        content: {
          ...content,
          reason: 'Rabatt inkl. 19 % MwSt.',
          footerText: 'Gruß {{contact.unknown}}',
        },
      }),
    ).findings;
    expect(findings).toEqual([
      {
        code: 'tax_statement_in_text',
        severity: 'blocker',
        path: 'reason',
        detail: { excerpt: 'inkl. 19 % MwSt.' },
      },
      {
        code: 'unknown_placeholder',
        severity: 'blocker',
        path: 'footerText',
        detail: { excerpt: '{{contact.unknown}}' },
      },
    ]);
  });
});
