// CSV of any bank with a column mapping against a real PostgreSQL: mapping →
// preview → confirmation → lines, the same file twice gives nothing new (R-BANK-02/03), a changed
// header refuses the whole file (R-BANK-01), a new mapping is a new row and the old one stays, a
// change of format or mapping holds back what may be there already. All files are invented.
import {
  bankImportMappingResponseSchema,
  bankImportMappingSchema,
  bankImportSchema,
  importFormatMismatchErrorDetailsSchema,
  importPreviewResponseSchema,
  importRowUnreadableErrorDetailsSchema,
  transactionDetailSchema,
  transactionListResponseSchema,
  type BankCsvMapping,
  type BankImport,
  type BankImportMapping,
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
  camtFile,
  countRows,
  createAccount,
  eventsOf,
  importFile,
  n26File,
  sqlStateOf,
  startBankBed,
  uploadForm,
  type BankBed,
} from './testing.ts';

let t: BankBed;
const owner = () => t.sessions.owner;
// Invented, check-digit-valid, bank code 99012345 does not exist.
const PARTNER_IBAN = 'DE26990123454000000004';

beforeAll(async () => {
  t = await startBankBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

// ── invented files ──────────────────────────────────────────────────────────────────────────

const HEADER = '"Buchungstag";"Valuta";"Empfänger";"IBAN";"Verwendungszweck";"Währung";"Betrag"';
const PREAMBLE = ['"Umsatzanzeige";"Nordlicht Webstudio"', '"Zeitraum:";"März 2027"', ''];

interface Row {
  date: string;
  amount: string;
  name?: string;
  reference?: string;
  currency?: string;
  iban?: string;
}

const row = (spec: Row): string =>
  [
    spec.date,
    spec.date,
    spec.name ?? 'Bäckerei Sonnenkorn',
    spec.iban ?? PARTNER_IBAN,
    spec.reference ?? `Posten ${spec.date}`,
    spec.currency ?? 'EUR',
    spec.amount,
  ]
    .map((cell) => `"${cell.replaceAll('"', '""')}"`)
    .join(';');

/** A Windows-1252 file with three preamble lines, the header in line 4 and one footer line. */
function bankFile(rows: readonly Row[], header = HEADER): Uint8Array {
  const text = [...PREAMBLE, header, ...rows.map(row), '"Kontostand";"1.000,00"', ''].join('\r\n');
  // Every character used here is in Latin-1, where Windows-1252 has the same bytes.
  return new Uint8Array(Buffer.from(text, 'latin1'));
}

const MAPPING: BankCsvMapping = {
  version: 1,
  file: { delimiter: ';', encoding: 'windows-1252', headerRow: 4, footerRows: 1 },
  dateFormat: 'DD.MM.YY',
  decimalSeparator: ',',
  columns: {
    bookingDate: 0,
    valueDate: 1,
    counterpartyName: 2,
    counterpartyIban: 3,
    reference: [4],
    currency: 5,
  },
  amount: { kind: 'signed', column: 6 },
};

const MARCH = [
  { date: '03.03.27', amount: '1.234,50', reference: 'RE-2044; Wartung' },
  { date: '05.03.27', amount: '-89,90', name: 'Müller & Söhne', reference: 'Flyer "Frühjahr"' },
  { date: '05.03.27', amount: '-89,90', name: 'Müller & Söhne', reference: 'Flyer "Frühjahr"' },
];

// ── calls ───────────────────────────────────────────────────────────────────────────────────

const customAccount = (overrides: { name?: string } = {}): Promise<PaymentAccount> =>
  createAccount(t, { importProfile: 'custom_csv', ...overrides });

const saveMapping = (
  accountId: string,
  content: Uint8Array | string,
  mapping: unknown = MAPPING,
  session: string | null = owner(),
) =>
  t.call('POST', `/accounts/${accountId}/import-mapping`, {
    session,
    form: uploadForm(content, {
      mapping: typeof mapping === 'string' ? mapping : JSON.stringify(mapping),
    }),
  });

async function savedMapping(
  accountId: string,
  content: Uint8Array,
  mapping: BankCsvMapping = MAPPING,
): Promise<BankImportMapping> {
  const response = await saveMapping(accountId, content, mapping);
  expect(response.status).toBe(201);
  return bankImportMappingSchema.parse(await response.json());
}

const preview = (accountId: string, content: Uint8Array, session = owner()) =>
  t.call('POST', '/imports/preview', { session, form: uploadForm(content, { accountId }) });

async function previewOk(accountId: string, content: Uint8Array): Promise<ImportPreview> {
  const response = await preview(accountId, content);
  expect(response.status).toBe(200);
  return importPreviewResponseSchema.parse(await response.json());
}

const confirm = (accountId: string, content: Uint8Array, sha256: string, include?: string) =>
  t.call('POST', '/imports', {
    session: owner(),
    form: uploadForm(content, {
      accountId,
      sha256,
      ...(include === undefined ? {} : { include }),
    }),
  });

async function importCsv(accountId: string, content: Uint8Array): Promise<BankImport> {
  const shown = await previewOk(accountId, content);
  const response = await confirm(accountId, content, shown.sha256);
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

const errorSchema = z.object({
  error: z.object({ code: z.string(), details: z.unknown().optional() }),
});
async function errorOf(response: Response) {
  return errorSchema.parse(await response.json()).error;
}

const mappingRows = (accountId: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db
      .select()
      .from(schema.bankImportMappings)
      .where(eq(schema.bankImportMappings.accountId, accountId)),
  );

const importRows = (accountId: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db.select().from(schema.bankImports).where(eq(schema.bankImports.accountId, accountId)),
  );

// ── tests ───────────────────────────────────────────────────────────────────────────────────

describe('a first mapping, then the usual import', () => {
  it('without a mapping nothing is imported; the mapping is read back as stored', async () => {
    const account = await customAccount({ name: 'Eigenes CSV 1' });
    const none = await t.call('GET', `/accounts/${account.id}/import-mapping`, {
      session: owner(),
    });
    expect(bankImportMappingResponseSchema.parse(await none.json())).toEqual({ mapping: null });
    const refused = await preview(account.id, bankFile(MARCH));
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('BANK_IMPORT_MAPPING_MISSING');

    const saved = await savedMapping(account.id, bankFile(MARCH));
    expect(saved).toMatchObject({
      accountId: account.id,
      mapping: MAPPING,
      header: [
        'Buchungstag',
        'Valuta',
        'Empfänger',
        'IBAN',
        'Verwendungszweck',
        'Währung',
        'Betrag',
      ],
    });
    expect(saved.createdByName).not.toBeNull();
    const read = await t.call('GET', `/accounts/${account.id}/import-mapping`, {
      session: t.sessions.readonly,
    });
    expect(bankImportMappingResponseSchema.parse(await read.json())).toEqual({ mapping: saved });

    const events = await eventsOf(t, account.id, 'bank.import_mapping_created');
    expect(events.map((event) => event.payload)).toEqual([
      { accountId: account.id, mappingId: saved.id },
    ]);
    const audit = await auditOf(t, 'payment_account', account.id);
    expect(audit.map((entry) => entry.summary)).toContain(
      'Spaltenzuordnung für „Eigenes CSV 1“ festgelegt',
    );
  });

  it('R-BANK-01, R-GELD-01: first mapping → import → the same file again has 0 new', async () => {
    const account = await customAccount();
    const mapping = await savedMapping(account.id, bankFile(MARCH));
    const shown = await previewOk(account.id, bankFile(MARCH));
    expect(shown).toMatchObject({
      profile: 'custom_csv',
      rowsTotal: 3,
      rowsNew: 3,
      rowsDuplicate: 0,
      rowsInvalid: 0,
      period: { from: '2027-03-03', to: '2027-03-05' },
      inCents: 123_450,
      outCents: -17_980,
      statement: null,
      possiblyExisting: null,
    });
    // Line numbers are those of the file: the header is line 4.
    expect(shown.newRows.map((item) => item.line).sort()).toEqual([5, 6, 7]);

    const imported = await importCsv(account.id, bankFile(MARCH));
    expect(imported).toMatchObject({ profile: 'custom_csv', rowsNew: 3, rowsDuplicate: 0 });
    const [stored] = await importRows(account.id);
    expect(stored?.mappingId).toBe(mapping.id);

    const lines = await transactionsOf(account.id);
    expect(lines.map((line) => [line.bookingDate, line.amountCents])).toEqual([
      ['2027-03-03', 123_450],
      ['2027-03-05', -8990],
      ['2027-03-05', -8990],
    ]);
    expect(lines[1]).toMatchObject({
      counterpartyName: 'Müller & Söhne',
      counterpartyIban: PARTNER_IBAN,
      reference: 'Flyer "Frühjahr"',
      type: 'other',
      valueDate: '2027-03-05',
      original: null,
    });
    const detail = await t.call('GET', `/transactions/${lines[0]?.id ?? ''}`, { session: owner() });
    expect(transactionDetailSchema.parse(await detail.json()).raw).toMatchObject({
      Buchungstag: '03.03.27',
      Betrag: '1.234,50',
    });

    // R-BANK-03: the same file again.
    const again = await importCsv(account.id, bankFile(MARCH));
    expect(again).toMatchObject({ rowsNew: 0, rowsDuplicate: 3 });
    // An overlapping file: only its new line.
    const overlap = await importCsv(
      account.id,
      bankFile([...MARCH.slice(1), { date: '20.03.27', amount: '-4,00' }]),
    );
    expect(overlap).toMatchObject({ rowsNew: 1, rowsDuplicate: 2 });
    expect(await transactionsOf(account.id)).toHaveLength(4);
  }, 30_000);

  it('a line with 0 is shown as unreadable, the rest imports', async () => {
    const account = await customAccount();
    await savedMapping(account.id, bankFile(MARCH));
    const shown = await previewOk(
      account.id,
      bankFile([...MARCH, { date: '06.03.27', amount: '0,00' }]),
    );
    expect(shown).toMatchObject({ rowsTotal: 4, rowsNew: 3, rowsInvalid: 1 });
    expect(shown.invalidRows).toHaveLength(1);
    expect(shown.invalidRows[0]).toMatchObject({ line: 8, problem: 'amount_zero', value: '0,00' });
    expect(shown.invalidRows[0]?.raw).toContain('06.03.27');
  });

  it('two confirmations of the same file at the same time store its lines once', async () => {
    const account = await customAccount();
    await savedMapping(account.id, bankFile(MARCH));
    const shown = await previewOk(account.id, bankFile(MARCH));
    const results = await Promise.all([
      confirm(account.id, bankFile(MARCH), shown.sha256),
      confirm(account.id, bankFile(MARCH), shown.sha256),
    ]);
    expect(results.map((response) => response.status)).toEqual([201, 201]);
    expect(await transactionsOf(account.id)).toHaveLength(3);
  }, 30_000);
});

describe('R-BANK-01: the whole file is refused – and nothing is written', () => {
  it('a header that does not match the stored mapping', async () => {
    const account = await customAccount();
    await savedMapping(account.id, bankFile(MARCH));
    const before = await countRows(t, t.bed.workspaces.a);
    const renamed = HEADER.replace('"Betrag"', '"Umsatz"');
    const response = await preview(account.id, bankFile(MARCH, renamed));
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('BANK_IMPORT_HEADER_MISMATCH');
    expect(error.details).toEqual({
      expected: [
        'Buchungstag',
        'Valuta',
        'Empfänger',
        'IBAN',
        'Verwendungszweck',
        'Währung',
        'Betrag',
      ],
      found: [
        'Buchungstag',
        'Valuta',
        'Empfänger',
        'IBAN',
        'Verwendungszweck',
        'Währung',
        'Umsatz',
      ],
    });
    // Case and surrounding spaces do not count; the order does.
    const relaxed = HEADER.toUpperCase().replace('"BETRAG"', '" Betrag "');
    expect((await preview(account.id, bankFile(MARCH, relaxed))).status).toBe(200);
    const reordered =
      '"Valuta";"Buchungstag";"Empfänger";"IBAN";"Verwendungszweck";"Währung";"Betrag"';
    expect((await preview(account.id, bankFile(MARCH, reordered))).status).toBe(422);
    expect(await countRows(t, t.bed.workspaces.a)).toEqual(before);
  });

  it('a line that cannot be read: line and column, never the cell; on saving and on import', async () => {
    const account = await customAccount();
    const broken = bankFile([...MARCH, { date: '31.02.27', amount: '-1,00' }]);
    const refused = await saveMapping(account.id, broken);
    expect(refused.status).toBe(422);
    const error = await errorOf(refused);
    expect(error.code).toBe('BANK_IMPORT_ROW_UNREADABLE');
    expect(importRowUnreadableErrorDetailsSchema.parse(error.details)).toEqual({
      line: 8,
      column: 1,
      columnName: 'Buchungstag',
      problem: 'booking_date_invalid',
    });
    expect(await mappingRows(account.id)).toEqual([]);

    await savedMapping(account.id, bankFile(MARCH));
    const before = await countRows(t, t.bed.workspaces.a);
    const amount = await preview(
      account.id,
      bankFile([...MARCH, { date: '08.03.27', amount: '12,345' }]),
    );
    expect(amount.status).toBe(422);
    expect((await errorOf(amount)).details).toEqual({
      line: 8,
      column: 7,
      columnName: 'Betrag',
      problem: 'amount_invalid',
    });
    const currency = await preview(
      account.id,
      bankFile([...MARCH, { date: '08.03.27', amount: '-12,00', currency: 'USD' }]),
    );
    expect(currency.status).toBe(422);
    expect((await errorOf(currency)).details).toMatchObject({
      line: 8,
      columnName: 'Währung',
      problem: 'currency_invalid',
    });
    expect(await countRows(t, t.bed.workspaces.a)).toEqual(before);
    expect(t.bed.logLines.join('\n')).not.toContain('12,345');
  });

  it('a camt.053 statement on a CSV account names both formats; a ZIP is named too', async () => {
    const account = await customAccount();
    await savedMapping(account.id, bankFile(MARCH));
    const response = await preview(account.id, new TextEncoder().encode(camtFile({ entries: [] })));
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('BANK_IMPORT_FORMAT_MISMATCH');
    expect(importFormatMismatchErrorDetailsSchema.parse(error.details)).toEqual({
      expected: 'custom_csv',
      found: 'camt053',
    });
    const zip = await preview(account.id, new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]));
    expect((await errorOf(zip)).code).toBe('BANK_IMPORT_ARCHIVE');
  });
});

describe('saving a mapping', () => {
  it('a new mapping is a new row; the old one stays unchanged and cannot be changed', async () => {
    const account = await customAccount();
    const first = await savedMapping(account.id, bankFile(MARCH));
    const second = await savedMapping(account.id, bankFile(MARCH), {
      ...MAPPING,
      columns: { ...MAPPING.columns, reference: [] },
    });
    expect(second.id).not.toBe(first.id);
    const rows = await mappingRows(account.id);
    expect(rows).toHaveLength(2);
    expect(rows.find((item) => item.id === first.id)?.mapping).toEqual(MAPPING);
    const current = await t.call('GET', `/accounts/${account.id}/import-mapping`, {
      session: owner(),
    });
    expect(bankImportMappingResponseSchema.parse(await current.json()).mapping?.id).toBe(second.id);

    const update = await t.bed
      .inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db
          .update(schema.bankImportMappings)
          .set({ headerSignature: 'b'.repeat(64) })
          .where(eq(schema.bankImportMappings.id, first.id)),
      )
      .catch((error: unknown) => error);
    // The app role has no UPDATE on the table; the trigger stands behind it (schema test).
    expect(sqlStateOf(update)).toBe('42501');
    const remove = await t.bed
      .inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db.delete(schema.bankImportMappings).where(eq(schema.bankImportMappings.id, first.id)),
      )
      .catch((error: unknown) => error);
    expect(sqlStateOf(remove)).toBe('42501');
  });

  it('validation: no JSON, a strange key, a column the file does not have', async () => {
    const account = await customAccount();
    const content = bankFile(MARCH);
    for (const mapping of [
      '{not json',
      { ...MAPPING, extra: 1 },
      { ...MAPPING, amount: { kind: 'signed', column: 0 } },
    ]) {
      const response = await saveMapping(account.id, content, mapping);
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
    const outside = await saveMapping(account.id, content, {
      ...MAPPING,
      amount: { kind: 'signed', column: 9 },
    });
    expect(outside.status).toBe(400);
    expect((await errorOf(outside)).details).toEqual({
      issues: [{ path: 'mapping.amount.column', message: 'The file has no such column' }],
    });
    const noHeader = await saveMapping(account.id, content, {
      ...MAPPING,
      file: { ...MAPPING.file, headerRow: 40 },
    });
    expect(noHeader.status).toBe(422);
    expect((await errorOf(noHeader)).code).toBe('BANK_IMPORT_UNREADABLE');
    const utf8 = await saveMapping(account.id, content, {
      ...MAPPING,
      file: { ...MAPPING.file, encoding: 'utf-8' },
    });
    expect(utf8.status).toBe(422);
    expect((await errorOf(utf8)).code).toBe('BANK_IMPORT_UNREADABLE');
    expect(await mappingRows(account.id)).toEqual([]);
  });

  it('only an account with the format "CSV (eigene Zuordnung)" takes one; not an archived one', async () => {
    const n26 = await createAccount(t);
    const response = await saveMapping(n26.id, bankFile(MARCH));
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('BANK_ACCOUNT_NOT_IMPORTABLE');

    const account = await customAccount();
    const archived = await t.call('POST', `/accounts/${account.id}/archive`, { session: owner() });
    expect(archived.status).toBe(200);
    const late = await saveMapping(account.id, bankFile(MARCH));
    expect(late.status).toBe(409);
    expect((await errorOf(late)).code).toBe('BANK_ACCOUNT_ARCHIVED');
  });
});

