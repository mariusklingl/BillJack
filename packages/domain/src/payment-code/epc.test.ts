// R-PAY-01: the payload of the GiroCode after EPC069-12, version 002. The expected payloads are
// written out by hand, line by line, from the standard – not produced by the code under test.
// All names, numbers and the BIC are invented; the IBAN is the published example IBAN.
import { describe, expect, it } from 'vitest';
import { buildEpcPayload, epcAmount, EPC_MAX_PAYLOAD_BYTES, type EpcPayloadInput } from './epc.ts';

const IBAN = 'DE89370400440532013000';

const base: EpcPayloadInput = {
  name: 'Jana Petersen',
  iban: 'DE89 3704 0044 0532 0130 00',
  bic: 'BJEXDE2KXXX',
  amountCents: 123_456,
  remittance: 'RE-1001',
};

const build = (patch: Partial<EpcPayloadInput>) => buildEpcPayload({ ...base, ...patch });
const linesOf = (payload: string | null) => payload?.split('\n') ?? [];
const bytes = (value: string) => new TextEncoder().encode(value).length;

describe('R-PAY-01: buildEpcPayload – golden payloads', () => {
  it('with BIC: 11 lines, the note to the payer left out', () => {
    expect(buildEpcPayload(base)).toBe(
      [
        'BCD',
        '002',
        '1',
        'SCT',
        'BJEXDE2KXXX',
        'Jana Petersen',
        'DE89370400440532013000',
        'EUR1234.56',
        '',
        '',
        'RE-1001',
      ].join('\n'),
    );
  });

  it('the same as one string: no line break at the end, no carriage returns', () => {
    expect(buildEpcPayload(base)).toBe(
      'BCD\n002\n1\nSCT\nBJEXDE2KXXX\nJana Petersen\nDE89370400440532013000\nEUR1234.56\n\n\nRE-1001',
    );
  });

  it('without BIC, with umlauts (UTF-8), a few cents', () => {
    expect(
      build({ name: 'Jürgen Möller', bic: null, amountCents: 5, remittance: 'RE-2027-0042' }),
    ).toBe('BCD\n002\n1\nSCT\n\nJürgen Möller\nDE89370400440532013000\nEUR0.05\n\n\nRE-2027-0042');
  });

  it('without remittance the amount ends the payload', () => {
    expect(build({ remittance: '', amountCents: 1000 })).toBe(
      'BCD\n002\n1\nSCT\nBJEXDE2KXXX\nJana Petersen\nDE89370400440532013000\nEUR10.00',
    );
  });
});

