// camt.053 import against a real PostgreSQL: the same way as the CSV import –
// file → preview → confirmation → lines – with the statement's period and closing balance, no
// line twice (R-BANK-02/03), a change of format without duplicates, and every refusal of the
// whole file. All statements are invented (`camtFile` in testing.ts).
import { createHash } from 'node:crypto';
import {
  bankImportSchema,
  importFormatMismatchErrorDetailsSchema,
  importPreviewResponseSchema,
  paymentAccountSchema,
  transactionListResponseSchema,
  type BankImport,
  type ImportPreview,
  type PaymentAccount,
  type Transaction,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  auditOf,
  CAMT_IBAN,
  camtFile,
  countRows,
  createAccount,
  errorOf,
  eventsOf,
  importFile,
  n26File,
  startBankBed,
  uploadForm,
  type BankBed,
  type CamtEntrySpec,
} from './testing.ts';

let t: BankBed;
const owner = () => t.sessions.owner;
const XML_NAME = 'auszug.xml';

beforeAll(async () => {
  t = await startBankBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const camtAccount = (overrides: { name?: string; iban?: string } = {}): Promise<PaymentAccount> =>
  createAccount(t, { iban: CAMT_IBAN, importProfile: 'camt053', ...overrides });

const preview = (accountId: string, content: string | Uint8Array, session = owner()) =>
  t.call('POST', '/imports/preview', {
    session,
    form: uploadForm(content, { accountId }, XML_NAME),
  });

async function previewOk(accountId: string, content: string): Promise<ImportPreview> {
  const response = await preview(accountId, content);
  expect(response.status).toBe(200);
  return importPreviewResponseSchema.parse(await response.json());
}

const confirm = (accountId: string, content: string, sha256: string, include?: string) =>
  t.call('POST', '/imports', {
    session: owner(),
    form: uploadForm(
      content,
      { accountId, sha256, ...(include === undefined ? {} : { include }) },
      XML_NAME,
    ),
  });

async function importCamt(
  accountId: string,
  content: string,
  include?: string,
): Promise<BankImport> {
  const shown = await previewOk(accountId, content);
  const response = await confirm(accountId, content, shown.sha256, include);
  expect(response.status).toBe(201);
  return bankImportSchema.parse(await response.json());
}

async function transactionsOf(accountId: string): Promise<Transaction[]> {
  const response = await t.call('GET', `/transactions?accountId=${accountId}&limit=200&sort=date`, {
    session: owner(),
  });
  expect(response.status).toBe(200);
  return transactionListResponseSchema.parse(await response.json()).items;
}

async function accountOf(accountId: string): Promise<PaymentAccount> {
  const response = await t.call('GET', `/accounts/${accountId}`, { session: owner() });
  return paymentAccountSchema.parse(await response.json());
}

const out = (date: string, amount: string, ref?: string): CamtEntrySpec => ({
  date,
  amount,
  direction: 'DBIT',
  ...(ref ? { ref } : {}),
  name: 'Muster Hosting GmbH',
  reference: `Posten ${date}`,
});

describe('R-BANK-01: a camt.053 statement becomes lines', () => {
  it('maps every booked entry; the period is the statement period, pending entries are counted', async () => {
    const account = await camtAccount({ name: 'CAMT Lesekonto' });
    const content = camtFile({
      from: '2027-03-01',
      to: '2027-03-31',
      closing: { cents: 113_510, date: '2027-03-31' },
      entries: [
        {
          date: '2027-03-02',
          amount: '1190.00',
          direction: 'CRDT',
          ref: '2027030200001',
          name: 'Holzwerk Muster GmbH',
          reference: 'Rechnung RE-2027-0012',
        },
        out('2027-03-05', '54.90', '2027030500002'),
        { ...out('2027-03-31', '30.00'), status: 'PDNG' },
      ],
    });
    const shown = await previewOk(account.id, content);
    expect(shown).toMatchObject({
      profile: 'camt053',
      fileName: XML_NAME,
      rowsTotal: 2,
      rowsNew: 2,
      rowsDuplicate: 0,
      rowsInvalid: 0,
      period: { from: '2027-03-01', to: '2027-03-31' },
      inCents: 119_000,
      outCents: -5490,
      statement: {
        closingBalance: { amountCents: 113_510, date: '2027-03-31' },
        updatesBankBalance: true,
        pendingSkipped: 1,
        balancesAddUp: null,
      },
      possiblyExisting: null,
    });
    expect(shown.newRows.map((row) => row.line)).toEqual([2, 1]);

    const imported = await importCamt(account.id, content);
    expect(imported).toMatchObject({
      profile: 'camt053',
      rowsNew: 2,
      period: { from: '2027-03-01', to: '2027-03-31' },
    });
    expect(imported.file).toMatchObject({ mime: 'application/xml', name: XML_NAME });

    const [incoming, outgoing] = await transactionsOf(account.id);
    expect(incoming).toMatchObject({
      bookingDate: '2027-03-02',
      valueDate: '2027-03-02',
      amountCents: 119_000,
      counterpartyName: 'Holzwerk Muster GmbH',
      counterpartyIban: 'DE73990123452000000002',
      reference: 'Rechnung RE-2027-0012',
      type: 'transfer',
      state: 'open',
      openCents: 119_000,
      importId: imported.id,
    });
    expect(outgoing).toMatchObject({ amountCents: -5490, counterpartyName: 'Muster Hosting GmbH' });

    // R-BANK-05: the entry as delivered, and the bank's reference in its own column.
    const detail = await t.call('GET', `/transactions/${incoming?.id}`, { session: owner() });
    expect(await detail.json()).toMatchObject({
      raw: { AcctSvcrRef: '2027030200001', Amt: '1190.00', 'Amt/@Ccy': 'EUR', CdtDbtInd: 'CRDT' },
    });
    const [row] = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .select({ bankTxId: schema.transactions.bankTxId })
        .from(schema.transactions)
        .where(eq(schema.transactions.id, incoming?.id ?? '')),
    );
    expect(row?.bankTxId).toBe('2027030200001');
  }, 30_000);

  it('reads version .08 the same way', async () => {
    const account = await camtAccount();
    const imported = await importCamt(
      account.id,
      camtFile({
        version: '08',
        entries: [{ ...out('2027-03-03', '12.00'), name: 'Pty Beispiel' }],
      }),
    );
    expect(imported.rowsNew).toBe(1);
    expect((await transactionsOf(account.id))[0]?.counterpartyName).toBe('Pty Beispiel');
  });

  it('without FrToDt the period is that of the booking days', async () => {
    const account = await camtAccount();
    const imported = await importCamt(
      account.id,
      camtFile({ entries: [out('2027-03-03', '1.00'), out('2027-03-09', '2.00')] }),
    );
    expect(imported.period).toEqual({ from: '2027-03-03', to: '2027-03-09' });
  });

  it('a statement without entries is no error: it brings its balance and period', async () => {
    const account = await camtAccount();
    const content = camtFile({
      from: '2027-02-01',
      to: '2027-02-28',
      closing: { cents: 0, date: '2027-02-28' },
      entries: [],
    });
    const shown = await previewOk(account.id, content);
    expect(shown).toMatchObject({
      rowsTotal: 0,
      rowsNew: 0,
      statement: { updatesBankBalance: true },
    });
    expect((await importCamt(account.id, content)).period).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    });
  });
});

