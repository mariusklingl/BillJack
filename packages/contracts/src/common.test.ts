import { describe, expect, it } from 'vitest';
import { ibanSchema, isValidIban, normalizeIban } from './common.ts';
import { createCategoryRequestSchema, euerSchemaFileSchema } from './categories.ts';
import { createContactRequestSchema } from './contacts.ts';
import {
  createTextTemplateRequestSchema,
  PLACEHOLDER_PATTERN,
  isValidSmallBusinessNotice,
} from './settings/templates.ts';
import { replaceUnitsRequestSchema } from './settings/units.ts';

// The published example IBANs of the standard, not accounts of anybody.
const EXAMPLE_DE = 'DE89 3704 0044 0532 0130 00';
const EXAMPLE_GB = 'GB82 WEST 1234 5698 7654 32';

describe('IBAN', () => {
  it('normalizes to upper case without spaces and checks the check digits', () => {
    expect(normalizeIban(' de89 3704 0044 0532 0130 00 ')).toBe('DE89370400440532013000');
    expect(ibanSchema.parse(EXAMPLE_DE)).toBe('DE89370400440532013000');
    expect(ibanSchema.parse(EXAMPLE_GB)).toBe('GB82WEST12345698765432');
    expect(isValidIban('DE88370400440532013000')).toBe(false);
    expect(ibanSchema.safeParse('DE00 9876 5432 1098 7654 32').success).toBe(false);
    expect(ibanSchema.safeParse('not an iban').success).toBe(false);
  });
});

const person = {
  kind: 'person',
  roles: ['customer'],
  salutation: 'mr',
  title: null,
  firstName: 'Tobias',
  lastName: 'Lenz',
  nameAddition: null,
  organizationName: null,
  parentOrganizationId: null,
  position: null,
  formOfAddress: 'formal',
  paymentTermDays: null,
  isBusiness: false,
  vatId: null,
  notes: null,
  customFields: {},
  addresses: [],
  channels: [],
  bankAccounts: [],
} as const;