describe('changing format or mapping with an overlap', () => {
  it('N26-CSV → custom CSV: lines up to the last N26 day are held back unless chosen', async () => {
    const account = await createAccount(t, { importProfile: 'n26_csv' });
    await importFile(
      t,
      account.id,
      n26File(
        { date: '2027-03-03', amount: '1234.50', reference: 'RE-2044; Wartung' },
        { date: '2027-03-05', amount: '-89.90' },
      ),
    );
    const changed = await t.call('PATCH', `/accounts/${account.id}`, {
      session: owner(),
      body: { importProfile: 'custom_csv' },
    });
    expect(changed.status).toBe(200);
    await savedMapping(account.id, bankFile(MARCH));
    const content = bankFile([...MARCH, { date: '12.03.27', amount: '-30,00' }]);
    const shown = await previewOk(account.id, content);
    expect(shown).toMatchObject({
      rowsNew: 1,
      rowsDuplicate: 3,
      possiblyExisting: { count: 3, through: '2027-03-05' },
    });
    // The second line of March 5 really is new: the user picks it.
    const response = await confirm(account.id, content, shown.sha256, '7');
    expect(response.status).toBe(201);
    expect(bankImportSchema.parse(await response.json())).toMatchObject({ rowsNew: 2 });
    expect(await transactionsOf(account.id)).toHaveLength(4);
  }, 30_000);

  it('a changed mapping holds back lines up to the last day read with the old one', async () => {
    const account = await customAccount();
    await savedMapping(account.id, bankFile(MARCH));
    await importCsv(account.id, bankFile(MARCH));
    // Without the reference the same lines get other fingerprints.
    await savedMapping(account.id, bankFile(MARCH), {
      ...MAPPING,
      columns: { ...MAPPING.columns, reference: [] },
    });
    const content = bankFile([...MARCH, { date: '12.03.27', amount: '-30,00' }]);
    const shown = await previewOk(account.id, content);
    expect(shown).toMatchObject({
      rowsNew: 1,
      possiblyExisting: { count: 3, through: '2027-03-05' },
    });
    const response = await confirm(account.id, content, shown.sha256);
    expect(response.status).toBe(201);
    expect(await transactionsOf(account.id)).toHaveLength(4);
    // The next import with the new mapping knows its own lines.
    const again = await previewOk(account.id, content);
    expect(again).toMatchObject({ rowsNew: 0, possiblyExisting: { count: 3 } });
  }, 30_000);
});

