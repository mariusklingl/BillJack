// Test harness of the reports module: the kernel's testbed (real PostgreSQL) with this module
// mounted. Invoices are made through `invoices/public.ts`; finalized receipts, bank lines, the
// company profile, contacts and allocations are written straight into their tables (other
// modules offer no public way to allocate), and the open amounts follow through the public
// functions of banking, invoices and receipts – as the allocation module does it. The database
// guards still check every row. Used by `*.integration.test.ts` only. Everything is invented.
import type { Invoice, Receipt, Transaction } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { euerSchemaFor } from '@billjack/domain';
import { renderEuerPdf, renderInvoicePdf } from '@billjack/pdf';
import { and, asc, eq } from 'drizzle-orm';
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
import { createReportsModule } from './module.ts';
import type { ReportsDeps } from './service.ts';

type InvoiceDeps = NonNullable<Parameters<typeof invoices.finalizeDraft>[3]>;

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface ReportsBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/reports`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  readonly invoiceDeps: InvoiceDeps;
  /** A unit of work of workspace A (or the given one). */
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
}

/** The schema of every year marked as compared with the official form – only in tests. */
export const verifiedSchemaFor: ReportsDeps['schemaFor'] = (year) => {
  const result = euerSchemaFor(year);
  return { ...result, schema: { ...result.schema, verified: true } };
};

export async function startReportsBed(
  deps: ReportsDeps = { renderPdf: renderEuerPdf, schemaFor: verifiedSchemaFor },
): Promise<ReportsBed> {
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
    [createReportsModule(deps)],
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
  return {
    bed,
    sessions: {
      owner: bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id }),
      member: bed.signIn(bed.users.member, { activeWorkspaceId: bed.workspaces.a.id }),
      readonly: bed.signIn(bed.users.readonly, { activeWorkspaceId: bed.workspaces.a.id }),
      ownerB: bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id }),
    },
    call: (method, path, options = {}) => request(method, `/reports${path}`, options),
    invoiceDeps: {
      renderPdf: (document, layout, assets) => renderInvoicePdf(document, layout, assets),
    },
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
  };
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

export const OWN_IBAN = 'DE89370400440532013000';

/** Company profile and a small-business status from 2025-01-01. */
export async function setUpCompany(t: ReportsBed, workspace: TestWorkspace): Promise<void> {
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
      validFrom: '2025-01-01',
      regime: 'small_business',
      isFoundingYear: false,
      incomeType: 'freelance',
      reason: 'Einrichtung',
    });
  }, workspace);
}

/** An invented customer with a billing address. */
export async function createCustomer(t: ReportsBed, workspace: TestWorkspace): Promise<string> {
  const id = uuidv7();
  const name = 'Tischlerei Holzwerk GmbH';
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
  }, workspace);
  return id;
}

/** A finalized invoice over `grossCents` (one item). */
export async function finalizedInvoice(
  t: ReportsBed,
  contactId: string,
  grossCents: number,
  invoiceDate: string,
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
        invoiceDate,
        serviceDate: invoiceDate,
        servicePeriodStart: null,
        servicePeriodEnd: null,
        paymentTermDays: 14,
        reference: null,
        subject: 'Website-Pflege',
        headerText: 'Guten Tag,\nwir berechnen:',
        footerText: 'Vielen Dank.',
        items: [
          {
            productId: null,
            name: 'Website-Pflege',
            description: null,
            quantityMilli: 1000,
            unit: 'Std.',
            unitPriceCents: grossCents,
            discount: null,
          },
        ],
        totalDiscount: null,
      },
      'blank',
    );
    return invoices.finalizeDraft(
      ctx,
      draft.id,
      {
        revision: draft.revision,
        acknowledge: { thresholdExceeded: true, dateBeforeLastReason: 'Nachtrag' },
      },
      t.invoiceDeps,
    );
  }, workspace);
}

/** The payment account of a kind (the bank account is created on first use). */
export async function accountId(
  t: ReportsBed,
  workspace: TestWorkspace,
  kind: 'bank' | 'private' = 'bank',
): Promise<string> {
  if (kind === 'private') {
    const accounts = await t.inA((ctx) => banking.listPaymentAccounts(ctx), workspace);
    const found = accounts.find((account) => account.systemKey === 'private');
    if (!found) throw new Error('no private account');
    return found.id;
  }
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
      .orderBy(asc(schema.paymentAccounts.createdAt))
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

/** A bank line as an import would make it (signed amount, open in full). */
export async function createLine(
  t: ReportsBed,
  input: { amountCents: number; bookingDate: string; counterpartyName?: string },
  workspace: TestWorkspace = t.bed.workspaces.a,
  account?: string,
): Promise<Transaction> {
  const account_ = account ?? (await accountId(t, workspace));
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.transactions).values({
      id,
      workspaceId: ctx.workspaceId,
      accountId: account_,
      importId: null,
      bookingDate: input.bookingDate,
      valueDate: null,
      counterpartyName: input.counterpartyName ?? 'Tischlerei Holzwerk GmbH',
      counterpartyIban: null,
      type: 'transfer',
      reference: null,
      amountCents: input.amountCents,
      openCents: Math.abs(input.amountCents),
      state: 'open',
      searchText: '',
    });
  }, workspace);
  const line = await t.inA((ctx) => banking.getTransaction(ctx, id), workspace);
  if (!line) throw new Error('transaction not found');
  return line;
}

/** The ID of a start category by its stable key. */
export async function categoryId(
  t: ReportsBed,
  key: string,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<string> {
  const categories = await t.inA((ctx) => listCategories(ctx), workspace);
  const found = categories.find((category) => category.key === key);
  if (!found) throw new Error(`No start category ${key}`);
  return found.id;
}

export interface ReceiptItemInput {
  readonly categoryKey: string;
  readonly amountCents: number;
  readonly privateSharePct?: number;
  readonly recipient?: string;
}

export interface ReceiptInput {
  readonly receiptDate: string;
  readonly dueDate?: string | null;
  readonly isRecurring?: boolean;
  readonly servicePeriod?: { readonly start: string; readonly end: string };
  readonly paymentMethod?: 'bank' | 'cash' | 'private';
  readonly items: readonly ReceiptItemInput[];
}

const SHA = 'a'.repeat(64);

/** A finalized expense receipt, written as the receipts module would write it. */
export async function finalizedReceipt(
  t: ReportsBed,
  input: ReceiptInput,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<Receipt> {
  const categoryIds: string[] = [];
  for (const line of input.items)
    categoryIds.push(await categoryId(t, line.categoryKey, workspace));
  const id = uuidv7();
  const fileId = uuidv7();
  const gross = input.items.reduce((sum, line) => sum + line.amountCents, 0);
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
      direction: 'expense',
      number: 'R-118',
      receiptDate: input.receiptDate,
      contactId: null,
      counterpartyName: 'Papierhaus Nord GmbH',
      dueDate: input.dueDate ?? null,
      isRecurring: input.isRecurring ?? false,
      servicePeriodStart: input.servicePeriod?.start ?? null,
      servicePeriodEnd: input.servicePeriod?.end ?? null,
      paymentMethod: input.paymentMethod ?? 'bank',
      source: 'manual',
    });
    let position = 0;
    for (const line of input.items) {
      const pct = line.privateSharePct ?? 0;
      await ctx.db.insert(schema.receiptItems).values({
        workspaceId: ctx.workspaceId,
        receiptId: id,
        position: position + 1,
        categoryId: categoryIds[position] ?? null,
        amountCents: line.amountCents,
        privateSharePct: pct,
        privateCents: Math.round((line.amountCents * pct) / 100),
        details: line.recipient ? { recipient: line.recipient } : {},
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
        retainUntil: '2036-12-31',
      })
      .where(eq(schema.receipts.id, id));
  }, workspace);
  const receipt = await t.inA((ctx) => receipts.getReceipt(ctx, id), workspace);
  if (!receipt) throw new Error('receipt not found');
  return receipt;
}

export type Target =
  | { readonly type: 'invoice'; readonly id: string }
  | { readonly type: 'receipt'; readonly id: string }
  | { readonly type: 'category'; readonly id: string };

/**
 * Allocates (part of) a bank line as the allocation module does: the allocation row, then the
 * open amounts of the line and of the document. `recognizedOn` other than the booking day needs
 * a reason (R-ZUO-07), e.g. `ten_day_rule`.
 */
export async function allocate(
  t: ReportsBed,
  line: Pick<Transaction, 'id' | 'accountId' | 'amountCents' | 'bookingDate'>,
  target: Target,
  options: { amountCents?: number; recognizedOn?: string; reason?: string } = {},
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<string> {
  const amount = options.amountCents ?? line.amountCents;
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.allocations).values({
      id,
      workspaceId: ctx.workspaceId,
      transactionId: line.id,
      accountId: line.accountId,
      targetType: target.type,
      invoiceId: target.type === 'invoice' ? target.id : null,
      receiptId: target.type === 'receipt' ? target.id : null,
      categoryId: target.type === 'category' ? target.id : null,
      amountCents: amount,
      kind: target.type === 'category' ? 'direct' : 'payment',
      recognizedOn: options.recognizedOn ?? line.bookingDate,
      recognizedReason: options.reason ?? null,
      source: 'manual',
    });
    const current = await banking.getTransaction(ctx, line.id);
    if (!current) throw new Error('transaction not found');
    await banking.setAllocationState(ctx, line.id, current.openCents - Math.abs(amount));
    if (target.type === 'invoice') await invoices.applyPayment(ctx, target.id, Math.abs(amount));
    if (target.type === 'receipt') await receipts.applyPayment(ctx, target.id, Math.abs(amount));
  }, workspace);
  return id;
}

export async function readJson<T = unknown>(response: Response, status = 200): Promise<T> {
  const text = await response.text();
  if (response.status !== status) {
    throw new Error(`expected ${String(status)}, got ${String(response.status)}: ${text}`);
  }
  return JSON.parse(text) as T;
}

export async function errorOf(
  response: Response,
): Promise<{ status: number; code: string; details: unknown }> {
  const body = (await response.json()) as { error: { code: string; details?: unknown } };
  return { status: response.status, code: body.error.code, details: body.error.details };
}

export const eventsOfType = (t: ReportsBed, type: string, workspace?: TestWorkspace) =>
  t.inA(
    (ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.type, type))
        .orderBy(asc(schema.outboxEvents.occurredAt)),
    workspace,
  );

export async function auditOf(t: ReportsBed, entityType: string, entityId: string) {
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
