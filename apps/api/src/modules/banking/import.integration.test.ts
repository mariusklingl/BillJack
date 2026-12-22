// CSV import against a real PostgreSQL: reading (R-BANK-01), recognizing known lines (R-BANK-02,
// R-BANK-03), preview before writing (R-BANK-04), unchanged lines and file (R-BANK-05), text from
// the file stays text, limits, access and isolation of workspaces.
import { createHash } from 'node:crypto';
import {
  bankImportListResponseSchema,
  bankImportSchema,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  paymentAccountListResponseSchema,
  paymentAccountSchema,
  transactionDetailSchema,
  transactionListResponseSchema,
  type Transaction,
} from '@billjack/contracts';
import { N26_HEADER } from '@billjack/domain';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditOf,
  countRows,
  createAccount,
  csvLine,
  errorOf,
  eventsOf,
  importFile,
  n26File,
  previewOf,
  sqlStateOf,
  startBankBed,
  uploadForm,
  type BankBed,
  type LineSpec,
} from './testing.ts';

let t: BankBed;
const owner = () => t.sessions.owner;
const workspaceA = () => t.bed.workspaces.a;

const transactionsOf = async (accountId: string): Promise<Transaction[]> => {
  const response = await t.call('GET', `/transactions?accountId=${accountId}&limit=200`, {
    session: owner(),
  });
  expect(response.status).toBe(200);
  return transactionListResponseSchema.parse(await response.json()).items;
};

const month = (prefix: string, days: number[], amount = '-10.00'): LineSpec[] =>
  days.map((day) => ({
    date: `${prefix}-${String(day).padStart(2, '0')}`,
    amount,
    reference: `Posten ${prefix}-${String(day)}`,
  }));

