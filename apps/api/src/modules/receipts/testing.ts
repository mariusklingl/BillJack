// Test harness of the receipts module: the kernel's testbed (real PostgreSQL) with this module
// mounted, invented files, contacts, categories and bank lines. Other modules are reached through
// their `public.ts` where they offer it; contacts are written straight into their table. Used by
// `*.integration.test.ts` only. Everything in here is invented.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  receiptSchema,
  receiptUploadResponseSchema,
  type Receipt,
  type ReceiptDraftContent,
  type ReceiptUploadResponse,
  type Transaction,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import { expect } from 'vitest';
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
import { createManualTransaction, listPaymentAccounts } from '../banking/public.ts';
import { listCategories } from '../categories/public.ts';
import { receiptsModule } from './module.ts';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
  readonly form?: FormData;
  readonly headers?: Record<string, string>;
}

export interface ReceiptsBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/receipts`, e.g. `/summary`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
}

export async function startReceiptsBed(): Promise<ReceiptsBed> {
  const bed = await startTestbed();
  const app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
      // Fifty finalizations at once must not run into the request limit.
      rateLimits: {
        ip: { limit: 100_000, windowSeconds: 60 },
        session: { limit: 100_000, windowSeconds: 60 },
      },
    },
    [receiptsModule],
  );
  return {
    bed,
    sessions: {
      owner: bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id }),
      member: bed.signIn(bed.users.member, { activeWorkspaceId: bed.workspaces.a.id }),
      readonly: bed.signIn(bed.users.readonly, { activeWorkspaceId: bed.workspaces.a.id }),
      ownerB: bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id }),
    },
    call: (method, path, options = {}) => {
      const headers: Record<string, string> = { ...options.headers };
      if (options.session) headers[TEST_SESSION_HEADER] = options.session;
      if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | FormData | undefined;
      if (options.form) body = options.form;
      else if (options.body !== undefined && method !== 'GET') {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1/receipts${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
  };
}

// ── invented files ──────────────────────────────────────────────────────────────────────────

const encoder = new TextEncoder();

/** A small PDF; `label` makes its bytes (and so its hash) unique. */
export const pdf = (label = 'beleg'): Uint8Array =>
  encoder.encode(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${label}\ntrailer\n%%EOF\n`);

export const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89,
]);

export const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

const eInvoiceFixture = (name: string): Uint8Array =>
  readFileSync(
    fileURLToPath(
      new URL(
        `../../../../../packages/domain/src/e-invoice/read/fixtures/${name}`,
        import.meta.url,
      ),
    ),
  );

/** XRechnung (CII) of the domain tests: 150,91 € in two VAT groups (invented). */
export const CII_XML = (): Uint8Array => eInvoiceFixture('cii-xrechnung.xml');
/** UBL invoice of the domain tests: 285,60 €, service period January 2027 (invented). */
export const UBL_XML = (): Uint8Array => eInvoiceFixture('ubl-invoice.xml');