describe('R-BANK-02 / R-BANK-03: no CAMT line twice', () => {
  it('the same statement twice: the second import has 0 new', async () => {
    const account = await camtAccount();
    const content = camtFile({
      entries: [out('2027-03-01', '10.00', 'A1'), out('2027-03-02', '20.00')],
    });
    await importCamt(account.id, content);
    const again = await importCamt(account.id, content);
    expect(again).toMatchObject({ rowsNew: 0, rowsDuplicate: 2 });
    expect(await transactionsOf(account.id)).toHaveLength(2);
  });

  it('two overlapping statements (bank reference and without) give every line once', async () => {
    const account = await camtAccount();
    await importCamt(
      account.id,
      camtFile({
        entries: [
          out('2027-03-01', '10.00', 'R1'),
          out('2027-03-10', '20.00'),
          out('2027-03-15', '5.00', 'R3'),
        ],
      }),
    );
    // The same bookings again – one with another text, which the bank reference still knows.
    const second = await importCamt(
      account.id,
      camtFile({
        entries: [
          { ...out('2027-03-15', '5.00', 'R3'), reference: 'anderer Text' },
          out('2027-03-10', '20.00'),
          out('2027-03-20', '7.00', 'R4'),
        ],
      }),
    );
    expect(second).toMatchObject({ rowsNew: 1, rowsDuplicate: 2 });
    expect((await transactionsOf(account.id)).map((row) => row.bookingDate)).toEqual([
      '2027-03-01',
      '2027-03-10',
      '2027-03-15',
      '2027-03-20',
    ]);
  });

  it('two confirmations of the same statement at the same time store its lines once', async () => {
    const account = await camtAccount();
    const content = camtFile({
      entries: [out('2027-03-01', '1.00', 'P1'), out('2027-03-02', '2.00', 'P2')],
    });
    const shown = await previewOk(account.id, content);
    const responses = await Promise.all([
      confirm(account.id, content, shown.sha256),
      confirm(account.id, content, shown.sha256),
    ]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const imports = await Promise.all(
      responses.map(async (response) => bankImportSchema.parse(await response.json())),
    );
    expect(imports.map((item) => item.rowsNew).sort()).toEqual([0, 2]);
    expect(await transactionsOf(account.id)).toHaveLength(2);
  }, 30_000);
});

describe('one format per account: changing N26-CSV → CAMT.053 with an overlap', () => {
  it('lines up to the last N26 day are held back unless chosen; no line is doubled', async () => {
    const account = await createAccount(t, { iban: CAMT_IBAN, importProfile: 'n26_csv' });
    await importFile(
      t,
      account.id,
      n26File(
        { date: '2027-03-01', amount: '-10.00', reference: 'Posten 1' },
        { date: '2027-03-10', amount: '-20.00', reference: 'Posten 2' },
      ),
    );
    const changed = await t.call('PATCH', `/accounts/${account.id}`, {
      session: owner(),
      body: { importProfile: 'camt053' },
    });
    expect(changed.status).toBe(200);

    // The CAMT statement repeats March 1 and 10 (under other fingerprints) and adds March 10 bis
    // and March 12.
    const content = camtFile({
      entries: [
        out('2027-03-01', '10.00', 'C1'),
        out('2027-03-10', '20.00', 'C2'),
        out('2027-03-10', '3.00', 'C3'),
        out('2027-03-12', '30.00', 'C4'),
      ],
    });
    const shown = await previewOk(account.id, content);
    expect(shown).toMatchObject({
      rowsTotal: 4,
      rowsNew: 1,
      rowsDuplicate: 3,
      outCents: -3000,
      possiblyExisting: { count: 3, through: '2027-03-10' },
    });
    expect(shown.possiblyExisting?.rows.map((row) => [row.line, row.bookingDate])).toEqual([
      [1, '2027-03-01'],
      [2, '2027-03-10'],
      [3, '2027-03-10'],
    ]);
    expect(shown.newRows.map((row) => row.line)).toEqual([4]);

    // A line that is not held back cannot be "included".
    const wrong = await confirm(account.id, content, shown.sha256, '4');
    expect(wrong.status).toBe(400);
    expect((await errorOf(wrong)).code).toBe('VALIDATION_FAILED');
    const malformed = await confirm(account.id, content, shown.sha256, '1;2');
    expect(malformed.status).toBe(400);

    // Line 3 really is new: the user picks it.
    const response = await confirm(account.id, content, shown.sha256, '3');
    expect(response.status).toBe(201);
    expect(bankImportSchema.parse(await response.json())).toMatchObject({
      profile: 'camt053',
      rowsNew: 2,
      rowsDuplicate: 2,
      outCents: -3300,
    });
    expect((await transactionsOf(account.id)).map((row) => row.amountCents)).toEqual([
      -1000, -2000, -300, -3000,
    ]);

    // Next statement in CAMT: the CAMT lines are known by their fingerprint; still nothing doubles.
    const next = await importCamt(
      account.id,
      camtFile({ entries: [out('2027-03-12', '30.00', 'C4'), out('2027-03-20', '4.00', 'C5')] }),
    );
    expect(next).toMatchObject({ rowsNew: 1, rowsDuplicate: 1 });
    expect(await transactionsOf(account.id)).toHaveLength(5);
  }, 30_000);

  it('an N26 account keeps its preview unchanged: nothing is held back', async () => {
    const account = await createAccount(t);
    await importFile(t, account.id, n26File({ date: '2027-03-10', amount: '-1.00' }));
    const response = await t.call('POST', '/imports/preview', {
      session: owner(),
      form: uploadForm(n26File({ date: '2027-03-01', amount: '-2.00' }), { accountId: account.id }),
    });
    expect(importPreviewResponseSchema.parse(await response.json())).toMatchObject({
      rowsNew: 1,
      possiblyExisting: null,
      statement: null,
    });
  });
});

describe('R-BANK-06: closing balance as "Saldo laut Bank"', () => {
  it('is stored by the import, compared, and not overwritten by an older statement', async () => {
    const account = await camtAccount();
    await importCamt(
      account.id,
      camtFile({
        entries: [{ date: '2027-03-02', amount: '100.00', direction: 'CRDT', ref: 'S1' }],
        closing: { cents: 10_000, date: '2027-03-31' },
      }),
    );
    expect(await accountOf(account.id)).toMatchObject({
      bankBalanceCents: 10_000,
      bankBalanceDate: '2027-03-31',
      bankBalanceDifferenceCents: 0,
    });
    const updates = await eventsOf(t, account.id, 'bank.account_updated');
    expect(updates.at(-1)?.payload).toEqual({
      accountId: account.id,
      fields: ['bankBalanceCents', 'bankBalanceDate'],
    });

    // February comes later: its balance is older and stays out; the lines come in.
    const february = camtFile({
      entries: [{ date: '2027-02-10', amount: '5.00', direction: 'DBIT', ref: 'S0' }],
      closing: { cents: -500, date: '2027-02-28' },
    });
    expect((await previewOk(account.id, february)).statement?.updatesBankBalance).toBe(false);
    await importCamt(account.id, february);
    expect(await accountOf(account.id)).toMatchObject({
      bankBalanceCents: 10_000,
      bankBalanceDate: '2027-03-31',
      // R-BANK-06 stays a warning: the bank said 100.00 on March 31, BillJack now counts 95.00.
      bankBalanceDifferenceCents: 500,
    });

    // A statement of the same day replaces it; a newer one too.
    await importCamt(
      account.id,
      camtFile({ entries: [], closing: { cents: 9500, date: '2027-03-31' } }),
    );
    expect((await accountOf(account.id)).bankBalanceCents).toBe(9500);
    await importCamt(
      account.id,
      camtFile({ entries: [], closing: { cents: 9500, date: '2027-04-30' } }),
    );
    expect(await accountOf(account.id)).toMatchObject({
      bankBalanceCents: 9500,
      bankBalanceDate: '2027-04-30',
      bankBalanceDifferenceCents: 0,
    });
  }, 30_000);

  it('a balance entered by hand that is newer stays', async () => {
    const account = await createAccount(t, {
      iban: CAMT_IBAN,
      importProfile: 'camt053',
      bankBalanceCents: 777,
      bankBalanceDate: '2027-06-30',
    });
    await importCamt(
      account.id,
      camtFile({ entries: [], closing: { cents: 1, date: '2027-03-31' } }),
    );
    expect(await accountOf(account.id)).toMatchObject({
      bankBalanceCents: 777,
      bankBalanceDate: '2027-06-30',
    });
  });
});

/** Code and `details` of an error answer, `details` read with the contract's schema. */
async function mismatchOf(response: Response) {
  const { error } = z
    .object({
      error: z.object({
        code: z.string(),
        message: z.string(),
        requestId: z.string(),
        details: importFormatMismatchErrorDetailsSchema,
      }),
    })
    .strict()
    .parse(await response.json());
  return { code: error.code, details: error.details };
}

describe('the whole file is refused – and nothing is written', () => {
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00]);
  const statement = camtFile({ entries: [out('2027-03-01', '1.00')] });
  const cases: readonly (readonly [string, string | Uint8Array, number, string])[] = [
    ['a ZIP archive', zip, 422, 'BANK_IMPORT_ARCHIVE'],
    [
      'a DTD with an entity',
      statement.replace('<Document', '<!DOCTYPE Document [<!ENTITY x "y">]>\n<Document'),
      422,
      'BANK_IMPORT_XML_INVALID',
    ],
    ['broken XML', statement.replace('</Stmt>', ''), 422, 'BANK_IMPORT_XML_INVALID'],
    [
      'an unknown CAMT version',
      statement.replace('camt.053.001.02', 'camt.053.001.13'),
      422,
      'BANK_IMPORT_FORMAT_UNSUPPORTED',
    ],
    [
      'another XML document',
      '<?xml version="1.0"?><Invoice xmlns="urn:example:invoice"><Id>1</Id></Invoice>',
      422,
      'BANK_IMPORT_FORMAT_UNSUPPORTED',
    ],
    [
      'a statement of another account',
      camtFile({ iban: 'DE51990123455000000005', entries: [out('2027-03-01', '1.00')] }),
      422,
      'BANK_IMPORT_ACCOUNT_MISMATCH',
    ],
    [
      'an entry in another currency',
      statement.replace('<Amt Ccy="EUR">1.00', '<Amt Ccy="USD">1.00'),
      422,
      'BANK_IMPORT_CURRENCY_UNSUPPORTED',
    ],
    [
      'active markup in the document',
      statement.replace('<GrpHdr>', '<GrpHdr><script>1</script>'),
      415,
      'UNSUPPORTED_FILE_TYPE',
    ],
  ];

  it.each(cases)('%s – preview and confirmation alike', async (_case, content, status, code) => {
    const account = await camtAccount();
    const before = await countRows(t, t.bed.workspaces.a);
    const shown = await preview(account.id, content);
    expect(shown.status).toBe(status);
    expect((await errorOf(shown)).code).toBe(code);
    const response = await t.call('POST', '/imports', {
      session: owner(),
      form: uploadForm(content, { accountId: account.id, sha256: '0'.repeat(64) }, XML_NAME),
    });
    // The checksum is compared first; with the right one the same refusal follows.
    expect(response.status).toBe(409);
    const sha256 = createHash('sha256').update(content).digest('hex');
    const confirmed = await t.call('POST', '/imports', {
      session: owner(),
      form: uploadForm(content, { accountId: account.id, sha256 }, XML_NAME),
    });
    expect(confirmed.status).toBe(status);
    expect((await errorOf(confirmed)).code).toBe(code);
    expect(await countRows(t, t.bed.workspaces.a)).toEqual(before);
  });

  it('a CSV on a CAMT account and a CAMT file on an N26 account name both formats', async () => {
    const camt = await camtAccount();
    const csvOnCamt = await preview(camt.id, n26File({ date: '2027-03-01', amount: '-1.00' }));
    expect(csvOnCamt.status).toBe(422);
    expect(await mismatchOf(csvOnCamt)).toEqual({
      code: 'BANK_IMPORT_FORMAT_MISMATCH',
      details: { expected: 'camt053', found: 'csv' },
    });

    const n26 = await createAccount(t, { iban: CAMT_IBAN });
    const camtOnN26 = await preview(n26.id, camtFile({ entries: [out('2027-03-01', '1.00')] }));
    expect(camtOnN26.status).toBe(422);
    expect(await mismatchOf(camtOnN26)).toEqual({
      code: 'BANK_IMPORT_FORMAT_MISMATCH',
      details: { expected: 'n26_csv', found: 'camt053' },
    });
  });

  it('a ZIP archive on an N26 account gets the same hint', async () => {
    const account = await createAccount(t);
    const response = await t.call('POST', '/imports/preview', {
      session: owner(),
      form: uploadForm(zip, { accountId: account.id }, 'umsaetze.csv'),
    });
    expect(response.status).toBe(422);
    expect((await errorOf(response)).code).toBe('BANK_IMPORT_ARCHIVE');
  });
});