describe('R-PAY-01: the amount comes from integer cents', () => {
  it.each([
    [1, 'EUR0.01'],
    [10, 'EUR0.10'],
    [100, 'EUR1.00'],
    [35_950, 'EUR359.50'],
    [100_000_00, 'EUR100000.00'],
    [99_999_999_999, 'EUR999999999.99'],
  ])('%i cents → %s', (cents, expected) => {
    expect(epcAmount(cents)).toBe(expected);
    expect(linesOf(build({ amountCents: cents }))[7]).toBe(expected);
  });

  it.each([0, -1, -12_345, 100_000_000_000, 12.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    '%s cents → no code',
    (cents) => {
      expect(epcAmount(cents)).toBeNull();
      expect(build({ amountCents: cents })).toBeNull();
    },
  );
});

describe('R-PAY-01: IBAN and BIC', () => {
  it('the IBAN is written without spaces, upper case', () => {
    expect(linesOf(build({ iban: 'de89 3704 0044 0532 0130 00' }))[6]).toBe(IBAN);
  });

  it.each([
    ['wrong check digits', 'DE88370400440532013000'],
    ['too short', 'DE8937040044'],
    ['not an IBAN', 'Kontonummer folgt'],
    ['empty', ''],
  ])('an invalid IBAN (%s) gives no code', (_case, iban) => {
    expect(build({ iban })).toBeNull();
  });

  it('a BIC is upper-cased without spaces; one of 8 characters is kept', () => {
    expect(linesOf(build({ bic: 'bjex de2k' }))[4]).toBe('BJEXDE2K');
  });

  it.each(['XYZ', 'BJEXDE2KXX', 'BJ3XDE2KXXX', ''])(
    'an unreadable BIC (%j) is left out, the code stays',
    (bic) => {
      const lines = linesOf(build({ bic }));
      expect(lines).toHaveLength(11);
      expect(lines[4]).toBe('');
    },
  );
});

describe('R-PAY-01: name and remittance', () => {
  it('line breaks, tabs and control characters become one space; invisible characters go', () => {
    const lines = linesOf(
      build({
        name: ' Jana\r\nPetersen\t\u0000 Web\u200bdesign\u2028Kiel ',
        remittance: 'RE-\u202e1001\n',
      }),
    );
    expect(lines).toHaveLength(11);
    expect(lines[5]).toBe('Jana Petersen Webdesign Kiel');
    expect(lines[10]).toBe('RE-1001');
  });

  it('a name that is empty after cleaning gives no code', () => {
    expect(build({ name: '' })).toBeNull();
    expect(build({ name: ' \n\t\u0007 ' })).toBeNull();
  });

  it('the name is cut after 70 characters, the remittance after 140', () => {
    const lines = linesOf(build({ name: 'N'.repeat(71), remittance: 'R'.repeat(141) }));
    expect(lines[5]).toBe('N'.repeat(70));
    expect(lines[10]).toBe('R'.repeat(140));
    const exact = linesOf(build({ name: 'N'.repeat(70), remittance: 'R'.repeat(140) }));
    expect(exact[5]).toBe('N'.repeat(70));
    expect(exact[10]).toBe('R'.repeat(140));
  });

  it('cuts in characters, never inside one', () => {
    const name = `${'a'.repeat(69)}😀b`;
    expect(linesOf(build({ name }))[5]).toBe(`${'a'.repeat(69)}😀`);
  });

  it('a cut never leaves a space at the end of the line', () => {
    expect(linesOf(build({ name: `${'a'.repeat(69)} b` }))[5]).toBe('a'.repeat(69));
  });
});

describe('R-PAY-01: length', () => {
  it('the longest ASCII payload fits: 278 bytes', () => {
    const payload = build({
      name: 'N'.repeat(70),
      remittance: 'R'.repeat(140),
      amountCents: 99_999_999_999,
    });
    expect(payload).not.toBeNull();
    // 3 + 3 + 1 + 3 + 11 + 70 + 22 + 15 + 0 + 0 + 140 characters and 10 line breaks
    expect(bytes(payload!)).toBe(278);
  });

  it('more than 331 bytes (UTF-8) gives no code', () => {
    // 70 × 3 bytes + 140 × 2 bytes alone are 490 bytes.
    expect(build({ name: '€'.repeat(70), remittance: 'ü'.repeat(140) })).toBeNull();
  });

  it('exactly 331 bytes is still allowed, 332 not', () => {
    // Without BIC and remittance: 3+3+1+3+0+name+22+10 characters + 7 line breaks = 49 + name.
    const fixed = bytes(build({ name: 'x', bic: null, remittance: '' })!) - 1;
    expect(fixed).toBe(49);
    // A remittance adds 3 line breaks and itself; the name is at most 70 ASCII bytes.
    const remittanceBytes = EPC_MAX_PAYLOAD_BYTES - fixed - 3 - 70;
    const ü = 'ü'.repeat(Math.floor(remittanceBytes / 2));
    const fill = 'r'.repeat(remittanceBytes % 2);
    const exact = build({ name: 'N'.repeat(70), bic: null, remittance: `${ü}${fill}` });
    expect(bytes(exact!)).toBe(EPC_MAX_PAYLOAD_BYTES);
    const over = build({ name: 'N'.repeat(70), bic: null, remittance: `${ü}${fill}r` });
    expect(over).toBeNull();
  });
});