beforeAll(async () => {
  t = await startBankBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('R-BANK-01: reading the file', () => {
  it('reads invented lines; -107.1 becomes −10710 cents, the raw line stays', async () => {
    const account = await createAccount(t, { name: 'Lesekonto' });
    const content = n26File(
      {
        date: '2027-03-02',
        amount: '-107.1',
        name: 'Muster Hosting GmbH',
        iban: 'DE89 3704 0044 0532 0130 00',
        reference: 'RE 4711 Hosting',
        type: 'Debit Transfer',
      },
      { date: '2027-03-03', amount: '250.00', type: 'Credit Transfer', name: 'Holzwerk GmbH' },
      {
        date: '2027-03-04',
        amount: '-12.34',
        type: 'Presentment',
        name: 'CLOUD TOOLS INC',
        originalAmount: '13.37',
        originalCurrency: 'USD',
        rate: '1.0843270000',
      },
      { date: '2027-03-05', amount: '0.31', type: 'Reward', name: 'Cashback' },
    );
    const imported = await importFile(t, account.id, content);
    expect(imported).toMatchObject({
      rowsTotal: 4,
      rowsNew: 4,
      rowsDuplicate: 0,
      rowsInvalid: 0,
      period: { from: '2027-03-02', to: '2027-03-05' },
      inCents: 25_031,
      outCents: -10_710 - 1234,
      balanceBeforeCents: 0,
      balanceAfterCents: 25_031 - 10_710 - 1234,
      accountId: account.id,
      profile: 'n26_csv',
    });
    expect(imported.file).toMatchObject({ mime: 'text/csv', name: 'export.csv' });
    expect(imported.importedByName).toEqual(expect.any(String));

    const rows = await transactionsOf(account.id);
    const byDate = new Map(rows.map((row) => [row.bookingDate, row]));
    expect(byDate.get('2027-03-02')).toMatchObject({
      amountCents: -10_710,
      type: 'transfer',
      counterpartyName: 'Muster Hosting GmbH',
      counterpartyIban: 'DE89370400440532013000',
      reference: 'RE 4711 Hosting',
      openCents: 10_710,
      state: 'open',
      importId: imported.id,
    });
    expect(byDate.get('2027-03-04')).toMatchObject({
      type: 'card',
      original: { amountCents: 1337, currency: 'USD', exchangeRate: '1.0843270000' },
    });
    expect(byDate.get('2027-03-05')).toMatchObject({ type: 'reward', amountCents: 31 });

    // R-BANK-05: the line as delivered and the file it came from.
    const first = byDate.get('2027-03-02');
    const detail = transactionDetailSchema.parse(
      await (await t.call('GET', `/transactions/${first?.id}`, { session: owner() })).json(),
    );
    expect(detail.raw).toMatchObject({
      'Booking Date': '2027-03-02',
      'Amount (EUR)': '-107.1',
      'Partner Iban': 'DE89 3704 0044 0532 0130 00',
      'Payment Reference': 'RE 4711 Hosting',
    });
    expect(detail.import).toMatchObject({ id: imported.id, fileName: 'export.csv' });
  });

  it.each([
    ['a missing column', N26_HEADER.slice(0, 10).join(',')],
    ['an extra column', `${N26_HEADER.join(',')},Extra`],
    ['swapped columns', [N26_HEADER[1], N26_HEADER[0], ...N26_HEADER.slice(2)].join(',')],
    ['another bank', 'Datum;Name;IBAN;Betrag'],
  ])('R-BANK-01: %s → the whole file is refused and nothing is written', async (_name, header) => {
    const account = await createAccount(t);
    const before = await countRows(t, workspaceA());
    const content = `${header}\n${csvLine({ date: '2027-03-02', amount: '-1.00' })}\n`;
    const preview = await t.call('POST', '/imports/preview', {
      session: owner(),
      form: uploadForm(content, { accountId: account.id }),
    });
    expect(preview.status).toBe(422);
    const error = await errorOf(preview);
    expect(error.code).toBe('BANK_IMPORT_HEADER_MISMATCH');
    expect(error.details?.expected).toEqual([...N26_HEADER]);
    expect(error.details?.found?.join(',')).toBe(
      header.split(',').length > 1 ? header : 'Datum;Name;IBAN;Betrag',
    );

    const confirm = await t.call('POST', '/imports', {
      session: owner(),
      form: uploadForm(content, {
        accountId: account.id,
        sha256: createHash('sha256').update(content).digest('hex'),
      }),
    });
    expect(confirm.status).toBe(422);
    expect((await errorOf(confirm)).code).toBe('BANK_IMPORT_HEADER_MISMATCH');
    expect(await countRows(t, workspaceA())).toEqual(before);
  });

  it('a file that is not UTF-8, empty, or has only a header is unreadable', async () => {
    const account = await createAccount(t);
    const preview = (content: string | Uint8Array) =>
      t.call('POST', '/imports/preview', {
        session: owner(),
        form: uploadForm(content, { accountId: account.id }),
      });
    // "Muster-Büro" in Windows-1252: the ü is a single byte that is not valid UTF-8.
    const latin1 = new Uint8Array([
      ...new TextEncoder().encode(`${N26_HEADER.join(',')}\n2027-03-02,2027-03-02,Muster-B`),
      0xfc,
      ...new TextEncoder().encode('ro,,Debit Transfer,,Konto,-1.00,,,\n'),
    ]);
    for (const content of [latin1, '', `${N26_HEADER.join(',')}\n`, 'a\u0000b,c\n1,2\n']) {
      const response = await preview(content);
      expect(response.status).toBe(422);
      expect((await errorOf(response)).code).toBe('BANK_IMPORT_UNREADABLE');
    }
  });

  it('more than MAX_IMPORT_ROWS lines are refused, a file over 5 MB is 413', async () => {
    const account = await createAccount(t);
    const many = n26File(
      ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, index) => ({
        date: '2027-03-02',
        amount: '-1.00',
        reference: String(index),
      })),
    );
    const tooMany = await t.call('POST', '/imports/preview', {
      session: owner(),
      form: uploadForm(many, { accountId: account.id }),
    });
    expect(tooMany.status).toBe(422);
    expect((await errorOf(tooMany)).code).toBe('BANK_IMPORT_TOO_MANY_ROWS');

    const huge = `${N26_HEADER.join(',')}\n${'x'.repeat(MAX_IMPORT_BYTES)}\n`;
    for (const [path, fields] of [
      ['/imports/preview', { accountId: account.id }],
      ['/imports', { accountId: account.id, sha256: 'a'.repeat(64) }],
    ] as const) {
      const response = await t.call('POST', path, {
        session: owner(),
        form: uploadForm(huge, fields),
      });
      expect(response.status).toBe(413);
      expect((await errorOf(response)).code).toBe('PAYLOAD_TOO_LARGE');
    }
  });
});