describe('R-BANK-04: unreadable entries are named, the rest imports', () => {
  it('counts and names an unreadable amount by its entry number', async () => {
    const account = await camtAccount();
    const shown = await previewOk(
      account.id,
      camtFile({ entries: [out('2027-03-01', '1,50'), out('2027-03-02', '2.00')] }),
    );
    expect(shown).toMatchObject({ rowsTotal: 2, rowsNew: 1, rowsInvalid: 1 });
    expect(shown.invalidRows[0]).toMatchObject({
      line: 1,
      problem: 'amount_invalid',
      value: '1,50',
    });
  });
});

describe('text from the statement is data', () => {
  it('no log, event or audit entry carries IBANs, names or references', async () => {
    const account = await camtAccount();
    const imported = await importCamt(
      account.id,
      camtFile({
        entries: [
          {
            ...out('2027-03-01', '1.00'),
            name: 'Geheimnis <Händler> & Co',
            reference: 'GEHEIMER-VERWENDUNGSZWECK-4711',
          },
        ],
      }),
    );
    expect((await transactionsOf(account.id))[0]).toMatchObject({
      counterpartyName: 'Geheimnis <Händler> & Co',
    });
    const events = await eventsOf(t, imported.id);
    const audit = await auditOf(t, 'bank_import', imported.id);
    for (const text of [JSON.stringify([events, audit]), t.bed.logLines.join('\n')]) {
      expect(text).not.toContain('GEHEIMER-VERWENDUNGSZWECK');
      expect(text).not.toContain('Geheimnis');
      expect(text).not.toContain('DE73990123452000000002');
      expect(text).not.toContain(CAMT_IBAN);
    }
    expect(events.map((event) => event.payload)).toEqual([
      {
        importId: imported.id,
        accountId: account.id,
        rowsNew: 1,
        rowsDuplicate: 0,
        rowsInvalid: 0,
        from: '2027-03-01',
        to: '2027-03-01',
        profile: 'camt053',
      },
    ]);
  });
});

