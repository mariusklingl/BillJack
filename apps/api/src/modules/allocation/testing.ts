// Test harness of the allocation module: the kernel's testbed (real PostgreSQL) with this module
// mounted. Invoices are made through `invoices/public.ts`; finalized receipts, bank lines with
// IBAN, reference or foreign amount, a bank account, the company profile and contacts are
// written straight into their tables, as other modules offer no public way (the database guards
// still check every row). Used by `*.integration.test.ts` only. Everything in here is invented.
import type { Invoice, InvoiceDraftContent, Receipt, Transaction } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { renderInvoicePdf } from '@billjack/pdf';
import { and, asc, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { composeApp } from '../../kernel/app-factory.ts';
import { listAuditEntries } from '../../kernel/audit/audit-log.ts';
import type { Ctx } from '../../kernel/index.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import * as banking from '../banking/public.ts';
import { listCategories } from '../categories/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import { allocationModule } from './module.ts';

/** What finalizing and cancelling an invoice need (a real PDF renderer). */
export type InvoiceDeps = NonNullable<Parameters<typeof invoices.finalizeDraft>[3]>;

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface AllocationBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/allocation`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  readonly deps: InvoiceDeps;
  /** A unit of work of workspace A (or the given one). */
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
}

export async function startAllocationBed(): Promise<AllocationBed> {
  const bed = await startTestbed();
  const app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
      // Twenty allocations at once must not run into the request limit.
      rateLimits: {
        ip: { limit: 100_000, windowSeconds: 60 },
        session: { limit: 100_000, windowSeconds: 60 },
      },
    },
    [allocationModule],
  );
  const request = (method: string, path: string, options: CallOptions) => {
    const headers: Record<string, string> = {};
    if (options.session) headers[TEST_SESSION_HEADER] = options.session;
    if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
    let body: string | undefined;
    if (options.body !== undefined && method !== 'GET') {
      body = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }
    return Promise.resolve(
      app.request(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body }) }),
    );
  };
  const sessions = {
    owner: bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id }),
    member: bed.signIn(bed.users.member, { activeWorkspaceId: bed.workspaces.a.id }),
    readonly: bed.signIn(bed.users.readonly, { activeWorkspaceId: bed.workspaces.a.id }),
    ownerB: bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id }),
  };
  return {
    bed,
    sessions,
    call: (method, path, options = {}) => request(method, `/allocation${path}`, options),
    deps: { renderPdf: (document, layout, assets) => renderInvoicePdf(document, layout, assets) },
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
  };
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

export const OWN_IBAN = 'DE89370400440532013000';
export const CUSTOMER_IBAN = 'DE44990123453000000005';

/** Company profile and a small-business status from 2026-01-01 – invoices can be finalized. */
export async function setUpCompany(t: AllocationBed, workspace: TestWorkspace): Promise<void> {
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.companyProfile).values({
      workspaceId: ctx.workspaceId,
      name: 'Nordlicht Webstudio',
      owner: 'Jana Petersen',
      street: 'Musterweg 12',
      zip: '24103',
      city: 'Kiel',
      country: 'DE',
      email: 'hallo@billjack.example',
      taxNumber: '12/345/67890',
      defaultPaymentTermDays: 14,
    });
    await ctx.db.insert(schema.taxStatusPeriods).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      validFrom: '2026-01-01',
      regime: 'small_business',
      isFoundingYear: false,
      incomeType: 'freelance',
      reason: 'Einrichtung',
    });
  }, workspace);
}

/** An invented customer with a billing address and, optionally, an IBAN. */
export async function createCustomer(
  t: AllocationBed,
  workspace: TestWorkspace,
  options: { name?: string; iban?: string } = {},
): Promise<string> {
  const id = uuidv7();
  const name = options.name ?? 'Tischlerei Holzwerk GmbH';
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id,
      workspaceId: ctx.workspaceId,
      number: null,
      kind: 'organization',
      roles: ['customer', 'supplier'],
      organizationName: name,
      isBusiness: true,
      displayName: name,
    });
    await ctx.db.insert(schema.contactAddresses).values({
      workspaceId: ctx.workspaceId,
      contactId: id,
      street: 'Werftstraße 8',
      zip: '24143',
      city: 'Kiel',
      country: 'DE',
      isBilling: true,
    });
    if (options.iban) {
      await ctx.db.insert(schema.contactBankAccounts).values({
        workspaceId: ctx.workspaceId,
        contactId: id,
        iban: options.iban,
      });
    }
  }, workspace);
  return id;
}

type Item = InvoiceDraftContent['items'][number];

const invoiceItem = (unitPriceCents: number): Item => ({
  productId: null,
  name: 'Website-Pflege',
  description: null,
  quantityMilli: 1000,
  unit: 'Std.',
  unitPriceCents,
  discount: null,
});

/** A finalized invoice over `grossCents` (one item), dated 2027-03-01. */
export async function finalizedInvoice(
  t: AllocationBed,
  contactId: string,
  grossCents: number,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<Invoice> {
  return t.inA(async (ctx) => {
    const draft = await invoices.createDraft(
      ctx,
      {
        contactId,
        recipient: {
          name: 'Tischlerei Holzwerk GmbH',
          contactPerson: null,
          addressLines: ['Werftstraße 8', '24143 Kiel'],
          country: 'DE',
          vatId: null,
          number: null,
        },
        placeOfSupply: 'DE',
        invoiceDate: '2027-03-01',
        serviceDate: '2027-02-26',
        servicePeriodStart: null,
        servicePeriodEnd: null,
        paymentTermDays: 14,
        reference: null,
        subject: 'Website-Pflege',
        headerText: 'Guten Tag,\nwir berechnen:',
        footerText: 'Vielen Dank.',
        items: [invoiceItem(grossCents)],
        totalDiscount: null,
      },
      'blank',
    );
    return invoices.finalizeDraft(
      ctx,
      draft.id,
      {
        revision: draft.revision,
        acknowledge: { thresholdExceeded: false, dateBeforeLastReason: null },
      },
      t.deps,
    );
  }, workspace);
}

export const getInvoice = async (t: AllocationBed, id: string, workspace?: TestWorkspace) => {
  const invoice = await t.inA((ctx) => invoices.getInvoice(ctx, id), workspace);
  if (!invoice) throw new Error('invoice not found');
  return invoice;
};

export const getTransaction = async (t: AllocationBed, id: string, workspace?: TestWorkspace) => {
  const line = await t.inA((ctx) => banking.getTransaction(ctx, id), workspace);
  if (!line) throw new Error('transaction not found');
  return line;
};

/** The bank account of the workspace (created on first use). */
export async function bankAccountId(t: AllocationBed, workspace: TestWorkspace): Promise<string> {
  return t.inA(async (ctx) => {
    const [found] = await ctx.db
      .select({ id: schema.paymentAccounts.id })
      .from(schema.paymentAccounts)
      .where(
        and(
          eq(schema.paymentAccounts.workspaceId, ctx.workspaceId),
          eq(schema.paymentAccounts.kind, 'bank'),
        ),
      )
      .limit(1);
    if (found) return found.id;
    const id = uuidv7();
    await ctx.db.insert(schema.paymentAccounts).values({
      id,
      workspaceId: ctx.workspaceId,
      name: 'Geschäftskonto',
      kind: 'bank',
      iban: OWN_IBAN,
    });
    return id;
  }, workspace);
}

export interface LineInput {
  readonly amountCents: number;
  readonly reference?: string | null;
  readonly counterpartyName?: string | null;
  readonly counterpartyIban?: string | null;
  readonly bookingDate?: string;
  readonly original?: { amountCents: number; currency: string };
  readonly accountId?: string;
}

/** A bank line as an import would make it (signed amount, open in full). */
export async function createLine(
  t: AllocationBed,
  input: LineInput,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<Transaction> {
  const accountId = input.accountId ?? (await bankAccountId(t, workspace));
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.transactions).values({
      id,
      workspaceId: ctx.workspaceId,
      accountId,
      importId: null,
      bookingDate: input.bookingDate ?? '2027-03-03',
      valueDate: null,
      counterpartyName: input.counterpartyName ?? 'Tischlerei Holzwerk GmbH',
      counterpartyIban: input.counterpartyIban ?? null,
      type: input.original ? 'card' : 'transfer',
      reference: input.reference ?? null,
      amountCents: input.amountCents,
      originalAmountCents: input.original?.amountCents ?? null,
      originalCurrency: input.original?.currency ?? null,
      exchangeRate: input.original ? '1.0850' : null,
      openCents: Math.abs(input.amountCents),
      state: 'open',
      searchText: '',
    });
  }, workspace);
  return getTransaction(t, id, workspace);
}

/** The ID of a start category by its stable key. */
export async function categoryId(
  t: AllocationBed,
  key: string,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<string> {
  const categories = await t.inA((ctx) => listCategories(ctx), workspace);
  const found = categories.find((category) => category.key === key);
  if (!found) throw new Error(`No start category ${key}`);
  return found.id;
}

export interface ReceiptItemInput {
  readonly categoryKey?: string;
  readonly amountCents: number;
  readonly privateSharePct?: number;
}

export interface ReceiptInput {
  readonly direction?: 'expense' | 'income';
  readonly number?: string | null;
  readonly receiptDate?: string;
  readonly counterpartyName?: string | null;
  readonly contactId?: string | null;
  readonly dueDate?: string | null;
  readonly isRecurring?: boolean;
  readonly servicePeriod?: { start: string; end: string };
  readonly original?: { amountCents: number; currency: string };
  readonly paymentMethod?: 'bank' | 'cash' | 'private';
  readonly paidOn?: string | null;
  readonly sourceTransactionId?: string | null;
  /** Default: one item of 49,90 € for office supplies. */
  readonly items?: readonly ReceiptItemInput[];
}

const SHA = 'a'.repeat(64);

/**
 * A finalized receipt, written as the receipts module would write it: a draft with its items,
 * then finalized with a file (the guards of the receipts table check the sum, R-BEL-01).
 */
export async function finalizedReceipt(
  t: AllocationBed,
  input: ReceiptInput = {},
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<Receipt> {
  const items = input.items ?? [{ amountCents: 4990 }];
  const categoryIds: string[] = [];
  for (const line of items) {
    categoryIds.push(await categoryId(t, line.categoryKey ?? 'office_supplies', workspace));
  }
  const id = uuidv7();
  const fileId = uuidv7();
  const gross = items.reduce((sum, line) => sum + line.amountCents, 0);
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.files).values({
      id: fileId,
      workspaceId: ctx.workspaceId,
      sha256: SHA,
      sizeBytes: 1200,
      mime: 'application/pdf',
      storageKey: `test/${fileId}`,
      originalName: 'beleg.pdf',
    });
    await ctx.db.insert(schema.receipts).values({
      id,
      workspaceId: ctx.workspaceId,
      direction: input.direction ?? 'expense',
      number: input.number === undefined ? 'R-118' : input.number,
      receiptDate: input.receiptDate ?? '2027-03-04',
      contactId: input.contactId ?? null,
      counterpartyName:
        input.counterpartyName === undefined ? 'Papierhaus Nord GmbH' : input.counterpartyName,
      servicePeriodStart: input.servicePeriod?.start ?? null,
      servicePeriodEnd: input.servicePeriod?.end ?? null,
      dueDate: input.dueDate ?? null,
      isRecurring: input.isRecurring ?? false,
      originalAmountCents: input.original?.amountCents ?? null,
      originalCurrency: input.original?.currency ?? null,
      paymentMethod: input.paymentMethod ?? 'bank',
      paidOn: input.paidOn ?? null,
      source: input.sourceTransactionId ? 'transaction' : 'manual',
      sourceTransactionId: input.sourceTransactionId ?? null,
    });
    let position = 0;
    for (const line of items) {
      const pct = line.privateSharePct ?? 0;
      await ctx.db.insert(schema.receiptItems).values({
        workspaceId: ctx.workspaceId,
        receiptId: id,
        position: position + 1,
        categoryId: categoryIds[position] ?? null,
        amountCents: line.amountCents,
        privateSharePct: pct,
        privateCents: Math.round((line.amountCents * pct) / 100),
      });
      position += 1;
    }
    await ctx.db
      .update(schema.receipts)
      .set({
        status: 'open',
        finalizedAt: ctx.clock.now(),
        grossCents: gross,
        openCents: gross,
        fileId,
        fileSha256: SHA,
        retainUntil: '2035-12-31',
      })
      .where(eq(schema.receipts.id, id));
  }, workspace);
  const receipt = await t.inA((ctx) => receipts.getReceipt(ctx, id), workspace);
  if (!receipt) throw new Error('receipt not found');
  return receipt;
}

export const getReceipt = async (t: AllocationBed, id: string): Promise<Receipt> => {
  const receipt = await t.inA((ctx) => receipts.getReceipt(ctx, id));
  if (!receipt) throw new Error('receipt not found');
  return receipt;
};

export const systemAccountId = async (
  t: AllocationBed,
  key: 'cash' | 'private',
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<string> => {
  const accounts = await t.inA((ctx) => banking.listPaymentAccounts(ctx), workspace);
  const found = accounts.find((account) => account.systemKey === key);
  if (!found) throw new Error(`no ${key} account`);
  return found.id;
};

// ── reading answers and the database ────────────────────────────────────────────────────────

export async function readJson<T>(response: Response, status: number): Promise<T> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body as T;
}

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;

export const eventsOf = (t: AllocationBed, entityId: string, type?: string) =>
  t.inA((ctx) =>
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

export const eventsOfType = (t: AllocationBed, type: string) =>
  t.inA((ctx) =>
    ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(eq(schema.outboxEvents.type, type))
      .orderBy(asc(schema.outboxEvents.occurredAt)),
  );

export async function auditOf(t: AllocationBed, entityType: string, entityId: string) {
  await t.bed.settle();
  const page = await t.inA((ctx) => listAuditEntries(ctx, { entityType, entityId }));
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
