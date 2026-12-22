import { describe, expect, it } from 'vitest';
import {
  bankCsvMappingSchema,
  saveImportMappingFieldsSchema,
  type BankCsvMapping,
} from './bank-import-mapping.ts';
import { createPaymentAccountRequestSchema } from './banking.ts';

const mapping: BankCsvMapping = {
  version: 1,
  file: { delimiter: ';', encoding: 'windows-1252', headerRow: 5, footerRows: 1 },
  dateFormat: 'DD.MM.YYYY',
  decimalSeparator: ',',
  columns: {
    bookingDate: 0,
    valueDate: 1,
    counterpartyName: 2,
    counterpartyIban: 3,
    reference: [4, 5],
    currency: 7,
  },
  amount: { kind: 'signed', column: 6 },
};

describe('bank CSV mapping', () => {
  it('takes the three forms of the amount', () => {
    expect(bankCsvMappingSchema.safeParse(mapping).success).toBe(true);
    expect(
      bankCsvMappingSchema.safeParse({
        ...mapping,
        amount: { kind: 'debit_credit', debit: 6, credit: 8 },
      }).success,
    ).toBe(true);
    expect(
      bankCsvMappingSchema.safeParse({
        ...mapping,
        amount: { kind: 'indicator', column: 6, indicator: 8, debitValues: ['S', 'Soll'] },
      }).success,
    ).toBe(true);
  });

  it('refuses unknown keys, a missing booking date and an indicator without values', () => {
    expect(bankCsvMappingSchema.safeParse({ ...mapping, extra: true }).success).toBe(false);
    expect(
      bankCsvMappingSchema.safeParse({ ...mapping, file: { ...mapping.file, quote: "'" } }).success,
    ).toBe(false);
    const { bookingDate: _dropped, ...withoutDate } = mapping.columns;
    expect(bankCsvMappingSchema.safeParse({ ...mapping, columns: withoutDate }).success).toBe(
      false,
    );
    expect(
      bankCsvMappingSchema.safeParse({
        ...mapping,
        amount: { kind: 'indicator', column: 6, indicator: 8, debitValues: [] },
      }).success,
    ).toBe(false);
  });

  it('a column fills one field only', () => {
    const result = bankCsvMappingSchema.safeParse({
      ...mapping,
      amount: { kind: 'debit_credit', debit: 6, credit: 0 },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['amount', 'credit']);
  });

  it('the save form reads the mapping as JSON text', () => {
    expect(
      saveImportMappingFieldsSchema.parse({ mapping: JSON.stringify(mapping) }).mapping,
    ).toEqual(mapping);
    expect(saveImportMappingFieldsSchema.safeParse({ mapping: '{not json' }).success).toBe(false);
  });

  it('BNK-08: custom_csv is a selectable import profile', () => {
    expect(
      createPaymentAccountRequestSchema.safeParse({
        name: 'Geschäftskonto',
        kind: 'bank',
        iban: 'DE89 3704 0044 0532 0130 00',
        importProfile: 'custom_csv',
        openingBalanceCents: 0,
        openingDate: null,
        bankBalanceCents: null,
        bankBalanceDate: null,
      }).success,
    ).toBe(true);
  });
});