const issuePaths = (input: unknown) => {
  const result = createContactRequestSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('contact request', () => {
  it('accepts a person with a last name and normalizes the IBAN', () => {
    const parsed = createContactRequestSchema.parse({
      ...person,
      bankAccounts: [{ iban: EXAMPLE_DE, holder: null }],
    });
    expect(parsed.bankAccounts[0]?.iban).toBe('DE89370400440532013000');
    expect(parsed.number).toBeUndefined();
  });

  it('requires the name that fits the kind', () => {
    expect(issuePaths({ ...person, lastName: null })).toEqual(['lastName']);
    expect(issuePaths({ ...person, kind: 'organization' })).toEqual(['organizationName']);
  });

  it('allows one billing address and one billing e-mail, and only an e-mail as such', () => {
    const address = {
      label: null,
      street: 'Marktgasse 3',
      addressAddition: null,
      zip: '24103',
      city: 'Kiel',
      country: 'DE',
      isBilling: true,
    };
    expect(issuePaths({ ...person, addresses: [address, address] })).toEqual(['addresses']);
    const phone = { kind: 'phone', value: '0431 000000', label: null, isBillingEmail: true };
    expect(issuePaths({ ...person, channels: [phone] })).toEqual(['channels.0.isBillingEmail']);
    const mail = { kind: 'email', value: 'kein-at-zeichen', label: null, isBillingEmail: false };
    expect(issuePaths({ ...person, channels: [mail] })).toEqual(['channels.0.value']);
  });

  it('refuses a duplicate role and an organization below an organization', () => {
    expect(issuePaths({ ...person, roles: ['customer', 'customer'] })).toEqual(['roles']);
    expect(
      issuePaths({
        ...person,
        kind: 'organization',
        organizationName: 'Bäckerei Sonnenkorn',
        parentOrganizationId: '01890a5d-ac96-774b-bcce-b302099a8057',
      }),
    ).toEqual(['parentOrganizationId']);
  });
});

describe('text templates', () => {
  const base = { kind: 'invoice_footer', name: 'Standard', subject: null, body: 'Vielen Dank.' };

  it('wants a subject for mail templates only', () => {
    expect(createTextTemplateRequestSchema.safeParse(base).success).toBe(true);
    expect(createTextTemplateRequestSchema.safeParse({ ...base, subject: 'x' }).success).toBe(
      false,
    );
    expect(
      createTextTemplateRequestSchema.safeParse({ ...base, kind: 'mail_invoice' }).success,
    ).toBe(false);
  });

  it('R-KU-02: the small-business notice names § 19 or the regime', () => {
    expect(isValidSmallBusinessNotice('Steuerfreie Leistung nach § 19 Abs. 1 UStG.')).toBe(true);
    expect(isValidSmallBusinessNotice('Gemäß Kleinunternehmerregelung ohne Umsatzsteuer.')).toBe(
      true,
    );
    expect(isValidSmallBusinessNotice('Vielen Dank für den Auftrag.')).toBe(false);
    expect(
      createTextTemplateRequestSchema.safeParse({
        ...base,
        kind: 'small_business_notice',
        body: 'Danke.',
      }).success,
    ).toBe(false);
  });

  it('finds placeholders with and without spaces inside the braces', () => {
    const keys = [
      ...'Rechnung {{document.number}} bis {{ invoice.due_date }}, {{nope}}'.matchAll(
        PLACEHOLDER_PATTERN,
      ),
    ].map((match) => match[1]);
    expect(keys).toEqual(['document.number', 'invoice.due_date']);
  });
});

describe('units', () => {
  it('refuses the same label twice, whatever the case', () => {
    expect(
      replaceUnitsRequestSchema.safeParse({ items: [{ label: 'Stück' }, { label: 'stück' }] })
        .success,
    ).toBe(false);
    expect(
      replaceUnitsRequestSchema.safeParse({ items: [{ label: 'Stück' }, { label: 'Stunden' }] })
        .success,
    ).toBe(true);
  });
});

describe('EÜR schema file', () => {
  const line = { kennzahl: '111', label: 'Betriebseinnahmen', section: 'income', kind: 'value' };
  const file = (lines: unknown[]) => ({ taxYear: 2025, verified: false, source: 'Test', lines });
  const problems = (lines: unknown[]) => {
    const result = euerSchemaFileSchema.safeParse(file(lines));
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  };

  it('R-EUR-02: a line number and a position occur once per year', () => {
    expect(problems([{ ...line, lineNo: 12, positionKey: 'euer.be.ku' }])).toEqual([]);
    expect(
      problems([
        { ...line, lineNo: 12, positionKey: 'euer.be.ku' },
        { ...line, lineNo: 12, positionKey: null },
      ]),
    ).toEqual(['Duplicate line']);
    expect(
      problems([
        { ...line, lineNo: 12, positionKey: 'euer.be.ku' },
        { ...line, lineNo: 13, positionKey: 'euer.be.ku' },
      ]),
    ).toEqual(['A position maps to exactly one line of a year']);
  });

  it('wants a formula on sum lines only, over lines that exist', () => {
    const sum = { ...line, kennzahl: null, kind: 'sum', positionKey: null };
    expect(problems([{ ...sum, lineNo: 23 }])).toEqual(['Exactly the sum lines carry a formula']);
    expect(problems([{ ...sum, lineNo: 23, sumOf: [{ lineNo: 12, sign: '+' }] }])).toEqual([
      'Unknown line 12 in the formula',
    ]);
    expect(
      problems([
        { ...line, lineNo: 12, positionKey: 'euer.be.ku' },
        { ...sum, lineNo: 23, sumOf: [{ lineNo: 12, sign: '+' }] },
      ]),
    ).toEqual([]);
  });
});

describe('category request', () => {
  const own = {
    name: 'Podcast-Produktion',
    description: null,
    group: 'marketing',
    allowsDirect: true,
    isRecurringDefault: false,
    defaultPrivateSharePct: 0,
  };

  it('needs a position unless the category is neutral', () => {
    const parse = (direction: string, euerPosition: string | null) =>
      createCategoryRequestSchema.safeParse({ ...own, direction, euerPosition }).success;
    expect(parse('expense', 'euer.ba.werbung')).toBe(true);
    expect(parse('expense', null)).toBe(false);
    expect(parse('neutral', null)).toBe(true);
    expect(parse('neutral', 'euer.ba.werbung')).toBe(false);
    expect(parse('expense', 'Zeile 54')).toBe(false);
  });
});
