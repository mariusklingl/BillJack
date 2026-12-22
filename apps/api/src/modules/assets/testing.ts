// Test harness of the assets module: the kernel's testbed (real PostgreSQL) with this module
// mounted. Finalized receipts, bank lines and payment allocations are written straight into
// their tables (as the reports harness does), the open amounts follow through the public
// functions of banking and receipts; the database guards still check every row. Used by
// `*.integration.test.ts` only. Everything is invented.
import type { Invoice, Receipt, Transaction } from '@billjack/contracts';
import { renderAssetRegisterPdf, renderInvoicePdf } from '@billjack/pdf';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import { composeApp } from '../../kernel/app-factory.ts';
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
import * as invoices from '../invoices/public.ts';
import { listCategories } from '../categories/public.ts';
import * as receipts from '../receipts/public.ts';
import { createAssetsModule } from './module.ts';
import type { AssetsDeps } from './routes.ts';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface AssetsBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/assets`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** A unit of work of workspace A (or the given one). */
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
}

export async function startAssetsBed(
  deps: AssetsDeps = { renderPdf: renderAssetRegisterPdf },
): Promise<AssetsBed> {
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
    [createAssetsModule(deps)],
  );
  const call = (method: string, path: string, options: CallOptions = {}) => {
    const headers: Record<string, string> = {};
    if (options.session) headers[TEST_SESSION_HEADER] = options.session;
    if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
    let body: string | undefined;
    if (options.body !== undefined && method !== 'GET') {
      body = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }
    return Promise.resolve(
      app.request(`/api/v1/assets${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body }),
      }),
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
    call,
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
  };
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

export const OWN_IBAN = 'DE89370400440532013000';

/** The ID of a start category by its stable key. */
export async function categoryId(
  t: AssetsBed,
  key: string,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<string> {
  const categories = await t.inA((ctx) => listCategories(ctx), workspace);
  const found = categories.find((category) => category.key === key);
  if (!found) throw new Error(`No start category ${key}`);
  return found.id;
}

export interface ReceiptInput {
  readonly receiptDate: string;
  readonly categoryKey: string;
  readonly amountCents: number;
  readonly statedTaxCents?: number | null;
  readonly privateSharePct?: number;
  readonly description?: string;
  /** false: left a draft. */
  readonly finalized?: boolean;
}

const SHA = 'b'.repeat(64);

/** An expense receipt with one item, written as the receipts module would write it. */
export async function expenseReceipt(
  t: AssetsBed,
  input: ReceiptInput,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<{ receipt: Receipt; itemId: string }> {
  const category = await categoryId(t, input.categoryKey, workspace);
  const id = uuidv7();
  const fileId = uuidv7();
  const pct = input.privateSharePct ?? 0;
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
      number: 'R-204',
      receiptDate: input.receiptDate,
      contactId: null,
      counterpartyName: 'Technikhaus Nord GmbH',
      dueDate: null,
      isRecurring: false,
      paymentMethod: 'bank',
      source: 'manual',
    });
    await ctx.db.insert(schema.receiptItems).values({
      workspaceId: ctx.workspaceId,
      receiptId: id,
      position: 1,
      categoryId: category,
      amountCents: input.amountCents,
      description: input.description ?? 'Notebook 14 Zoll',
      privateSharePct: pct,
      privateCents: Math.round((input.amountCents * pct) / 100),
      statedTaxRateBp:
        input.statedTaxCents === undefined || input.statedTaxCents === null ? null : 1900,
      statedTaxCents: input.statedTaxCents ?? null,
      details: {},
    });
    if (input.finalized === false) return;
    await ctx.db
      .update(schema.receipts)
      .set({
        status: 'open',
        finalizedAt: ctx.clock.now(),
        grossCents: input.amountCents,
        openCents: input.amountCents,
        fileId,
        fileSha256: SHA,
        retainUntil: '2036-12-31',
      })
      .where(eq(schema.receipts.id, id));
  }, workspace);
  const receipt = await t.inA((ctx) => receipts.getReceipt(ctx, id), workspace);
  const item = receipt?.items[0];
  if (!receipt || !item) throw new Error('receipt not found');
  return { receipt, itemId: item.id };
}

async function bankAccount(t: AssetsBed, workspace: TestWorkspace): Promise<string> {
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

/** Pays a receipt in full by a bank line of `bookingDate` (allocation of kind `payment`). */
export async function payReceipt(
  t: AssetsBed,
  receipt: Receipt,
  bookingDate: string,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<Transaction> {
  const account = await bankAccount(t, workspace);
  const lineId = uuidv7();
  const amount = -receipt.grossCents;
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.transactions).values({
      id: lineId,
      workspaceId: ctx.workspaceId,
      accountId: account,
      importId: null,
      bookingDate,
      valueDate: null,
      counterpartyName: 'Technikhaus Nord GmbH',
      counterpartyIban: null,
      type: 'transfer',
      reference: null,
      amountCents: amount,
      openCents: Math.abs(amount),
      state: 'open',
      searchText: '',
    });
    await ctx.db.insert(schema.allocations).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      transactionId: lineId,
      accountId: account,
      targetType: 'receipt',
      invoiceId: null,
      receiptId: receipt.id,
      categoryId: null,
      amountCents: amount,
      kind: 'payment',
      recognizedOn: bookingDate,
      recognizedReason: null,
      source: 'manual',
    });
    await banking.setAllocationState(ctx, lineId, 0);
    await receipts.applyPayment(ctx, receipt.id, Math.abs(amount));
  }, workspace);
  const line = await t.inA((ctx) => banking.getTransaction(ctx, lineId), workspace);
  if (!line) throw new Error('transaction not found');
  return line;
}

