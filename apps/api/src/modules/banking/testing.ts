// Test harness of the banking module: the kernel's testbed (real PostgreSQL) with this module
// mounted, builders for invented bank files and a few helpers. Used by `*.integration.test.ts`
// only. All names, IBANs and references in here are invented.
import {
  bankImportSchema,
  importPreviewResponseSchema,
  paymentAccountSchema,
  type BankImport,
  type CreatePaymentAccountRequest,
  type ImportPreview,
  type PaymentAccount,
} from '@billjack/contracts';
import { N26_HEADER } from '@billjack/domain';
import { schema } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { z } from 'zod';
import { composeApp } from '../../kernel/app-factory.ts';
import { listAuditEntries } from '../../kernel/audit/audit-log.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { bankingModule } from './module.ts';

/** The published example IBAN of the IBAN standard – not an account of anybody. */
export const EXAMPLE_IBAN = 'DE89 3704 0044 0532 0130 00';
/** A second invented but check-digit-valid IBAN. */
export const OTHER_IBAN = 'DE44 9901 2345 3000 0000 05';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
  readonly form?: FormData;
}

export interface BankBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/bank`, e.g. `/accounts`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
}

export async function startBankBed(): Promise<BankBed> {
  const bed = await startTestbed();
  const app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
      rateLimits: {
        ip: { limit: 100_000, windowSeconds: 60 },
        session: { limit: 100_000, windowSeconds: 60 },
      },
    },
    [bankingModule],
  );
  const sessionFor = (user: Testbed['users']['owner'], workspace: TestWorkspace): string =>
    bed.signIn(user, { activeWorkspaceId: workspace.id });
  return {
    bed,
    sessions: {
      owner: sessionFor(bed.users.owner, bed.workspaces.a),
      member: sessionFor(bed.users.member, bed.workspaces.a),
      readonly: sessionFor(bed.users.readonly, bed.workspaces.a),
      ownerB: sessionFor(bed.users.ownerB, bed.workspaces.b),
    },
    call: (method, path, options = {}) => {
      const headers: Record<string, string> = {};
      if (options.session) headers[TEST_SESSION_HEADER] = options.session;
      if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | FormData | undefined;
      if (options.form) body = options.form;
      else if (options.body !== undefined && method !== 'GET') {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1/bank${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
  };
}

// ── invented bank files ─────────────────────────────────────────────────────────────────────

export interface LineSpec {
  readonly date: string;
  readonly amount: string;
  readonly valueDate?: string;
  readonly name?: string;
  readonly iban?: string;
  readonly type?: string;
  readonly reference?: string;
  readonly account?: string;
  readonly originalAmount?: string;
  readonly originalCurrency?: string;
  readonly rate?: string;
}

/** One field of a CSV line: quoted when it needs to be. */
export const cell = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

export function csvLine(spec: LineSpec): string {
  return [
    spec.date,
    spec.valueDate ?? spec.date,
    spec.name ?? 'Muster Hosting GmbH',
    spec.iban ?? '',
    spec.type ?? 'Debit Transfer',
    spec.reference ?? '',
    spec.account ?? 'Geschäftskonto',
    spec.amount,
    spec.originalAmount ?? '',
    spec.originalCurrency ?? '',
    spec.rate ?? '',
  ]
    .map(cell)
    .join(',');
}

export const N26_HEADER_LINE = N26_HEADER.join(',');

/** A complete file: header and lines (given as specs or as ready-made text). */
export function n26File(...lines: readonly (LineSpec | string)[]): string {
  return [
    N26_HEADER_LINE,
    ...lines.map((line) => (typeof line === 'string' ? line : csvLine(line))),
  ]
    .join('\n')
    .concat('\n');
}

// ── invented camt.053 statements ────────────────────────────────────────────────────────────

/** An invented own account: check-digit-valid IBAN of the bank code 99012345, which nobody has. */
export const CAMT_IBAN = 'DE48990123451000000001';
/** An invented counterparty of the same invented bank code. */
export const CAMT_PARTNER_IBAN = 'DE73990123452000000002';

export interface CamtEntrySpec {
  readonly date: string;
  /** Unsigned, as written in the file (`49.90`). */
  readonly amount: string;
  readonly direction: 'CRDT' | 'DBIT';
  readonly ref?: string;
  readonly name?: string;
  readonly reference?: string;
  readonly status?: 'BOOK' | 'PDNG';
}

export interface CamtSpec {
  readonly version?: '02' | '04' | '08';
  readonly iban?: string;
  readonly from?: string;
  readonly to?: string;
  /** Closing balance `CLBD`: signed cents and its day. */
  readonly closing?: { readonly cents: number; readonly date: string };
  readonly entries: readonly CamtEntrySpec[];
}

const decimal = (cents: number): string =>
  `${String(Math.trunc(Math.abs(cents) / 100))}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** A camt.053 statement with the given entries (one `Stmt`). */