/** A hybrid PDF (ZUGFeRD / Factur-X) with the XML as an embedded file, uncompressed. */
export function zugferdPdf(xml: Uint8Array): Uint8Array {
  const head = encoder.encode(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n` +
      `2 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Length ${String(xml.length)} >>\nstream\n`,
  );
  const tail = encoder.encode('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const bytes = new Uint8Array(head.length + xml.length + tail.length);
  bytes.set(head, 0);
  bytes.set(xml, head.length);
  bytes.set(tail, head.length + xml.length);
  return bytes;
}

/** The multipart body of an upload. */
export function uploadForm(
  content: Uint8Array | string,
  fileName = 'beleg.pdf',
  fields: Record<string, string> = {},
  type?: string,
): FormData {
  const form = new FormData();
  form.append(
    'file',
    new File(
      [typeof content === 'string' ? content : new Uint8Array(content)],
      fileName,
      type === undefined ? {} : { type },
    ),
  );
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

export const CATEGORY_KEYS = {
  office: 'office_supplies',
  software: 'software_subscriptions',
  hospitality: 'hospitality',
  income: 'other_income',
  neutral: 'internal_transfer',
  rent: 'rent_coworking',
} as const;

/** The ID of a start category of the workspace by its stable key (the module creates them). */
export async function categoryId(
  t: ReceiptsBed,
  workspace: TestWorkspace,
  key: string,
): Promise<string> {
  const categories = await t.bed.inWorkspace(workspace, (ctx) => listCategories(ctx));
  const found = categories.find((category) => category.key === key);
  if (!found) throw new Error(`No start category ${key}`);
  return found.id;
}

/** Archives a category directly in its table (the module offers no public way). */
export async function archiveCategory(
  t: ReceiptsBed,
  workspace: TestWorkspace,
  id: string,
): Promise<void> {
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db
      .update(schema.categories)
      .set({ archivedAt: ctx.clock.now() })
      .where(eq(schema.categories.id, id)),
  );
}

export async function createContact(
  t: ReceiptsBed,
  workspace: TestWorkspace,
  name = 'Papierhaus Nord GmbH',
): Promise<string> {
  const id = uuidv7();
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db.insert(schema.contacts).values({
      id,
      workspaceId: ctx.workspaceId,
      number: null,
      kind: 'organization',
      roles: ['supplier'],
      organizationName: name,
      isBusiness: true,
      displayName: name,
    }),
  );
  return id;
}

/** A bank line on the built-in "private" account, so any direction works. */
export async function createTransaction(
  t: ReceiptsBed,
  workspace: TestWorkspace,
  input: { direction?: 'in' | 'out'; amountCents?: number; name?: string } = {},
): Promise<Transaction> {
  return t.bed.inWorkspace(workspace, async (ctx) => {
    const accounts = await listPaymentAccounts(ctx);
    const account = accounts.find((candidate) => candidate.kind === 'private');
    if (!account) throw new Error('No private account');
    return createManualTransaction(ctx, {
      accountId: account.id,
      bookingDate: '2027-03-02',
      direction: input.direction ?? 'out',
      amountCents: input.amountCents ?? 4990,
      counterpartyName: input.name ?? 'Muster Hosting GmbH',
      reference: 'Rechnung 2027-118',
    });
  });
}

export const item = (
  categoryId: string | null,
  amountCents: number | null = 4990,
  overrides: Partial<ReceiptDraftContent['items'][number]> = {},
): ReceiptDraftContent['items'][number] => ({
  categoryId,
  amountCents,
  description: null,
  privateSharePct: 0,
  details: {},
  statedTax: null,
  ...overrides,
});

/** The content of a receipt as a draft saves it. */
export function contentOf(receipt: Receipt): ReceiptDraftContent {
  return {
    direction: receipt.direction,
    number: receipt.number,
    receiptDate: receipt.receiptDate,
    contactId: receipt.contactId,
    counterpartyName: receipt.counterpartyName,
    serviceDate: receipt.serviceDate,
    servicePeriodStart: receipt.servicePeriodStart,
    servicePeriodEnd: receipt.servicePeriodEnd,
    dueDate: receipt.dueDate,
    isRecurring: receipt.isRecurring,
    original: receipt.original,
    reverseCharge: receipt.reverseCharge,
    paymentMethod: receipt.paymentMethod,
    paidOn: receipt.paidOn,
    selfMade: receipt.selfMade,
    tags: receipt.tags,
    notes: receipt.notes,
    items: receipt.items.map((line) => ({
      categoryId: line.categoryId,
      amountCents: line.amountCents,
      description: line.description,
      privateSharePct: line.privateSharePct,
      details: line.details,
      statedTax: line.statedTax,
    })),
  };
}

export async function readReceipt(response: Response, status = 200): Promise<Receipt> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return receiptSchema.parse(body);
}

export async function readUpload(response: Response, status = 201): Promise<ReceiptUploadResponse> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return receiptUploadResponseSchema.parse(body);
}

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;

/** A new empty draft (`manual`), or one with a file. */
export async function newDraft(
  t: ReceiptsBed,
  session = t.sessions.owner,
  body: Record<string, unknown> = { source: 'manual' },
): Promise<Receipt> {
  return readReceipt(await t.call('POST', '', { session, body }), 201);
}

export async function save(
  t: ReceiptsBed,
  receipt: Receipt,
  changes: Partial<ReceiptDraftContent>,
  session = t.sessions.owner,
): Promise<Receipt> {
  return readReceipt(
    await t.call('PUT', `/${receipt.id}`, {
      session,
      body: { revision: receipt.revision, content: { ...contentOf(receipt), ...changes } },
    }),
  );
}

/**
 * A draft with a file and one item – complete for finalizing: 49,90 € for office supplies,
 * receipt date 2027-03-04, paid by bank.
 */
export async function readyDraft(
  t: ReceiptsBed,
  options: {
    session?: string;
    label?: string;
    categoryKey?: string;
    changes?: Partial<ReceiptDraftContent>;
    workspace?: TestWorkspace;
  } = {},
): Promise<Receipt> {
  const session = options.session ?? t.sessions.owner;
  const workspace = options.workspace ?? t.bed.workspaces.a;
  const upload = await readUpload(
    await t.call('POST', '/upload', {
      session,
      form: uploadForm(pdf(options.label ?? `beleg-${uuidv7()}`)),
    }),
  );
  return save(
    t,
    upload.receipt,
    {
      number: 'R-118',
      receiptDate: '2027-03-04',
      counterpartyName: 'Papierhaus Nord GmbH',
      items: [item(await categoryId(t, workspace, options.categoryKey ?? CATEGORY_KEYS.office))],
      ...options.changes,
    },
    session,
  );
}

export async function finalize(
  t: ReceiptsBed,
  receipt: Receipt,
  session = t.sessions.owner,
  headers?: Record<string, string>,
): Promise<Response> {
  return t.call('POST', `/${receipt.id}/finalize`, {
    session,
    body: { revision: receipt.revision },
    ...(headers ? { headers } : {}),
  });
}

/** A finalized receipt (`readyDraft` + finalize). */
export async function finalized(
  t: ReceiptsBed,
  options: Parameters<typeof readyDraft>[1] = {},
): Promise<Receipt> {
  const draft = await readyDraft(t, options);
  return readReceipt(await finalize(t, draft, options.session ?? t.sessions.owner));
}

// ── what the database holds ─────────────────────────────────────────────────────────────────

export const eventsOf = (t: ReceiptsBed, entityId: string, type?: string) =>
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

export async function auditOf(t: ReceiptsBed, entityId: string) {
  await t.bed.settle();
  const page = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    listAuditEntries(ctx, { entityType: 'receipt', entityId }),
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