/** Closes a year as the year-end does it, without a snapshot (the guards only need the lock). */
export async function lockYear(
  t: AssetsBed,
  year: number,
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<void> {
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.periodLocks).values({ workspaceId: ctx.workspaceId, taxYear: year });
  }, workspace);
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

/** Counts that a reading request must leave unchanged. */
export async function writeCounts(t: AssetsBed): Promise<Record<string, number>> {
  return t.inA(async (ctx) => {
    const count = async (table: typeof schema.outboxEvents | typeof schema.allocations) =>
      (await ctx.db.select().from(table)).length;
    return {
      events: await count(schema.outboxEvents),
      allocations: await count(schema.allocations),
      assets: (await ctx.db.select().from(schema.fixedAssets)).length,
      bookings: (await ctx.db.select().from(schema.fixedAssetBookings)).length,
    };
  });
}

// ── invoices (an asset sold with an invoice, R-EUR-03) ───────────────────────────────────────

type InvoiceDeps = NonNullable<Parameters<typeof invoices.finalizeDraft>[3]>;
const invoiceDeps: InvoiceDeps = {
  renderPdf: (document, layout, assets) => renderInvoicePdf(document, layout, assets),
};

/** Company profile, a small-business status from 2025-01-01 and an invented customer. */
export async function setUpSelling(t: AssetsBed): Promise<string> {
  const customer = uuidv7();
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
    await ctx.db.insert(schema.contacts).values({
      id: customer,
      workspaceId: ctx.workspaceId,
      number: null,
      kind: 'organization',
      roles: ['customer'],
      organizationName: 'Tischlerei Holzwerk GmbH',
      isBusiness: true,
      displayName: 'Tischlerei Holzwerk GmbH',
    });
    await ctx.db.insert(schema.contactAddresses).values({
      workspaceId: ctx.workspaceId,
      contactId: customer,
      street: 'Werftstraße 8',
      zip: '24143',
      city: 'Kiel',
      country: 'DE',
      isBilling: true,
    });
  });
  return customer;
}

/** A finalized invoice over `grossCents` (one item). */
export async function finalizedInvoice(
  t: AssetsBed,
  contactId: string,
  grossCents: number,
  invoiceDate: string,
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
        subject: 'Gebrauchtes Notebook',
        headerText: 'Guten Tag,\nwir berechnen:',
        footerText: 'Vielen Dank.',
        items: [
          {
            productId: null,
            name: 'Notebook 14 Zoll, gebraucht',
            description: null,
            quantityMilli: 1000,
            unit: 'Stk.',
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
      invoiceDeps,
    );
  });
}

/**
 * A bank line of `bookingDate` allocated to an invoice (payment) or to a receipt (`refund`:
 * money coming back on an expense), as the allocation module writes it.
 */
export async function allocatedLine(
  t: AssetsBed,
  input: {
    readonly target: { readonly type: 'invoice' | 'receipt'; readonly id: string };
    readonly amountCents: number;
    readonly bookingDate: string;
    readonly kind: 'payment' | 'refund';
  },
): Promise<void> {
  const account = await bankAccount(t, t.bed.workspaces.a);
  const lineId = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.transactions).values({
      id: lineId,
      workspaceId: ctx.workspaceId,
      accountId: account,
      importId: null,
      bookingDate: input.bookingDate,
      valueDate: null,
      counterpartyName: 'Tischlerei Holzwerk GmbH',
      counterpartyIban: null,
      type: 'transfer',
      reference: null,
      amountCents: input.amountCents,
      openCents: Math.abs(input.amountCents),
      state: 'open',
      searchText: '',
    });
    await ctx.db.insert(schema.allocations).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      transactionId: lineId,
      accountId: account,
      targetType: input.target.type,
      invoiceId: input.target.type === 'invoice' ? input.target.id : null,
      receiptId: input.target.type === 'receipt' ? input.target.id : null,
      categoryId: null,
      amountCents: input.amountCents,
      kind: input.kind,
      recognizedOn: input.bookingDate,
      recognizedReason: null,
      source: 'manual',
    });
    await banking.setAllocationState(ctx, lineId, 0);
    if (input.kind === 'payment' && input.target.type === 'invoice') {
      await invoices.applyPayment(ctx, input.target.id, Math.abs(input.amountCents));
    }
  });
}