describe('R-BANK-02 / R-BANK-03: no line twice', () => {
  it('the same file twice: the second import has 0 new', async () => {
    const account = await createAccount(t);
    const content = n26File(...month('2027-01', [5, 12, 19]));
    const first = await importFile(t, account.id, content);
    expect(first.rowsNew).toBe(3);
    const second = await importFile(t, account.id, content);
    expect(second).toMatchObject({
      rowsNew: 0,
      rowsDuplicate: 3,
      rowsInvalid: 0,
      inCents: 0,
      outCents: 0,
    });
    expect(second.balanceBeforeCents).toBe(second.balanceAfterCents);
    expect(await transactionsOf(account.id)).toHaveLength(3);
  });

  it('overlapping files (January–March, then February–April): every line exactly once', async () => {
    const account = await createAccount(t);
    const jan = month('2027-01', [10, 20]);
    const feb = month('2027-02', [10, 20]);
    const mar = month('2027-03', [10, 20]);
    const apr = month('2027-04', [10, 20]);
    const first = await importFile(t, account.id, n26File(...jan, ...feb, ...mar));
    expect(first.rowsNew).toBe(6);
    const second = await importFile(t, account.id, n26File(...feb, ...mar, ...apr));
    expect(second).toMatchObject({ rowsTotal: 6, rowsNew: 2, rowsDuplicate: 4 });
    const rows = await transactionsOf(account.id);
    expect(rows).toHaveLength(8);
    expect(new Set(rows.map((row) => row.reference)).size).toBe(8);
  });

  it('two identical lines in a file are two transactions; re-importing adds no third', async () => {
    const account = await createAccount(t);
    const same: LineSpec = { date: '2027-02-01', amount: '0.12', type: 'Reward', name: 'Cashback' };
    const content = n26File(same, same);
    const first = await importFile(t, account.id, content);
    expect(first.rowsNew).toBe(2);
    const again = await importFile(t, account.id, content);
    expect(again).toMatchObject({ rowsNew: 0, rowsDuplicate: 2 });
    expect(await transactionsOf(account.id)).toHaveLength(2);
  });

  it('three identical lines after an import with two: exactly one is new', async () => {
    const account = await createAccount(t);
    const same: LineSpec = { date: '2027-02-01', amount: '0.12', type: 'Reward', name: 'Cashback' };
    await importFile(t, account.id, n26File(same, same));
    const third = await importFile(t, account.id, n26File(same, same, same));
    expect(third).toMatchObject({ rowsNew: 1, rowsDuplicate: 2 });
    expect(await transactionsOf(account.id)).toHaveLength(3);
  });

  it('the same line in another account is new there', async () => {
    const one = await createAccount(t);
    const two = await createAccount(t);
    const content = n26File({ date: '2027-02-01', amount: '-9.99' });
    await importFile(t, one.id, content);
    expect((await importFile(t, two.id, content)).rowsNew).toBe(1);
  });

  it('two imports of the same file at the same time give exactly as many lines as the file has', async () => {
    const account = await createAccount(t);
    const content = n26File(...month('2027-05', [3, 4, 5, 6, 7]));
    const preview = await previewOf(t, account.id, content);
    const results = await Promise.all(
      [0, 1, 2].map(() =>
        t.call('POST', '/imports', {
          session: owner(),
          form: uploadForm(content, { accountId: account.id, sha256: preview.sha256 }),
        }),
      ),
    );
    const imports = await Promise.all(
      results.map(async (response) => {
        expect(response.status).toBe(201);
        return bankImportSchema.parse(await response.json());
      }),
    );
    expect(imports.map((i) => i.rowsNew).sort()).toEqual([0, 0, 5]);
    expect(await transactionsOf(account.id)).toHaveLength(5);
  });
});