describe('text from the file is data', () => {
  it('no log, event or audit entry carries IBANs, names, references or header cells', async () => {
    const account = await customAccount();
    const header = HEADER.replace('"Empfänger"', '"GEHEIME-SPALTE"');
    const content = bankFile(
      [
        {
          date: '01.03.27',
          amount: '1,00',
          name: 'Geheimnis <Händler>',
          reference: '=HYPERLINK("x")',
        },
      ],
      header,
    );
    await savedMapping(account.id, content);
    const imported = await importCsv(account.id, content);
    expect((await transactionsOf(account.id))[0]).toMatchObject({
      counterpartyName: 'Geheimnis <Händler>',
      reference: '=HYPERLINK("x")',
    });
    const events = [...(await eventsOf(t, imported.id)), ...(await eventsOf(t, account.id))];
    const audit = [
      ...(await auditOf(t, 'bank_import', imported.id)),
      ...(await auditOf(t, 'payment_account', account.id)),
    ];
    for (const text of [JSON.stringify([events, audit]), t.bed.logLines.join('\n')]) {
      expect(text).not.toContain('Geheimnis');
      expect(text).not.toContain('HYPERLINK');
      expect(text).not.toContain('GEHEIME-SPALTE');
      expect(text).not.toContain(PARTNER_IBAN);
    }
    expect(events.find((event) => event.type === 'bank.imported')?.payload).toMatchObject({
      profile: 'custom_csv',
      rowsNew: 1,
    });
  });
});