describe('access and isolation', () => {
  const content = camtFile({ entries: [out('2027-03-01', '1.00')] });

  it('without a session 401, read-only 403, another workspace 404', async () => {
    const account = await camtAccount();
    const form = (fields: Record<string, string>) => uploadForm(content, fields, XML_NAME);
    expect(
      (await t.call('POST', '/imports/preview', { form: form({ accountId: account.id }) })).status,
    ).toBe(401);
    expect((await preview(account.id, content, t.sessions.readonly)).status).toBe(403);
    expect((await preview(account.id, content, t.sessions.ownerB)).status).toBe(404);
    const shown = await previewOk(account.id, content);
    const fields = { accountId: account.id, sha256: shown.sha256 };
    expect((await t.call('POST', '/imports', { form: form(fields) })).status).toBe(401);
    expect(
      (await t.call('POST', '/imports', { session: t.sessions.readonly, form: form(fields) }))
        .status,
    ).toBe(403);
    expect(
      (await t.call('POST', '/imports', { session: t.sessions.ownerB, form: form(fields) })).status,
    ).toBe(404);
    expect(await transactionsOf(account.id)).toHaveLength(0);
  });

  it('a member may import', async () => {
    const account = await camtAccount();
    const shown = await previewOk(account.id, content);
    const response = await t.call('POST', '/imports', {
      session: t.sessions.member,
      form: uploadForm(content, { accountId: account.id, sha256: shown.sha256 }, XML_NAME),
    });
    expect(response.status).toBe(201);
    // `custom_csv` can be chosen (custom-csv-import.integration.test.ts).
  });
});