export function camtFile(spec: CamtSpec): string {
  const version = spec.version ?? '02';
  const v08 = version === '08';
  const entries = spec.entries.map((entry) => {
    const party = entry.direction === 'CRDT' ? 'Dbtr' : 'Cdtr';
    const name = escapeXml(entry.name ?? 'Holzwerk Muster GmbH');
    return [
      '<Ntry>',
      `<Amt Ccy="EUR">${entry.amount}</Amt>`,
      `<CdtDbtInd>${entry.direction}</CdtDbtInd>`,
      v08
        ? `<Sts><Cd>${entry.status ?? 'BOOK'}</Cd></Sts>`
        : `<Sts>${entry.status ?? 'BOOK'}</Sts>`,
      `<BookgDt><Dt>${entry.date}</Dt></BookgDt>`,
      `<ValDt><Dt>${entry.date}</Dt></ValDt>`,
      entry.ref ? `<AcctSvcrRef>${entry.ref}</AcctSvcrRef>` : '',
      '<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>',
      entry.direction === 'CRDT' ? 'RCDT' : 'ICDT',
      '</Cd><SubFmlyCd>ESCT</SubFmlyCd></Fmly></Domn></BkTxCd>',
      '<NtryDtls><TxDtls><RltdPties>',
      v08
        ? `<${party}><Pty><Nm>${name}</Nm></Pty></${party}>`
        : `<${party}><Nm>${name}</Nm></${party}>`,
      `<${party}Acct><Id><IBAN>${CAMT_PARTNER_IBAN}</IBAN></Id></${party}Acct>`,
      '</RltdPties>',
      `<RmtInf><Ustrd>${escapeXml(entry.reference ?? 'Rechnung RE-2027-0001')}</Ustrd></RmtInf>`,
      '</TxDtls></NtryDtls>',
      '</Ntry>',
    ].join('');
  });
  const period =
    spec.from && spec.to
      ? `<FrToDt><FrDtTm>${spec.from}T00:00:00+01:00</FrDtTm><ToDtTm>${spec.to}T23:59:59+01:00</ToDtTm></FrToDt>`
      : '';
  const closing = spec.closing
    ? `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${decimal(spec.closing.cents)}</Amt>` +
      `<CdtDbtInd>${spec.closing.cents < 0 ? 'DBIT' : 'CRDT'}</CdtDbtInd><Dt><Dt>${spec.closing.date}</Dt></Dt></Bal>`
    : '';
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.${version}">`,
    '<BkToCstmrStmt><GrpHdr><MsgId>BJ-TEST</MsgId><CreDtTm>2027-04-01T06:00:00+02:00</CreDtTm></GrpHdr>',
    '<Stmt><Id>BJ-TEST-1</Id><CreDtTm>2027-04-01T06:00:00+02:00</CreDtTm>',
    period,
    `<Acct><Id><IBAN>${spec.iban ?? CAMT_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>`,
    closing,
    ...entries,
    '</Stmt></BkToCstmrStmt></Document>',
    '',
  ].join('\n');
}

