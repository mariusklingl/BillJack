// Test harness of the invoices module: the kernel's testbed (real PostgreSQL) with this module
// mounted, a renderer that records its input and can be made to fail (R-NUM-02), and invented
// company and contact data. Other modules are reachable only through their `public.ts`, so the
// company profile, tax status and contacts are written straight into their tables here.
// Used by `*.integration.test.ts` only.
import {
  invoiceSchema,
  type DocumentSnapshot,
  type Invoice,
  type InvoiceDraftContent,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { renderInvoicePdf } from '@billjack/pdf';
import { and, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { composeApp } from '../../kernel/app-factory.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
  type TestUser,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { createInvoicesModule } from './module.ts';
import { applyPayment } from './public.ts';

export interface RecordingRenderer {
  /** The next calls throw while this is set. */
  fail: boolean;
  /** Every document the renderer was given, in order. */
  readonly documents: DocumentSnapshot[];
  /** R-PAY-01: the GiroCode payload given with each document (`null`: none), in the same order. */
  readonly paymentCodes: Array<string | null>;
}

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

export interface InvoicesBed {
  readonly bed: Testbed;
  readonly renderer: RecordingRenderer;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/invoices`, e.g. `/summary`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
}

export async function startInvoicesBed(): Promise<InvoicesBed> {
  const bed = await startTestbed();
  const renderer: RecordingRenderer = { fail: false, documents: [], paymentCodes: [] };
  const invoicesModule = createInvoicesModule({
    renderPdf: async (document, layout, assets) => {
      renderer.documents.push(document);
      renderer.paymentCodes.push(assets?.paymentCode?.payload ?? null);
      if (renderer.fail) throw new Error('renderer failed on purpose');
      return renderInvoicePdf(document, layout, assets);
    },
  });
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
    [invoicesModule],
  );
  const sessionFor = (user: TestUser, workspaceId = bed.workspaces.a.id): string =>
    bed.signIn(user, { activeWorkspaceId: workspaceId });
  return {
    bed,
    renderer,
    sessions: {
      owner: sessionFor(bed.users.owner),
      member: sessionFor(bed.users.member),
      readonly: sessionFor(bed.users.readonly),
      ownerB: sessionFor(bed.users.ownerB, bed.workspaces.b.id),
    },
    call: (method, path, options = {}) => {
      const headers: Record<string, string> = { ...options.headers };
      if (options.session) headers[TEST_SESSION_HEADER] = options.session;
      if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | undefined;
      if (options.body !== undefined && method !== 'GET') {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1/invoices${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
  };
}

// ── invented data, written straight into the tables of settings and contacts ────────────────

export const COMPANY = {
  name: 'Nordlicht Webstudio',
  nameAddition: 'Webdesign · Pflege · Hosting',
  owner: 'Jana Petersen',
  street: 'Musterweg 12',
  zip: '24103',
  city: 'Kiel',
  country: 'DE',
  email: 'hallo@billjack.example',
  taxNumber: '12/345/67890',
  defaultPaymentTermDays: 14,
};

export type CompanyChange = Partial<typeof schema.companyProfile.$inferInsert>;

/** Company profile (as `COMPANY`, changed by `change`). */
export async function setCompany(
  t: InvoicesBed,
  workspace: TestWorkspace,
  change: CompanyChange = {},
): Promise<void> {
  await t.bed.inWorkspace(workspace, async (ctx) => {
    const values = { ...COMPANY, ...change, workspaceId: ctx.workspaceId };
    await ctx.db
      .insert(schema.companyProfile)
      .values(values)
      .onConflictDoUpdate({ target: schema.companyProfile.workspaceId, set: values });
  });
}

export interface BankSpec {
  readonly iban: string;
  readonly bic?: string | null;
  readonly holder?: string;
}

/** R-PAY-01: the bank account printed on documents (invented; `null`: none is printed). */
export async function setBank(
  t: InvoicesBed,
  workspace: TestWorkspace,
  bank: BankSpec | null,
): Promise<void> {
  await t.bed.inWorkspace(workspace, async (ctx) => {
    await ctx.db
      .update(schema.companyBankDetails)
      .set({ showOnDocuments: false })
      .where(eq(schema.companyBankDetails.workspaceId, ctx.workspaceId));
    if (bank === null) return;
    await ctx.db.insert(schema.companyBankDetails).values({
      workspaceId: ctx.workspaceId,
      bankName: 'Beispielbank Kiel',
      iban: bank.iban,
      bic: bank.bic ?? null,
      holder: bank.holder ?? COMPANY.owner,
      showOnDocuments: true,
    });
  });
}

/** R-PAY-01: the default of the GiroCode switch in the letterhead settings. */
export async function setPaymentCodeDefault(
  t: InvoicesBed,
  workspace: TestWorkspace,
  paymentCode: boolean,
): Promise<void> {
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db
      .insert(schema.layoutSettings)
      .values({ workspaceId: ctx.workspaceId, paymentCode })
      .onConflictDoUpdate({ target: schema.layoutSettings.workspaceId, set: { paymentCode } }),
  );
}

export interface TaxStatusEntry {
  readonly validFrom: string;
  readonly regime?: 'small_business' | 'standard';
  readonly isFoundingYear?: boolean;
  readonly incomeType?: 'freelance' | 'trade';
}

/** Adds a tax status entry; returns its ID. */
export async function addTaxStatus(
  t: InvoicesBed,
  workspace: TestWorkspace,
  entry: TaxStatusEntry,
): Promise<string> {
  const id = uuidv7();
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db.insert(schema.taxStatusPeriods).values({
      id,
      workspaceId: ctx.workspaceId,
      validFrom: entry.validFrom,
      regime: entry.regime ?? 'small_business',
      isFoundingYear: entry.isFoundingYear ?? false,
      incomeType: entry.incomeType ?? 'freelance',
      reason: 'Einrichtung',
    }),
  );
  return id;
}

/** Company profile and a small-business status from 2027-01-01. */
export async function setUpCompany(
  t: InvoicesBed,
  workspace: TestWorkspace,
  options: { isFoundingYear?: boolean; name?: string } = {},
): Promise<string> {
  await setCompany(t, workspace, options.name ? { name: options.name } : {});
  return addTaxStatus(t, workspace, {
    validFrom: '2027-01-01',
    ...(options.isFoundingYear === undefined ? {} : { isFoundingYear: options.isFoundingYear }),
  });
}

export interface ContactSpec {
  readonly kind: 'organization' | 'person';
  readonly number: string | null;
  readonly organizationName?: string;
  readonly salutation?: 'mr' | 'ms';
  readonly firstName?: string;
  readonly lastName?: string;
  readonly parentOrganizationId?: string;
  readonly isBusiness: boolean;
  readonly vatId?: string;
  readonly address: { street: string; zip: string; city: string; country: string } | null;
  readonly billingEmail: string | null;
}

export interface TestContact {
  readonly id: string;
  readonly number: string | null;
}

export const organization = (overrides: Partial<ContactSpec> = {}): ContactSpec => ({
  kind: 'organization',
  number: null,
  organizationName: 'Tischlerei Holzwerk GmbH',
  isBusiness: true,
  address: { street: 'Werftstraße 8', zip: '24143', city: 'Kiel', country: 'DE' },
  billingEmail: 'buchhaltung@holzwerk.example',
  ...overrides,
});

export const person = (overrides: Partial<ContactSpec> = {}): ContactSpec => ({
  kind: 'person',
  number: null,
  salutation: 'mr',
  firstName: 'Henrik',
  lastName: 'Madsen',
  isBusiness: true,
  address: null,
  billingEmail: null,
  ...overrides,
});

const displayNameOf = (spec: ContactSpec): string =>
  spec.kind === 'organization'
    ? (spec.organizationName ?? '')
    : [spec.firstName, spec.lastName].filter(Boolean).join(' ');

export async function createContact(
  t: InvoicesBed,
  workspace: TestWorkspace,
  spec: ContactSpec,
): Promise<TestContact> {
  const id = uuidv7();
  await t.bed.inWorkspace(workspace, async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id,
      workspaceId: ctx.workspaceId,
      number: spec.number,
      kind: spec.kind,
      roles: ['customer'],
      salutation: spec.salutation ?? null,
      firstName: spec.firstName ?? null,
      lastName: spec.lastName ?? null,
      organizationName: spec.organizationName ?? null,
      parentOrganizationId: spec.parentOrganizationId ?? null,
      isBusiness: spec.isBusiness,
      vatId: spec.vatId ?? null,
      displayName: displayNameOf(spec),
    });
    if (spec.address) {
      await ctx.db.insert(schema.contactAddresses).values({
        workspaceId: ctx.workspaceId,
        contactId: id,
        ...spec.address,
        isBilling: true,
      });
    }
    if (spec.billingEmail) {
      await ctx.db.insert(schema.contactChannels).values({
        workspaceId: ctx.workspaceId,
        contactId: id,
        kind: 'email',
        value: spec.billingEmail,
        isBillingEmail: true,
      });
    }
  });
  return { id, number: spec.number };
}

/** Renames an organization (to show that finalized invoices do not follow). */
export async function renameOrganization(
  t: InvoicesBed,
  workspace: TestWorkspace,
  id: string,
  name: string,
): Promise<void> {
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db
      .update(schema.contacts)
      .set({ organizationName: name, displayName: name })
      .where(eq(schema.contacts.id, id)),
  );
}

export const item = (
  overrides: Partial<InvoiceDraftContent['items'][number]> = {},
): InvoiceDraftContent['items'][number] => ({
  productId: null,
  name: 'Website-Pflege',
  description: null,
  quantityMilli: 3000,
  unit: 'Std.',
  unitPriceCents: 8500,
  discount: null,
  ...overrides,
});

/** The content of a draft, ready to finalize once `contactId` and `recipient` come from a contact. */
export function contentOf(invoice: Invoice): InvoiceDraftContent {
  return {
    contactId: invoice.contactId,
    recipient: invoice.recipient,
    placeOfSupply: invoice.placeOfSupply,
    invoiceDate: invoice.invoiceDate,
    serviceDate: invoice.serviceDate,
    servicePeriodStart: invoice.servicePeriodStart,
    servicePeriodEnd: invoice.servicePeriodEnd,
    paymentTermDays: invoice.paymentTermDays,
    reference: invoice.reference,
    subject: invoice.subject,
    headerText: invoice.headerText,
    footerText: invoice.footerText,
    items: invoice.items.map((line) => ({
      productId: line.productId,
      name: line.name,
      description: line.description,
      quantityMilli: line.quantityMilli,
      unit: line.unit,
      unitPriceCents: line.unitPriceCents,
      discount: line.discount,
    })),
    totalDiscount: invoice.totalDiscount,
  };
}

export async function readInvoice(response: Response, status = 200): Promise<Invoice> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return invoiceSchema.parse(body);
}

/** A draft for `contactId` with one item and a service day – complete for finalizing. */
export async function readyDraft(
  t: InvoicesBed,
  session: string,
  contactId: string,
  overrides: Partial<InvoiceDraftContent> = {},
): Promise<Invoice> {
  const draft = await readInvoice(await t.call('POST', '', { session, body: { contactId } }), 201);
  return readInvoice(
    await t.call('PUT', `/${draft.id}`, {
      session,
      body: {
        revision: draft.revision,
        content: {
          ...contentOf(draft),
          subject: 'Website-Pflege',
          serviceDate: draft.invoiceDate,
          items: [item()],
          ...overrides,
        },
      },
    }),
  );
}

export async function finalize(
  t: InvoicesBed,
  session: string,
  invoice: Invoice,
  acknowledge?: {
    thresholdExceeded?: boolean;
    dateBeforeLastReason?: string | null;
    priorYearOverLimit?: boolean;
  },
  headers?: Record<string, string>,
): Promise<Response> {
  return t.call('POST', `/${invoice.id}/finalize`, {
    session,
    body: {
      revision: invoice.revision,
      ...(acknowledge
        ? {
            acknowledge: {
              thresholdExceeded: acknowledge.thresholdExceeded ?? false,
              dateBeforeLastReason: acknowledge.dateBeforeLastReason ?? null,
              ...(acknowledge.priorYearOverLimit === undefined
                ? {}
                : { priorYearOverLimit: acknowledge.priorYearOverLimit }),
            },
          }
        : {}),
    },
    ...(headers ? { headers } : {}),
  });
}

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;

/**
 * A payment of an invoice as the allocation module books it: a bank line of `bookingDate`, the
 * allocation (recognized on that day, R-KU-06 counts it in that year) and the lower open amount.
 */
export async function payInvoice(
  t: InvoicesBed,
  workspace: TestWorkspace,
  invoiceId: string,
  amountCents: number,
  bookingDate: string,
): Promise<void> {
  await t.bed.inWorkspace(workspace, async (ctx) => {
    const [account] = await ctx.db
      .select({ id: schema.paymentAccounts.id })
      .from(schema.paymentAccounts)
      .where(
        and(
          eq(schema.paymentAccounts.workspaceId, ctx.workspaceId),
          eq(schema.paymentAccounts.kind, 'bank'),
        ),
      )
      .limit(1);
    const accountId = account?.id ?? uuidv7();
    if (!account) {
      await ctx.db.insert(schema.paymentAccounts).values({
        id: accountId,
        workspaceId: ctx.workspaceId,
        name: 'Geschäftskonto',
        kind: 'bank',
        iban: 'DE89370400440532013000',
      });
    }
    const transactionId = uuidv7();
    await ctx.db.insert(schema.transactions).values({
      id: transactionId,
      workspaceId: ctx.workspaceId,
      accountId,
      importId: null,
      bookingDate,
      valueDate: null,
      counterpartyName: 'Tischlerei Holzwerk GmbH',
      counterpartyIban: null,
      type: 'transfer',
      reference: null,
      amountCents,
      openCents: 0,
      state: 'allocated',
      searchText: '',
    });
    await ctx.db.insert(schema.allocations).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      transactionId,
      accountId,
      targetType: 'invoice',
      invoiceId,
      receiptId: null,
      categoryId: null,
      amountCents,
      kind: 'payment',
      recognizedOn: bookingDate,
      recognizedReason: null,
      source: 'manual',
    });
    await applyPayment(ctx, invoiceId, amountCents);
  });
}
