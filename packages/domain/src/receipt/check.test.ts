import {
  RECEIPT_CHECK_CODES,
  type ReceiptCheckCode,
  type ReceiptDraftContent,
  type ReceiptDuplicate,
} from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { checkReceipt, type ReceiptCheckCategory, type ReceiptCheckInput } from './check.ts';

const OFFICE = '0190a000-0000-7000-8000-000000000001';
const HOSPITALITY = '0190a000-0000-7000-8000-000000000002';
const INCOME = '0190a000-0000-7000-8000-000000000003';
const OLD = '0190a000-0000-7000-8000-000000000004';
const NEUTRAL = '0190a000-0000-7000-8000-000000000005';
const LAPTOP = '0190a000-0000-7000-8000-000000000006';

const categories = new Map<string, ReceiptCheckCategory>([
  [OFFICE, { direction: 'expense', group: 'office', archived: false, requiredDetails: [] }],
  [
    HOSPITALITY,
    {
      direction: 'expense',
      group: 'marketing',
      archived: false,
      requiredDetails: ['occasion', 'participants', 'place'],
    },
  ],
  [INCOME, { direction: 'income', group: 'income', archived: false, requiredDetails: [] }],
  [OLD, { direction: 'expense', group: 'other', archived: true, requiredDetails: [] }],
  [NEUTRAL, { direction: 'neutral', group: 'neutral', archived: false, requiredDetails: [] }],
  [LAPTOP, { direction: 'expense', group: 'it', archived: false, requiredDetails: [] }],
]);

const item = (
  categoryId: string | null,
  amountCents: number | null,
  details: ReceiptDraftContent['items'][number]['details'] = {},
): ReceiptDraftContent['items'][number] => ({
  categoryId,
  amountCents,
  description: null,
  privateSharePct: 0,
  details,
  statedTax: null,
});

const content = (overrides: Partial<ReceiptDraftContent> = {}): ReceiptDraftContent => ({
  direction: 'expense',
  number: 'R-118',
  receiptDate: '2027-03-04',
  contactId: null,
  counterpartyName: 'Papierhaus Nord',
  serviceDate: null,
  servicePeriodStart: null,
  servicePeriodEnd: null,
  dueDate: null,
  isRecurring: false,
  original: null,
  reverseCharge: 'none',
  paymentMethod: 'bank',
  paidOn: null,
  selfMade: null,
  tags: [],
  notes: null,
  items: [item(OFFICE, 4990)],
  ...overrides,
});

const check = (
  overrides: Partial<ReceiptDraftContent> = {},
  rest: Partial<Omit<ReceiptCheckInput, 'content'>> = {},
) =>
  checkReceipt({
    content: content(overrides),
    categories,
    hasFile: true,
    today: '2027-03-05',
    duplicates: [],
    ...rest,
  });

const codes = (findings: { code: string }[]) => findings.map((finding) => finding.code);