describe('access and isolation', () => {
  it('reading the mapping: 401 without a session, 404 for another workspace', async () => {
    const account = await customAccount();
    const path = `/accounts/${account.id}/import-mapping`;
    expect((await t.call('GET', path)).status).toBe(401);
    expect((await t.call('GET', path, { session: t.sessions.ownerB })).status).toBe(404);
  });

  it('saving the mapping: 401, read-only 403, another workspace 404; a member may', async () => {
    const account = await customAccount();
    const content = bankFile(MARCH);
    expect((await saveMapping(account.id, content, MAPPING, null)).status).toBe(401);
    expect((await saveMapping(account.id, content, MAPPING, t.sessions.readonly)).status).toBe(403);
    expect((await saveMapping(account.id, content, MAPPING, t.sessions.ownerB)).status).toBe(404);
    expect(await mappingRows(account.id)).toEqual([]);
    expect((await saveMapping(account.id, content, MAPPING, t.sessions.member)).status).toBe(201);
  });

  it('importing: 401, read-only 403, another workspace 404', async () => {
    const account = await customAccount();
    await savedMapping(account.id, bankFile(MARCH));
    const content = bankFile(MARCH);
    expect(
      (
        await t.call('POST', '/imports/preview', {
          form: uploadForm(content, { accountId: account.id }),
        })
      ).status,
    ).toBe(401);
    expect((await preview(account.id, content, t.sessions.readonly)).status).toBe(403);
    expect((await preview(account.id, content, t.sessions.ownerB)).status).toBe(404);
  });
});
