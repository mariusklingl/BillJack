// Test harness of the search module and the activities: the kernel's testbed (real PostgreSQL)
// with the search and activities modules mounted, and invented data. Customers, products,
// receipts, bank lines and the company profile are written straight into their tables (the
// owning modules are not part of these tests); invoices and payments go through the `public.ts`
// of their modules. The events the owning modules would raise are raised here with the real
// payloads. The testbed's job workers know no search handler, so `deliver()` runs them itself,
// one event after the other, as the worker would. Used by `*.integration.test.ts` only.
import {
  bankingEvents,
  catalogEvents,
  contactEvents,
  receiptEvents,
  type Invoice,
  type InvoiceDraftContent,
  type Receipt,
  type Transaction,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { renderInvoicePdf } from '@billjack/pdf';
import { and, asc, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { composeApp } from '../../kernel/app-factory.ts';
import { createHandlerIndex } from '../../kernel/bootstrap.ts';
import { runAsSystem } from '../../kernel/ctx/unit-of-work.ts';
import { deliverEvent } from '../../kernel/events/dispatcher.ts';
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
import { activitiesModule, searchModule } from './module.ts';

/** What finalizing and cancelling an invoice need (a real PDF renderer). */
export type InvoiceDeps = NonNullable<Parameters<typeof invoices.finalizeDraft>[3]>;

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface SearchBed {
  readonly bed: Testbed;
  readonly deps: InvoiceDeps;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1`, e.g. `/search?q=abc`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** A unit of work of workspace A (or the given one). */
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
  /** Runs the search handlers for every event that was raised and not yet handled. */
  deliver(): Promise<number>;
  /** Sets the clock to a moment, so events get distinct times. */
  at(isoInstant: string): void;
}

const HANDLER_PREFIX = 'search.';

export async function startSearchBed(): Promise<SearchBed> {
  const bed = await startTestbed();
  const modules = [searchModule, activitiesModule] as const;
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
    modules,
  );
  const handlers = createHandlerIndex(modules);
  return {
    bed,
    deps: { renderPdf: (document, layout, assets) => renderInvoicePdf(document, layout, assets) },
    sessions: {
      owner: bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id }),
      member: bed.signIn(bed.users.member, { activeWorkspaceId: bed.workspaces.a.id }),
      readonly: bed.signIn(bed.users.readonly, { activeWorkspaceId: bed.workspaces.a.id }),
      ownerB: bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id }),
    },
    call: (method, path, options = {}) => {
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
    },
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
    deliver: async () => {
      const events = await runAsSystem(bed.runtime, 'test.deliver', (system) =>
        system.db
          .select()
          .from(schema.outboxEvents)
          .orderBy(asc(schema.outboxEvents.occurredAt), asc(schema.outboxEvents.id)),
      );
      let delivered = 0;
      for (const event of events) {
        for (const handler of handlers.forEvent(event.type, event.version)) {
          if (!handler.name.startsWith(HANDLER_PREFIX)) continue;
          const result = await deliverEvent(bed.runtime, handlers, {
            eventId: event.id,
            workspaceId: event.workspaceId,
            handler: handler.name,
          });
          if (result === 'delivered') delivered += 1;
        }
      }
      return delivered;
    },
    at: (isoInstant) => {
      bed.clock.set(isoInstant);
    },
  };
}

// ── reading answers and the database ────────────────────────────────────────────────────────

export async function readJson<T>(response: Response, status: number): Promise<T> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body as T;
}

export const errorOf = async (response: Response): Promise<{ code: string }> =>
  ((await response.json()) as { error: { code: string } }).error;

/** The SQLSTATE of a database error, wrapped by the ORM or not. */
export function sqlStateOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = current.cause;
  }
  return undefined;
}

/** The rows of the index of a workspace, without ids and times, in a fixed order. */
export async function indexRows(t: SearchBed, workspace: TestWorkspace) {
  const rows = await t.inA(
    (ctx) =>
      ctx.db
        .select()
        .from(schema.searchDocuments)
        .where(eq(schema.searchDocuments.workspaceId, ctx.workspaceId)),
    workspace,
  );
  return rows
    .map(({ id: _id, createdAt: _created, updatedAt: _updated, workspaceId: _ws, ...rest }) => rest)
    .sort((a, b) => `${a.entityType}${a.entityId}`.localeCompare(`${b.entityType}${b.entityId}`));
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

/** Company profile and a small-business status from 2026-01-01 – invoices can be finalized. */
export async function setUpCompany(t: SearchBed, workspace: TestWorkspace): Promise<void> {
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

/** An invented customer with a billing address; the event of its creation is raised. */
export async function createCustomer(
  t: SearchBed,
  workspace: TestWorkspace,
  name = 'Tischlerei Holzwerk GmbH',
): Promise<string> {
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id,
      workspaceId: ctx.workspaceId,
      number: null,
      kind: 'organization',
      roles: ['customer'],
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
    await ctx.emit(
      contactEvents.ContactCreated,
      { contactId: id, kind: 'organization', roles: ['customer'] },
      { entity: { type: 'contact', id }, summary: 'Kontakt angelegt' },
    );
  }, workspace);
  return id;
}

export const setContactArchived = (
  t: SearchBed,
  workspace: TestWorkspace,
  contactId: string,
  archived: boolean,
) =>
  t.inA(async (ctx) => {
    await ctx.db
      .update(schema.contacts)
      .set({ archivedAt: archived ? ctx.clock.now() : null })
      .where(eq(schema.contacts.id, contactId));
    const event = archived ? contactEvents.ContactArchived : contactEvents.ContactUnarchived;
    await ctx.emit(
      event,
      { contactId },
      { entity: { type: 'contact', id: contactId }, summary: 'Kontakt geändert' },
    );
  }, workspace);

export async function createProduct(
  t: SearchBed,
  workspace: TestWorkspace,
  name: string,
  number: string | null = null,
): Promise<string> {
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.products).values({
      id,
      workspaceId: ctx.workspaceId,
      number,
      kind: 'service',
      name,
      priceCents: 9000,
    });
    await ctx.emit(
      catalogEvents.ProductCreated,
      { productId: id, kind: 'service' },
      { entity: { type: 'product', id }, summary: 'Produkt angelegt' },
    );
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
  t: SearchBed,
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

const OWN_IBAN = 'DE89370400440532013000';

async function bankAccountId(t: SearchBed): Promise<string> {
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
  });
}

export interface LineInput {
  readonly amountCents: number;
  readonly reference?: string | null;
  readonly counterpartyName?: string | null;
  readonly counterpartyIban?: string | null;
}

/** A bank line as `bank.transaction_recorded` announces it (signed amount, open in full). */
export async function createLine(t: SearchBed, input: LineInput): Promise<Transaction> {
  const accountId = await bankAccountId(t);
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.transactions).values({
      id,
      workspaceId: ctx.workspaceId,
      accountId,
      importId: null,
      bookingDate: '2027-03-03',
      counterpartyName:
        input.counterpartyName === undefined ? 'Tischlerei Holzwerk GmbH' : input.counterpartyName,
      counterpartyIban: input.counterpartyIban ?? null,
      type: 'transfer',
      reference: input.reference ?? null,
      amountCents: input.amountCents,
      openCents: Math.abs(input.amountCents),
      state: 'open',
      searchText: '',
    });
    await ctx.emit(
      bankingEvents.TransactionRecorded,
      { transactionId: id, accountId, bookingDate: '2027-03-03', amountCents: input.amountCents },
      { entity: { type: 'transaction', id }, summary: 'Bewegung erfasst' },
    );
  });
  const line = await t.inA((ctx) => banking.getTransaction(ctx, id));
  if (!line) throw new Error('transaction not found');
  return line;
}

const SHA = 'a'.repeat(64);

/** A finalized receipt over `grossCents`, written as the receipts module would write it. */
export async function finalizedReceipt(
  t: SearchBed,
  input: { number: string; counterpartyName: string; grossCents: number; contactId?: string },
): Promise<Receipt> {
  const categories = await t.inA((ctx) => listCategories(ctx));
  const category = categories.find((entry) => entry.key === 'office_supplies');
  if (!category) throw new Error('No start category office_supplies');
  const id = uuidv7();
  const fileId = uuidv7();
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
      number: input.number,
      receiptDate: '2027-03-04',
      contactId: input.contactId ?? null,
      counterpartyName: input.counterpartyName,
      paymentMethod: 'bank',
      source: 'manual',
    });
    await ctx.db.insert(schema.receiptItems).values({
      workspaceId: ctx.workspaceId,
      receiptId: id,
      position: 1,
      categoryId: category.id,
      amountCents: input.grossCents,
      privateSharePct: 0,
      privateCents: 0,
    });
    await ctx.db
      .update(schema.receipts)
      .set({
        status: 'open',
        finalizedAt: ctx.clock.now(),
        grossCents: input.grossCents,
        openCents: input.grossCents,
        fileId,
        fileSha256: SHA,
        retainUntil: '2035-12-31',
      })
      .where(eq(schema.receipts.id, id));
    await ctx.emit(
      receiptEvents.ReceiptFinalized,
      {
        receiptId: id,
        direction: 'expense',
        contactId: input.contactId ?? null,
        receiptDate: '2027-03-04',
        dueDate: null,
        grossCents: input.grossCents,
        paymentMethod: 'bank',
        paidOn: null,
        sourceTransactionId: null,
        reverseCharge: 'none',
        fileId,
      },
      { entity: { type: 'receipt', id }, summary: 'Beleg festgeschrieben' },
    );
  });
  const receipt = await t.inA((ctx) => receipts.getReceipt(ctx, id));
  if (!receipt) throw new Error('receipt not found');
  return receipt;
}