describe('R-BANK-04: preview before writing', () => {
  it('the preview counts and writes nothing – no rows, no import, no file', async () => {
    const account = await createAccount(t);
    const first = await importFile(t, account.id, n26File(...month('2027-01', [10, 20])));
    const before = await countRows(t, workspaceA());
    const preview = await previewOf(
      t,
      account.id,
      n26File(...month('2027-01', [10, 20]), ...month('2027-02', [5]), {
        date: '2027-06-1',
        amount: '-1.00',
      }),
    );
    expect(preview).toMatchObject({
      rowsTotal: 4,
      rowsNew: 1,
      rowsDuplicate: 2,
      rowsInvalid: 1,
      period: { from: '2027-01-10', to: '2027-02-05' },
      balanceBeforeCents: -2000,
      balanceAfterCents: -3000,
      inCents: 0,
      outCents: -1000,
      backfill: null,
      importedBefore: null,
    });
    expect(preview.newRows.map((row) => row.bookingDate)).toEqual(['2027-02-05']);
    expect(await countRows(t, workspaceA())).toEqual(before);
    expect(await eventsOf(t, first.id, 'bank.imported')).toHaveLength(1);
    expect(await eventsOf(t, account.id, 'bank.imported')).toHaveLength(0);
  });

  it('shows a gap that is being filled, and that the very file was imported before', async () => {
    const account = await createAccount(t);
    const march = n26File(...month('2027-03', [10, 20]));
    const first = await importFile(t, account.id, march);
    const feb = n26File(...month('2027-02', [3, 9]), ...month('2027-03', [10, 20]));
    const preview = await previewOf(t, account.id, feb);
    expect(preview.backfill).toEqual({ count: 2, from: '2027-02-03', to: '2027-02-09' });
    expect(preview.newRows.map((row) => row.bookingDate)).toEqual(['2027-02-09', '2027-02-03']);
    const known = await previewOf(t, account.id, march);
    expect(known.importedBefore).toMatchObject({ importId: first.id });
    expect(known.rowsNew).toBe(0);
  });

  it('a file other than the previewed one is refused', async () => {
    const account = await createAccount(t);
    const previewed = n26File({ date: '2027-02-01', amount: '-5.00' });
    const swapped = n26File({ date: '2027-02-01', amount: '-5000.00' });
    const preview = await previewOf(t, account.id, previewed);
    const before = await countRows(t, workspaceA());
    const response = await t.call('POST', '/imports', {
      session: owner(),
      form: uploadForm(swapped, { accountId: account.id, sha256: preview.sha256 }),
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_IMPORT_FILE_CHANGED');
    expect(await countRows(t, workspaceA())).toEqual(before);
  });

  it('a file and the sha256 are both needed', async () => {
    const account = await createAccount(t);
    const content = n26File({ date: '2027-02-01', amount: '-5.00' });
    const variants: Record<string, string>[] = [
      { accountId: account.id },
      { accountId: account.id, sha256: 'nope' },
    ];
    for (const fields of variants) {
      const response = await t.call('POST', '/imports', {
        session: owner(),
        form: uploadForm(content, fields),
      });
      expect(response.status).toBe(400);
    }
    const noFile = new FormData();
    noFile.append('accountId', account.id);
    expect(
      (await t.call('POST', '/imports/preview', { session: owner(), form: noFile })).status,
    ).toBe(400);
  });
});

describe('unreadable lines', () => {
  it('are counted, named and skipped; a corrected re-export brings in exactly them', async () => {
    const account = await createAccount(t);
    const good = month('2027-01', [5, 6]);
    const broken = [
      csvLine({ date: '2027-01-07', amount: '-14;85', reference: 'kaputt eins' }),
      csvLine({ date: '2027-06-1', amount: '-3.00', reference: 'kaputt zwei' }),
      '2027-01-09,2027-01-09,Zu wenige Spalten,,Debit Transfer',
    ];
    const first = await importFile(t, account.id, n26File(...good, ...broken));
    expect(first).toMatchObject({ rowsTotal: 5, rowsNew: 2, rowsInvalid: 3 });

    const preview = await previewOf(t, account.id, n26File(...good, ...broken));
    expect(
      preview.invalidRows.map(({ line, problem, value }) => ({ line, problem, value })),
    ).toEqual([
      { line: 4, problem: 'amount_invalid', value: '-14;85' },
      { line: 5, problem: 'booking_date_invalid', value: '2027-06-1' },
      { line: 6, problem: 'column_count', value: '5' },
    ]);
    expect(preview.invalidRows.map((row) => row.raw)).toEqual([
      csvLine({ date: '2027-01-07', amount: '-14;85', reference: 'kaputt eins' }),
      csvLine({ date: '2027-06-1', amount: '-3.00', reference: 'kaputt zwei' }),
      '2027-01-09,2027-01-09,Zu wenige Spalten,,Debit Transfer',
    ]);

    const fixed = n26File(
      ...good,
      { date: '2027-01-07', amount: '-14.85', reference: 'kaputt eins' },
      { date: '2027-06-01', amount: '-3.00', reference: 'kaputt zwei' },
    );
    const second = await importFile(t, account.id, fixed);
    expect(second).toMatchObject({ rowsNew: 2, rowsDuplicate: 2, rowsInvalid: 0 });
    expect(await transactionsOf(account.id)).toHaveLength(4);
  });

  it('a zero amount and an unreadable foreign currency are named', async () => {
    const account = await createAccount(t);
    const preview = await previewOf(
      t,
      account.id,
      n26File(
        { date: '2027-01-05', amount: '0.00' },
        { date: '2027-01-06', amount: '-1.00', originalAmount: 'x', originalCurrency: 'USD' },
      ),
    );
    expect(preview.invalidRows.map((row) => row.problem)).toEqual([
      'amount_zero',
      'original_amount_invalid',
    ]);
  });
});

describe('text from the file is data', () => {
  const nasty = ['=HYPERLINK("http://billjack.example","x")', '+49 170 1234567', '@SUM(1)', '-2+3'];

  it('formula characters stay text in preview, list, detail and raw line', async () => {
    const account = await createAccount(t);
    const lines = nasty.map((text, index): LineSpec => ({
      date: `2027-04-0${String(index + 1)}`,
      amount: '-1.00',
      name: text,
      reference: text,
    }));
    const content = n26File(...lines);
    const preview = await previewOf(t, account.id, content);
    expect(preview.newRows.map((row) => row.counterpartyName).sort()).toEqual([...nasty].sort());
    expect(preview.newRows.map((row) => row.reference).sort()).toEqual([...nasty].sort());

    await importFile(t, account.id, content);
    const rows = await transactionsOf(account.id);
    expect(rows.map((row) => row.counterpartyName).sort()).toEqual([...nasty].sort());
    const detail = transactionDetailSchema.parse(
      await (await t.call('GET', `/transactions/${rows[0]?.id}`, { session: owner() })).json(),
    );
    expect(nasty).toContain(detail.raw?.['Partner Name']);
    // The search finds them as text, too.
    const found = await t.call(
      'GET',
      `/transactions?accountId=${account.id}&q=${encodeURIComponent('@sum(1)')}`,
      {
        session: owner(),
      },
    );
    expect(transactionListResponseSchema.parse(await found.json()).items).toHaveLength(1);
  });

  it('markup inside a cell is text: the file is imported and the cell is stored as written', async () => {
    const account = await createAccount(t);
    const name = '<script>alert(1)</script>';
    const reference = '<html><body onload="x()">Rechnung 12</body></html>';
    const content = n26File({ date: '2027-04-01', amount: '-1.00', name, reference });
    const imported = await importFile(t, account.id, content);
    expect(imported.rowsNew).toBe(1);
    const [row] = await transactionsOf(account.id);
    expect(row?.counterpartyName).toBe(name);
    expect(row?.reference).toBe(reference);
  });

  it('a document that only calls itself CSV is refused the same way by preview and confirmation', async () => {
    const account = await createAccount(t);
    const content = '<html><body><script>alert(1)</script>;a;b\n1;2;3\n</body></html>';
    const preview = await t.call('POST', '/imports/preview', {
      session: owner(),
      form: uploadForm(content, { accountId: account.id }),
    });
    expect(preview.status).toBe(415);
    expect((await errorOf(preview)).code).toBe('UNSUPPORTED_FILE_TYPE');
    const confirm = await t.call('POST', '/imports', {
      session: owner(),
      form: uploadForm(content, {
        accountId: account.id,
        sha256: createHash('sha256').update(content).digest('hex'),
      }),
    });
    expect(confirm.status).toBe(415);
    expect((await errorOf(confirm)).code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(await transactionsOf(account.id)).toHaveLength(0);
  });

  it('no log, event or audit entry carries IBANs, references or lines', async () => {
    const account = await createAccount(t);
    const imported = await importFile(
      t,
      account.id,
      n26File({
        date: '2027-04-01',
        amount: '-1.00',
        iban: 'DE44 9901 2345 3000 0000 05',
        reference: 'GEHEIMER-VERWENDUNGSZWECK-4711',
        name: 'Geheimnis Händler',
      }),
    );
    const events = await eventsOf(t, imported.id);
    const audit = await auditOf(t, 'bank_import', imported.id);
    const logged = t.bed.logLines.join('\n');
    for (const text of [JSON.stringify([events, audit]), logged]) {
      expect(text).not.toContain('GEHEIMER-VERWENDUNGSZWECK');
      expect(text).not.toContain('Geheimnis Händler');
      expect(text).not.toContain('DE44990123453000000005');
      expect(text).not.toContain('DE44 9901');
    }
    expect(events.map((e) => e.type)).toEqual(['bank.imported']);
    expect(events[0]?.payload).toEqual({
      importId: imported.id,
      accountId: account.id,
      rowsNew: 1,
      rowsDuplicate: 0,
      rowsInvalid: 0,
      from: '2027-04-01',
      to: '2027-04-01',
      // Added with the CAMT import, optional in the event schema.
      profile: 'n26_csv',
    });
    expect(audit.map((entry) => entry.action)).toEqual(['bank.imported']);
  }, 30_000);
});

describe('R-BANK-05: stored lines and files stay as they are', () => {
  it('the database refuses to change or delete an imported line, an import, its file', async () => {
    const account = await createAccount(t);
    const imported = await importFile(
      t,
      account.id,
      n26File({ date: '2027-04-01', amount: '-8.00' }),
    );
    const [row] = await transactionsOf(account.id);
    const refused = async (statement: ReturnType<typeof sql>) => {
      try {
        await t.bed.inWorkspace(workspaceA(), (ctx) => ctx.db.execute(statement));
      } catch (error) {
        return sqlStateOf(error);
      }
      return 'no error';
    };
    expect(
      await refused(sql`update transactions set amount_cents = -1 where id = ${row?.id}`),
    ).toBe('BJ001');
    expect(
      await refused(sql`update transactions set raw = '{}'::jsonb where id = ${row?.id}`),
    ).toBe('BJ001');
    expect(await refused(sql`delete from transactions where id = ${row?.id}`)).toMatch(
      /BJ001|42501/,
    );
    expect(
      await refused(sql`update bank_imports set rows_new = 99 where id = ${imported.id}`),
    ).toMatch(/BJ001|42501/);
    expect((await transactionsOf(account.id))[0]?.amountCents).toBe(-800);
  });

  it('the original file can be downloaded, byte for byte, as an attachment', async () => {
    const account = await createAccount(t);
    const content = n26File({ date: '2027-04-01', amount: '-8.00', reference: 'Prüfsumme äöü' });
    const imported = await importFile(t, account.id, content);
    const response = await t.call('GET', `/imports/${imported.id}/file`, { session: owner() });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/csv');
    expect(response.headers.get('Content-Disposition')).toMatch(/^attachment/);
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(new TextDecoder().decode(bytes)).toBe(content);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(imported.file.sha256);
  });

  it('a stored import keeps its retention date: 31 December of the import year + 8', async () => {
    const account = await createAccount(t);
    await importFile(t, account.id, n26File({ date: '2027-04-01', amount: '-8.00' }));
    const [row] = await t.bed
      .inWorkspace(workspaceA(), (ctx) =>
        ctx.db.execute(
          sql`select retain_until::text as until, retention_class from bank_imports limit 1`,
        ),
      )
      .then((result) => result.rows);
    expect(row).toEqual({ until: '2035-12-31', retention_class: 'bank_statement' });
  });
});

describe('history', () => {
  it('lists imports newest first with a cursor, filtered by account', async () => {
    const account = await createAccount(t);
    const ids: string[] = [];
    for (const day of [1, 2, 3]) {
      ids.push((await importFile(t, account.id, n26File(...month('2027-06', [day])))).id);
    }
    const page1 = bankImportListResponseSchema.parse(
      await (
        await t.call('GET', `/imports?accountId=${account.id}&limit=2`, { session: owner() })
      ).json(),
    );
    expect(page1.items.map((i) => i.id)).toEqual([ids[2], ids[1]]);
    expect(page1.nextCursor).toEqual(expect.any(String));
    const page2 = bankImportListResponseSchema.parse(
      await (
        await t.call('GET', `/imports?accountId=${account.id}&limit=2&cursor=${page1.nextCursor}`, {
          session: owner(),
        })
      ).json(),
    );
    expect(page2.items.map((i) => i.id)).toEqual([ids[0]]);
    expect(page2.nextCursor).toBeUndefined();
    const bad = await t.call('GET', '/imports?cursor=zzz', { session: owner() });
    expect(bad.status).toBe(400);
    const detail = await t.call('GET', `/imports/${ids[0]}`, { session: owner() });
    expect(bankImportSchema.parse(await detail.json()).id).toBe(ids[0]);
  });

  it('the account shows the time of its last import', async () => {
    const account = await createAccount(t);
    const imported = await importFile(
      t,
      account.id,
      n26File({ date: '2027-04-01', amount: '-8.00' }),
    );
    const shown = paymentAccountSchema.parse(
      await (await t.call('GET', `/accounts/${account.id}`, { session: owner() })).json(),
    );
    expect(shown.lastImportAt).toBe(imported.importedAt);
  });
});

describe('access and isolation', () => {
  it('without a session 401; read-only 403 for writing, 200 for reading', async () => {
    const account = await createAccount(t);
    const imported = await importFile(
      t,
      account.id,
      n26File({ date: '2027-04-01', amount: '-8.00' }),
    );
    const form = () =>
      uploadForm(n26File({ date: '2027-04-01', amount: '-8.00' }), {
        accountId: account.id,
        sha256: 'a'.repeat(64),
      });
    expect((await t.call('POST', '/imports/preview', { form: form() })).status).toBe(401);
    expect((await t.call('POST', '/imports', { form: form() })).status).toBe(401);
    for (const path of ['/imports', `/imports/${imported.id}`, `/imports/${imported.id}/file`]) {
      expect((await t.call('GET', path)).status).toBe(401);
      expect((await t.call('GET', path, { session: t.sessions.readonly })).status).toBe(200);
    }
    expect(
      (await t.call('POST', '/imports/preview', { session: t.sessions.readonly, form: form() }))
        .status,
    ).toBe(403);
    expect(
      (await t.call('POST', '/imports', { session: t.sessions.readonly, form: form() })).status,
    ).toBe(403);
  });

  it('account and import of another workspace are 404', async () => {
    const mine = await createAccount(t);
    const mineImport = await importFile(
      t,
      mine.id,
      n26File({ date: '2027-04-01', amount: '-8.00' }),
    );
    const foreign = await createAccount(t, {}, t.sessions.ownerB);
    const content = n26File({ date: '2027-04-01', amount: '-8.00' });
    const asB = t.sessions.ownerB;
    expect(
      (
        await t.call('POST', '/imports/preview', {
          session: owner(),
          form: uploadForm(content, { accountId: foreign.id }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await t.call('POST', '/imports', {
          session: owner(),
          form: uploadForm(content, { accountId: foreign.id, sha256: 'a'.repeat(64) }),
        })
      ).status,
    ).toBe(404);
    for (const path of [`/imports/${mineImport.id}`, `/imports/${mineImport.id}/file`]) {
      expect((await t.call('GET', path, { session: asB })).status).toBe(404);
    }
    expect((await t.call('GET', `/imports?accountId=${mine.id}`, { session: asB })).status).toBe(
      404,
    );
    expect(
      (await t.call('GET', `/transactions?accountId=${mine.id}`, { session: asB })).status,
    ).toBe(404);
  });

  it('only bank accounts with a profile that are not archived take a file', async () => {
    const content = n26File({ date: '2027-04-01', amount: '-8.00' });
    const accounts = paymentAccountListResponseSchema.parse(
      await (await t.call('GET', '/accounts', { session: owner() })).json(),
    ).accounts;
    const cash = accounts.find((a) => a.systemKey === 'cash');
    const refused = await t.call('POST', '/imports/preview', {
      session: owner(),
      form: uploadForm(content, { accountId: cash?.id ?? '' }),
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('BANK_ACCOUNT_NOT_IMPORTABLE');

    const archived = await createAccount(t);
    await t.call('POST', `/accounts/${archived.id}/archive`, { session: owner() });
    const gone = await t.call('POST', '/imports/preview', {
      session: owner(),
      form: uploadForm(content, { accountId: archived.id }),
    });
    expect(gone.status).toBe(409);
    expect((await errorOf(gone)).code).toBe('BANK_ACCOUNT_ARCHIVED');
  });
});