describe('checkReceipt', () => {
  it('a complete receipt has no finding', () => {
    expect(check()).toEqual([]);
  });

  it('R-BEL-01: no item, no category, no amount → one blocker each, with the path', () => {
    expect(check({ items: [] })).toEqual([
      { code: 'items_missing', severity: 'blocker', path: 'items' },
    ]);
    expect(
      check({
        items: [
          {
            categoryId: null,
            amountCents: 100,
            description: null,
            privateSharePct: 0,
            details: {},
            statedTax: null,
          },
          {
            categoryId: OFFICE,
            amountCents: null,
            description: null,
            privateSharePct: 0,
            details: {},
            statedTax: null,
          },
        ],
      }),
    ).toEqual([
      { code: 'item_category_missing', severity: 'blocker', path: 'items.0.categoryId' },
      { code: 'item_amount_missing', severity: 'blocker', path: 'items.1.amountCents' },
    ]);
  });

  it('R-BEL-01: a category the lookup does not know counts as missing', () => {
    expect(
      codes(
        check({
          items: [
            {
              categoryId: '0190a000-0000-7000-8000-0000000000ff',
              amountCents: 100,
              description: null,
              privateSharePct: 0,
              details: {},
              statedTax: null,
            },
          ],
        }),
      ),
    ).toEqual(['item_category_missing']);
  });

  it('R-BEL-01: header – date and other side are required, a future date only warns', () => {
    expect(codes(check({ receiptDate: null, counterpartyName: null }))).toEqual([
      'receipt_date_missing',
      'counterparty_missing',
    ]);
    expect(check({ receiptDate: '2027-03-06' })).toEqual([
      { code: 'receipt_date_in_future', severity: 'info', path: 'receiptDate' },
    ]);
    expect(check({ receiptDate: '2027-03-05' })).toEqual([]);
  });

  it('R-BEL-01: an expense takes expense or neutral categories, an income income or neutral ones', () => {
    expect(codes(check({ items: [item(INCOME, 100)] }))).toEqual(['item_category_direction']);
    expect(codes(check({ items: [item(NEUTRAL, 100)] }))).toEqual([]);
    expect(codes(check({ direction: 'income', items: [item(OFFICE, 100)] }))).toEqual([
      'item_category_direction',
    ]);
    expect(codes(check({ direction: 'income', items: [item(INCOME, 100)] }))).toEqual([]);
    expect(codes(check({ direction: 'income', items: [item(NEUTRAL, 100)] }))).toEqual([]);
  });

  it('R-BEL-01: an archived category blocks', () => {
    expect(
      check({
        items: [
          {
            categoryId: OLD,
            amountCents: 100,
            description: null,
            privateSharePct: 0,
            details: {},
            statedTax: null,
          },
        ],
      }),
    ).toEqual([
      { code: 'item_category_archived', severity: 'blocker', path: 'items.0.categoryId' },
    ]);
  });

  it('R-EUR-10: every missing detail of the category is its own finding', () => {
    const findings = check({
      items: [
        {
          categoryId: HOSPITALITY,
          amountCents: 8000,
          description: null,
          privateSharePct: 0,
          details: { occasion: 'Projektstart' },
          statedTax: null,
        },
      ],
    });
    expect(findings).toEqual([
      {
        code: 'item_detail_missing',
        severity: 'blocker',
        path: 'items.0.details.participants',
        detail: { key: 'participants' },
      },
      {
        code: 'item_detail_missing',
        severity: 'blocker',
        path: 'items.0.details.place',
        detail: { key: 'place' },
      },
    ]);
  });

  it('R-BEL-09: day and period at once, one end only, or an end before the start block', () => {
    expect(
      check({
        serviceDate: '2027-03-01',
        servicePeriodStart: '2027-03-01',
        servicePeriodEnd: '2027-03-31',
      }),
    ).toEqual([{ code: 'service_period_invalid', severity: 'blocker', path: 'serviceDate' }]);
    expect(codes(check({ servicePeriodStart: '2027-03-01' }))).toEqual(['service_period_invalid']);
    expect(codes(check({ servicePeriodEnd: '2027-03-01' }))).toEqual(['service_period_invalid']);
    expect(
      codes(check({ servicePeriodStart: '2027-03-31', servicePeriodEnd: '2027-03-01' })),
    ).toEqual(['service_period_invalid']);
    expect(check({ servicePeriodStart: '2027-03-01', servicePeriodEnd: '2027-03-31' })).toEqual([]);
    expect(check({ serviceDate: '2027-03-01' })).toEqual([]);
  });

  it('R-BEL-06: cash and private need the day of payment, a bank line must not carry one', () => {
    expect(check({ paymentMethod: 'cash' })).toEqual([
      { code: 'paid_on_missing', severity: 'blocker', path: 'paidOn' },
    ]);
    expect(codes(check({ paymentMethod: 'private' }))).toEqual(['paid_on_missing']);
    expect(check({ paymentMethod: 'cash', paidOn: '2027-03-04' })).toEqual([]);
    expect(check({ paymentMethod: 'bank', paidOn: '2027-03-04' })).toEqual([
      { code: 'paid_on_unexpected', severity: 'blocker', path: 'paidOn' },
    ]);
  });

  it('R-GOBD-09: neither a file nor an own-receipt text blocks; an own receipt does not need a file', () => {
    expect(check({}, { hasFile: false })).toEqual([
      { code: 'file_missing', severity: 'blocker', path: 'file' },
    ]);
    expect(
      check(
        { selfMade: { occasion: 'Parkgebühr', reason: 'Automat gibt keine Quittung' } },
        { hasFile: false },
      ),
    ).toEqual([]);
    expect(
      check({ selfMade: { occasion: 'Parkgebühr', reason: 'Automat gibt keine Quittung' } }),
    ).toEqual([]);
  });

  it('R-KU-09: § 13b needs an expense; without a service date the invoice date stands in (info)', () => {
    expect(check({ reverseCharge: 'eu' })).toEqual([
      { code: 'reverse_charge_service_date_missing', severity: 'info', path: 'serviceDate' },
    ]);
    expect(check({ reverseCharge: 'eu', serviceDate: '2027-05-14' })).toEqual([]);
    expect(
      check({
        reverseCharge: 'third_country',
        servicePeriodStart: '2027-04-01',
        servicePeriodEnd: '2027-04-30',
      }),
    ).toEqual([]);
    expect(
      codes(
        check({
          reverseCharge: 'eu',
          direction: 'income',
          serviceDate: '2027-05-14',
          items: [
            {
              categoryId: INCOME,
              amountCents: 2000,
              description: null,
              privateSharePct: 0,
              details: {},
              statedTax: null,
            },
          ],
        }),
      ),
    ).toEqual(['reverse_charge_income']);
  });

  it('RCP-11/R-BEL-02: duplicates are info with the other receipt, never a blocker', () => {
    const duplicates: ReceiptDuplicate[] = [
      {
        receiptId: '0190a000-0000-7000-8000-0000000000a1',
        reason: 'same_file',
        status: 'open',
        number: null,
        counterpartyName: null,
        receiptDate: null,
        grossCents: 100,
      },
      {
        receiptId: '0190a000-0000-7000-8000-0000000000a2',
        reason: 'same_number',
        status: 'paid',
        number: 'R-118',
        counterpartyName: 'Papierhaus Nord',
        receiptDate: '2027-03-04',
        grossCents: 4990,
      },
    ];
    expect(check({}, { duplicates })).toEqual([
      {
        code: 'duplicate_file',
        severity: 'info',
        path: 'file',
        detail: { receiptId: '0190a000-0000-7000-8000-0000000000a1' },
      },
      {
        code: 'duplicate_number',
        severity: 'info',
        path: 'number',
        detail: { receiptId: '0190a000-0000-7000-8000-0000000000a2' },
      },
    ]);
  });

  it('R-BEL-05/R-KU-09: § 13b in foreign currency without the base in EUR is provisional (info)', () => {
    const original = { amountCents: 10_000, currency: 'USD' };
    expect(check({ reverseCharge: 'third_country', serviceDate: '2027-05-14', original })).toEqual([
      { code: 'reverse_charge_base_missing', severity: 'info', path: 'reverseChargeBaseCents' },
    ]);
    expect(
      check({
        reverseCharge: 'third_country',
        serviceDate: '2027-05-14',
        original,
        reverseChargeBaseCents: 9310,
      }),
    ).toEqual([]);
    expect(check({ original })).toEqual([]);
  });

  it('R-BEL-08: the limits apply to the amount without VAT – 250 € work tool, 800 € low-value asset', () => {
    const laptop = (amountCents: number, tax: number | null) => ({
      categoryId: LAPTOP,
      amountCents,
      description: null,
      privateSharePct: 0,
      details: {},
      statedTax: tax === null ? null : { rateBp: 1900, cents: tax },
    });
    const at = (code: string) => [{ code, severity: 'info', path: 'items.0.amountCents' }];
    // Without stated tax: gross ÷ 1,19. 280,00 € → 235,29 € net: no hint.
    expect(check({ items: [laptop(28_000, null)] })).toEqual([]);
    // 297,50 € → 250,00 € net: still a work tool; 297,51 € → 250,01 €: a low-value asset.
    expect(check({ items: [laptop(29_750, null)] })).toEqual([]);
    expect(check({ items: [laptop(29_751, null)] })).toEqual(at('possible_low_value_asset'));
    // 952,00 € → 800,00 €: still low-value; 952,01 € → 800,01 €: a fixed asset.
    expect(check({ items: [laptop(95_200, null)] })).toEqual(at('possible_low_value_asset'));
    expect(check({ items: [laptop(95_201, null)] })).toEqual(at('possible_asset'));
    // With stated tax that tax is taken off.
    expect(check({ items: [laptop(95_200, 15_199)] })).toEqual(at('possible_asset'));
    expect(check({ items: [laptop(80_000, 0)] })).toEqual(at('possible_low_value_asset'));
  });

  it('R-BEL-08: only items in it/office/assets get the hint', () => {
    const laptop = (amountCents: number, tax: number | null) => ({
      categoryId: LAPTOP,
      amountCents,
      description: null,
      privateSharePct: 0,
      details: {},
      statedTax: tax === null ? null : { rateBp: 1900, cents: tax },
    });
    expect(check({ items: [laptop(29_751, null)] })).toEqual([
      { code: 'possible_low_value_asset', severity: 'info', path: 'items.0.amountCents' },
    ]);
    expect(check({ items: [laptop(29_750, null)] })).toEqual([]);
    // 297,50 € with 47,50 € stated tax: 250,00 € without tax → not above the limit
    expect(check({ items: [laptop(29_750, 4_750)] })).toEqual([]);
    expect(codes(check({ items: [laptop(29_751, 4_750)] }))).toEqual(['possible_low_value_asset']);
    // other groups never
    expect(
      codes(
        check({
          items: [
            {
              categoryId: HOSPITALITY,
              amountCents: 90_000,
              description: null,
              privateSharePct: 0,
              details: { occasion: 'a', participants: 'b', place: 'c' },
              statedTax: null,
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('every code of the contract is raised somewhere', () => {
    const raised = new Set<ReceiptCheckCode>();
    const all: ReceiptDuplicate[] = [
      {
        receiptId: '0190a000-0000-7000-8000-0000000000a1',
        reason: 'same_file',
        status: 'open',
        number: null,
        counterpartyName: null,
        receiptDate: null,
        grossCents: 1,
      },
      {
        receiptId: '0190a000-0000-7000-8000-0000000000a2',
        reason: 'same_number',
        status: 'open',
        number: null,
        counterpartyName: null,
        receiptDate: null,
        grossCents: 1,
      },
    ];
    const item = (categoryId: string | null, amountCents: number | null, details = {}) => ({
      categoryId,
      amountCents,
      description: null,
      privateSharePct: 0,
      details,
      statedTax: null,
    });
    const runs = [
      check(
        {
          receiptDate: null,
          counterpartyName: null,
          items: [],
          serviceDate: '2027-01-01',
          servicePeriodStart: '2027-01-01',
          servicePeriodEnd: '2027-01-02',
          paymentMethod: 'cash',
        },
        { hasFile: false },
      ),
      check(
        {
          items: [
            item(null, null),
            item(INCOME, 1),
            item(OLD, 1),
            item(HOSPITALITY, 1),
            item(LAPTOP, 99_999),
            item(LAPTOP, 30_000),
          ],
          paymentMethod: 'bank',
          paidOn: '2027-01-01',
          receiptDate: '2028-01-01',
        },
        { duplicates: all },
      ),
      check({
        reverseCharge: 'eu',
        direction: 'income',
        original: { amountCents: 100, currency: 'USD' },
      }),
    ];
    for (const run of runs) for (const finding of run) raised.add(finding.code);
    expect([...raised].sort()).toEqual([...RECEIPT_CHECK_CODES].sort());
  });
});
