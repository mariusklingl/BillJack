// The camt.053 reader against invented statements (fixtures/camt053, see the README there).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeXmlText, readCamt053, type CamtEntry, type CamtStatement } from './camt053.ts';
import { fingerprintInput, planImport, sequenceRows } from './fingerprint.ts';
import { isZipArchive, sniffBankFile } from './format.ts';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/camt053/${name}`, import.meta.url), 'utf8');

const OWN_IBAN = 'DE48990123451000000001';
const LIMIT = { maxEntries: 20_000 };

function statementOf(text: string): CamtStatement {
  const result = readCamt053(text, LIMIT);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.statement;
}

function booked(statement: CamtStatement): CamtEntry[] {
  return statement.entries.filter((entry): entry is CamtEntry => entry.ok);
}

/** A minimal statement with the given entries (inner XML of `Stmt`, after `Acct`). */
const minimal = (entries: string, version = '02', iban = OWN_IBAN): string =>
  `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.${version}">
  <BkToCstmrStmt><Stmt><Id>1</Id><Acct><Id><IBAN>${iban}</IBAN></Id></Acct>${entries}</Stmt></BkToCstmrStmt>
</Document>`;

const entry = (fields: {
  amount?: string;
  indicator?: string;
  date?: string;
  ref?: string;
  info?: string;
  currency?: string;
}): string =>
  `<Ntry><Amt Ccy="${fields.currency ?? 'EUR'}">${fields.amount ?? '10.00'}</Amt>` +
  `<CdtDbtInd>${fields.indicator ?? 'DBIT'}</CdtDbtInd><Sts>BOOK</Sts>` +
  `<BookgDt><Dt>${fields.date ?? '2027-03-01'}</Dt></BookgDt>` +
  (fields.ref ? `<AcctSvcrRef>${fields.ref}</AcctSvcrRef>` : '') +
  `<AddtlNtryInf>${fields.info ?? 'Posten'}</AddtlNtryInf></Ntry>`;

describe('R-BANK-01: format by content (CAMT)', () => {
  it('recognizes the versions .02, .04 and .08 by the namespace of the root, with or without prefix', () => {
    expect(sniffBankFile(fixture('v02-basic.xml'))).toEqual({
      kind: 'camt053',
      version: 'camt.053.001.02',
    });
    expect(sniffBankFile(fixture('v04-reversal.xml'))).toEqual({
      kind: 'camt053',
      version: 'camt.053.001.04',
    });
    expect(sniffBankFile(fixture('v08-batch.xml'))).toEqual({
      kind: 'camt053',
      version: 'camt.053.001.08',
    });
  });

  it('knows an unknown camt.053 version as such, other XML as XML and a CSV as text', () => {
    expect(sniffBankFile(fixture('unknown-version.xml'))).toEqual({
      kind: 'camt053',
      version: null,
    });
    expect(sniffBankFile('<?xml version="1.0"?><Invoice xmlns="urn:x"/>')).toEqual({ kind: 'xml' });
    expect(sniffBankFile('Booking Date,Value Date\n')).toEqual({ kind: 'text' });
  });

  it('recognizes a ZIP archive by its signature, not by its name', () => {
    expect(isZipArchive(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]))).toBe(true);
    expect(isZipArchive(new Uint8Array([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
    expect(isZipArchive(new TextEncoder().encode('PK,1,2\n'))).toBe(false);
  });

  it('refuses an unknown version as a whole', () => {
    expect(readCamt053(fixture('unknown-version.xml'), LIMIT)).toEqual({
      ok: false,
      reason: 'format_unsupported',
    });
  });
});

describe('R-BANK-01: reading XML safely', () => {
  it('refuses a DTD with an entity before parsing anything', () => {
    expect(readCamt053(fixture('doctype.xml'), LIMIT)).toEqual({
      ok: false,
      reason: 'xml_invalid',
    });
  });

  it('refuses XML that is not well-formed', () => {
    expect(readCamt053(fixture('broken.xml'), LIMIT)).toEqual({ ok: false, reason: 'xml_invalid' });
  });

  it('refuses nesting far deeper than a statement needs', () => {
    const deep = `${'<X>'.repeat(60)}1${'</X>'.repeat(60)}`;
    expect(readCamt053(minimal(entry({}).replace('Posten', deep)), LIMIT)).toEqual({
      ok: false,
      reason: 'xml_invalid',
    });
  });

  it('refuses names that could pollute objects', () => {
    expect(readCamt053(minimal(`${entry({})}<__proto__>x</__proto__>`), LIMIT)).toEqual({
      ok: false,
      reason: 'xml_invalid',
    });
  });

  it('refuses a file without a statement', () => {
    expect(
      readCamt053(
        '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt/></Document>',
        LIMIT,
      ),
    ).toEqual({ ok: false, reason: 'xml_invalid' });
  });

  it('refuses more entries than allowed', () => {
    const text = minimal(entry({}) + entry({}) + entry({}));
    expect(readCamt053(text, { maxEntries: 2 })).toEqual({ ok: false, reason: 'too_many_entries' });
    expect(readCamt053(text, { maxEntries: 3 }).ok).toBe(true);
  });

  it('resolves the predefined entities and character references, markup stays text', () => {
    expect(decodeXmlText('M&amp;M &lt;script&gt; &#228;&#x00FC; &#0; &unknown;')).toBe(
      'M&M <script> äü \uFFFD &unknown;',
    );
    const [line] = booked(statementOf(minimal(entry({ info: '&lt;b&gt;Fett&lt;/b&gt;' }))));
    expect(line?.movement.reference).toBe('<b>Fett</b>');
  });
});

describe('R-BANK-01: one entry becomes one line (camt.053.001.02)', () => {
  const statement = statementOf(fixture('v02-basic.xml'));
  const [transfer, debit, card] = booked(statement);

  it('reads the account, the period of the statement and the closing balance', () => {
    expect(statement).toMatchObject({
      version: 'camt.053.001.02',
      iban: OWN_IBAN,
      period: { from: '2027-03-01', to: '2027-03-31' },
      closingBalance: { amountCents: 212_760, date: '2027-03-31' },
      balancesAddUp: true,
    });
  });

  it('R-GELD-01: amounts are integer cents from the text, the sign from CdtDbtInd', () => {
    expect(transfer?.movement.amountCents).toBe(119_000);
    expect(debit?.movement.amountCents).toBe(-4990);
    expect(card?.movement.amountCents).toBe(-1250);
  });

  it('skips a pending entry and counts it', () => {
    expect(statement.pendingSkipped).toBe(1);
    expect(statement.entries).toHaveLength(3);
    expect(statement.entries.map((item) => item.index)).toEqual([1, 2, 3]);
  });

  it('takes the debtor of money coming in and the creditor of money going out', () => {
    expect(transfer?.movement).toMatchObject({
      bookingDate: '2027-03-02',
      valueDate: '2027-03-02',
      counterpartyName: 'Holzwerk Muster GmbH',
      counterpartyIban: 'DE73990123452000000002',
      type: 'transfer',
      reference: 'Rechnung RE-2027-0012 M&M Projekt',
      original: null,
    });
    expect(debit?.movement).toMatchObject({
      counterpartyName: 'Muster Hosting GmbH',
      counterpartyIban: 'DE98990123453000000003',
      type: 'direct_debit',
      // Several `Ustrd` are joined with a space.
      reference: 'Servermiete Maerz Kundennr. 4711',
    });
    expect(debit).toMatchObject({
      bankReference: '2027030500002',
      endToEndId: 'HOST-2027-03-77',
      mandateRef: 'MANDAT-0815',
    });
  });

  it('keeps the original amount of a payment in another currency', () => {
    expect(card?.movement).toMatchObject({
      type: 'card',
      valueDate: '2027-03-09',
      counterpartyName: 'CLOUD TOOLS EXAMPLE INC',
      counterpartyIban: null,
      reference: 'Kartenzahlung',
      original: { amountCents: 1350, currency: 'USD', exchangeRate: '1.08' },
    });
  });

  it('R-BANK-05: keeps everything of the entry as path → value', () => {
    expect(debit?.raw).toMatchObject({
      Amt: '49.90',
      'Amt/@Ccy': 'EUR',
      CdtDbtInd: 'DBIT',
      'BookgDt/Dt': '2027-03-05',
      'NtryDtls/TxDtls/Refs/MndtId': 'MANDAT-0815',
      'NtryDtls/TxDtls/RmtInf/Ustrd[1]': 'Servermiete Maerz',
      'NtryDtls/TxDtls/RmtInf/Ustrd[2]': 'Kundennr. 4711',
    });
  });
});

describe('R-BANK-01: reversal, fee, entry without bank reference (camt.053.001.04)', () => {
  const statement = statementOf(fixture('v04-reversal.xml'));
  const [collected, reversed, fee] = booked(statement);

  it('normalizes the IBAN of the account and takes NtryRef when AcctSvcrRef is missing', () => {
    expect(statement.iban).toBe(OWN_IBAN);
    expect(collected?.bankReference).toBe('LS-0001');
  });

  it('a reversal keeps the direction its CdtDbtInd states – the balances add up', () => {
    // RvslInd marks a reversal; CdtDbtInd already is its direction (ISO 20022 usage rule:
    // DBIT + RvslInd = the original was a credit). Turning the sign again would break the sum.
    expect(collected?.movement.amountCents).toBe(7500);
    expect(reversed?.movement.amountCents).toBe(-7500);
    expect(reversed?.raw['RvslInd']).toBe('true');
    expect(reversed?.movement.counterpartyName).toBe('Erika Beispiel');
    expect(statement.balancesAddUp).toBe(true);
    expect(statement.closingBalance).toEqual({ amountCents: 48_000, date: '2027-04-30' });
  });

  it('a fee without details takes its text from AddtlNtryInf', () => {
    expect(fee?.movement).toMatchObject({
      type: 'fee',
      counterpartyName: null,
      reference: 'Kontofuehrung April',
      amountCents: -2000,
      valueDate: null,
    });
    expect(fee?.bankReference).toBeNull();
  });
});

describe('R-BANK-01: version .08 and a batch', () => {
  const statement = statementOf(fixture('v08-batch.xml'));
  const [batch, incoming] = booked(statement);

  it('reads Sts/Cd and the party one level down (Pty)', () => {
    expect(statement.version).toBe('camt.053.001.08');
    expect(incoming?.movement).toMatchObject({
      amountCents: 25_000,
      counterpartyName: 'Holzwerk Muster GmbH',
      counterpartyIban: 'DE73990123452000000002',
      reference: 'RE-2027-0044',
    });
  });

  it('a batch stays one line with the entry amount; its parts stay in the raw record', () => {
    expect(statement.entries).toHaveLength(2);
    expect(batch?.movement).toMatchObject({
      amountCents: -30_000,
      counterpartyName: null,
      counterpartyIban: null,
      reference: 'SAMMLER 2 POSTEN',
      type: 'transfer',
    });
    expect(batch?.raw).toMatchObject({
      'NtryDtls/TxDtls[1]/Amt': '100.00',
      'NtryDtls/TxDtls[1]/RltdPties/Cdtr/Pty/Nm': 'Texterei Beispiel',
      'NtryDtls/TxDtls[2]/Amt': '200.00',
      'NtryDtls/TxDtls[2]/RmtInf/Ustrd': 'Honorar Mai',
    });
  });

  it('a negative closing balance keeps its sign', () => {
    expect(statement.closingBalance).toEqual({ amountCents: -15_000, date: '2027-05-31' });
    expect(statement.balancesAddUp).toBe(true);
  });
});

describe('R-BANK-01: several statements in one file', () => {
  it('reads all statements of the same account; period and closing balance span them', () => {
    const statement = statementOf(fixture('v02-two-statements.xml'));
    expect(booked(statement).map((line) => line.movement.amountCents)).toEqual([10_000, -4000]);
    expect(statement.period).toEqual({ from: '2027-02-01', to: '2027-03-31' });
    expect(statement.closingBalance).toEqual({ amountCents: 6000, date: '2027-03-31' });
    expect(statement.balancesAddUp).toBe(true);
  });

  it('refuses statements of two accounts', () => {
    expect(readCamt053(fixture('two-accounts.xml'), LIMIT)).toEqual({
      ok: false,
      reason: 'several_accounts',
    });
  });

  it('refuses a statement without an IBAN', () => {
    const text = minimal(entry({})).replace(`<IBAN>${OWN_IBAN}</IBAN>`, '<Othr><Id>42</Id></Othr>');
    expect(readCamt053(text, LIMIT)).toEqual({ ok: false, reason: 'account_missing' });
  });

  it('has no period when a statement states none', () => {
    expect(statementOf(minimal(entry({}))).period).toBeNull();
  });
});

describe('R-BANK-01: currency', () => {
  it('refuses an account in another currency than EUR', () => {
    expect(readCamt053(fixture('usd-account.xml'), LIMIT)).toEqual({
      ok: false,
      reason: 'currency',
    });
  });

  it('refuses an entry in another currency than EUR', () => {
    expect(readCamt053(minimal(entry({ currency: 'CHF' })), LIMIT)).toEqual({
      ok: false,
      reason: 'currency',
    });
  });
});

describe('R-BANK-04: unreadable entries are skipped, the rest is read', () => {
  it.each([
    ['an unreadable amount', { amount: '1.234,50' }, 'amount_invalid', '1.234,50'],
    ['an amount of 0', { amount: '0.00' }, 'amount_zero', '0.00'],
    ['no direction', { indicator: 'XXXX' }, 'credit_debit_invalid', 'XXXX'],
    ['an impossible booking day', { date: '2027-02-30' }, 'booking_date_invalid', '2027-02-30'],
  ] as const)('%s', (_case, fields, problem, value) => {
    const statement = statementOf(minimal(entry(fields) + entry({ amount: '5.00' })));
    expect(statement.entries[0]).toMatchObject({ ok: false, index: 1, problem, value });
    expect(statement.entries[1]).toMatchObject({ ok: true, index: 2 });
    expect(statement.balancesAddUp).toBeNull();
  });

  it('reports balances that do not add up instead of refusing', () => {
    const text = minimal(entry({ amount: '5.00' })).replace(
      '<Ntry>',
      '<Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2027-02-28</Dt></Dt></Bal>' +
        '<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2027-03-31</Dt></Dt></Bal><Ntry>',
    );
    expect(statementOf(text).balancesAddUp).toBe(false);
  });
});

describe('R-BANK-02 / R-BANK-03: fingerprint of a CAMT line', () => {
  const fingerprints = (statement: CamtStatement) =>
    sequenceRows(
      booked(statement).map((line) => ({
        fingerprint: fingerprintInput(line.fingerprintColumns),
        bookingDate: line.movement.bookingDate,
        amountCents: line.movement.amountCents,
      })),
    );

  it('uses the bank reference with account, day and amount when there is one', () => {
    const [line] = booked(statementOf(minimal(entry({ ref: 'REF-1', info: 'A' }))));
    const [same] = booked(statementOf(minimal(entry({ ref: 'REF-1', info: 'B' }))));
    expect(line?.fingerprintColumns).toEqual([
      'camt053',
      'ref',
      OWN_IBAN,
      'REF-1',
      '2027-03-01',
      '-1000',
    ]);
    // Another text of the same booking is the same booking.
    expect(same?.fingerprintColumns).toEqual(line?.fingerprintColumns);
  });

  it('treats NONREF like no reference: the normalized fields decide', () => {
    const [line] = booked(statementOf(minimal(entry({ ref: 'NONREF' }))));
    expect(line?.bankReference).toBeNull();
    expect(line?.fingerprintColumns.slice(0, 2)).toEqual(['camt053', 'fields']);
  });

  it('two identical entries without reference are both new and count up', () => {
    const rows = fingerprints(statementOf(minimal(entry({}) + entry({}))));
    expect(rows.map((row) => row.seq)).toEqual([1, 2]);
    expect(planImport(rows, new Map()).fresh).toHaveLength(2);
  });

  it('two overlapping statements give no duplicates', () => {
    const february = statementOf(
      minimal(entry({ ref: 'A', date: '2027-02-27' }) + entry({ ref: 'B', date: '2027-02-28' })),
    );
    const overlap = statementOf(
      minimal(entry({ ref: 'B', date: '2027-02-28' }) + entry({ ref: 'C', date: '2027-03-01' })),
    );
    const stored = new Map<string, number>();
    for (const row of fingerprints(february)) stored.set(row.fingerprint, row.seq);
    const plan = planImport(fingerprints(overlap), stored);
    expect(plan.fresh.map((row) => row.bookingDate)).toEqual(['2027-03-01']);
    expect(plan.existing).toHaveLength(1);
  });
});

describe('R-BANK-07: the periods of the statements of one file', () => {
  const statement = (id: string, from: string, to: string, day: string, ref: string) => `
    <Stmt>
      <Id>${id}</Id>
      <FrToDt><FrDtTm>${from}T00:00:00+01:00</FrDtTm><ToDtTm>${to}T23:59:59+01:00</ToDtTm></FrToDt>
      <Acct><Id><IBAN>${OWN_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry>
        <Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts>
        <BookgDt><Dt>${day}</Dt></BookgDt><AcctSvcrRef>${ref}</AcctSvcrRef>
      </Ntry>
    </Stmt>`;
  const file = (statements: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>BJ-TEST-F4</MsgId><CreDtTm>2027-04-01T06:00:00+02:00</CreDtTm></GrpHdr>
    ${statements}
  </BkToCstmrStmt>
</Document>`;

  it('names January and March apart, the whole file spans both', () => {
    const read = statementOf(
      file(
        statement('S-01', '2027-01-01', '2027-01-31', '2027-01-10', 'F4REF0001') +
          statement('S-03', '2027-03-01', '2027-03-31', '2027-03-10', 'F4REF0003'),
      ),
    );
    expect(read.period).toEqual({ from: '2027-01-01', to: '2027-03-31' });
    expect(read.periods).toEqual([
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-03-01', to: '2027-03-31' },
    ]);
  });

  it('has none when a statement states no period', () => {
    const read = statementOf(
      file(
        statement('S-01', '2027-01-01', '2027-01-31', '2027-01-10', 'F4REF0001') +
          statement('S-03', '2027-03-01', '2027-03-31', '2027-03-10', 'F4REF0003').replace(
            /<FrToDt>.*<\/FrToDt>/u,
            '',
          ),
      ),
    );
    expect(read.period).toBeNull();
    expect(read.periods).toBeNull();
  });
});