/** The multipart body of an upload. */
export function uploadForm(
  content: string | Uint8Array,
  fields: Record<string, string>,
  fileName = 'export.csv',
): FormData {
  const form = new FormData();
  form.append(
    'file',
    new File([typeof content === 'string' ? content : new Uint8Array(content)], fileName, {
      type: 'text/csv',
    }),
  );
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
}

// ── accounts and imports through the API ────────────────────────────────────────────────────

export const bankAccountRequest = (
  overrides: Partial<CreatePaymentAccountRequest> = {},
): CreatePaymentAccountRequest => ({
  name: `Geschäftskonto ${Math.random().toString(36).slice(2, 8)}`,
  kind: 'bank',
  iban: EXAMPLE_IBAN.replaceAll(' ', ''),
  importProfile: 'n26_csv',
  openingBalanceCents: 0,
  openingDate: null,
  bankBalanceCents: null,
  bankBalanceDate: null,
  ...overrides,
});

export async function createAccount(
  t: BankBed,
  overrides: Partial<CreatePaymentAccountRequest> = {},
  session = t.sessions.owner,
): Promise<PaymentAccount> {
  const response = await t.call('POST', '/accounts', {
    session,
    body: bankAccountRequest(overrides),
  });
  expect(response.status).toBe(201);
  return paymentAccountSchema.parse(await response.json());
}

export async function previewOf(
  t: BankBed,
  accountId: string,
  content: string | Uint8Array,
  session = t.sessions.owner,
): Promise<ImportPreview> {
  const response = await t.call('POST', '/imports/preview', {
    session,
    form: uploadForm(content, { accountId }),
  });
  expect(response.status).toBe(200);
  return importPreviewResponseSchema.parse(await response.json());
}

/** Previews and confirms a file – the way the interface does it. */
export async function importFile(
  t: BankBed,
  accountId: string,
  content: string | Uint8Array,
  session = t.sessions.owner,
): Promise<BankImport> {
  const preview = await previewOf(t, accountId, content, session);
  const response = await t.call('POST', '/imports', {
    session,
    form: uploadForm(content, { accountId, sha256: preview.sha256 }),
  });
  expect(response.status).toBe(201);
  return bankImportSchema.parse(await response.json());
}

// ── what the database holds ─────────────────────────────────────────────────────────────────

export async function countRows(t: BankBed, workspace: TestWorkspace) {
  return t.bed.inWorkspace(workspace, async (ctx) => ({
    transactions: (await ctx.db.select().from(schema.transactions)).length,
    imports: (await ctx.db.select().from(schema.bankImports)).length,
    files: (await ctx.db.select().from(schema.files)).length,
  }));
}

export const eventsOf = (t: BankBed, entityId: string, type?: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.entityId, entityId),
          type ? eq(schema.outboxEvents.type, type) : undefined,
        ),
      )
      .orderBy(asc(schema.outboxEvents.occurredAt)),
  );

export async function auditOf(t: BankBed, entityType: string, entityId: string) {
  await t.bed.settle();
  const page = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    listAuditEntries(ctx, { entityType, entityId }),
  );
  return page.items;
}

/** The SQLSTATE of a database error, wrapped by the ORM or not. */
export function sqlStateOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = current.cause;
  }
  return undefined;
}

/** The `error` object of an error response. */
export async function errorOf(response: Response): Promise<{
  code: string;
  details?: { expected?: string[]; found?: string[] };
}> {
  const parsed = z
    .object({
      error: z.object({
        code: z.string(),
        details: z
          .object({ expected: z.array(z.string()), found: z.array(z.string()) })
          .partial()
          .optional(),
      }),
    })
    .parse(await response.json());
  return parsed.error;
}
