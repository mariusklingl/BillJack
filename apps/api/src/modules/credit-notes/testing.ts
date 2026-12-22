// Test harness of the corrections module: the kernel's testbed (real PostgreSQL) with this module
// mounted, a renderer that records its input and can be made to fail (R-NUM-02), and invented
// company and contact data. Invoices are created and paid through `invoices/public.ts`; the
// company profile, tax status and contacts are written straight into their tables, as other
// modules are reachable only through their `public.ts`. Used by `*.integration.test.ts` only.
import {
  invoiceSchema,
  type DocumentSnapshot,
  type Invoice,
  type InvoiceDraftContent,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { renderInvoicePdf } from '@billjack/pdf';
import { expect } from 'vitest';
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
import * as invoices from '../invoices/public.ts';
import type { CreditNotesDeps } from './deps.ts';
import { createCreditNotesModule } from './module.ts';

export interface RecordingRenderer {
  /** The next calls throw while this is set. */
  fail: boolean;
  /** Every document the renderer was given, in order. */
  readonly documents: DocumentSnapshot[];
}

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

export interface CorrectionsBed {
  readonly bed: Testbed;
  readonly renderer: RecordingRenderer;
  readonly deps: CreditNotesDeps;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/corrections`, e.g. `/cancel`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** Runs `fn` in a unit of work of workspace A (or the given one). */
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
}

export async function startCorrectionsBed(): Promise<CorrectionsBed> {
  const bed = await startTestbed();
  const renderer: RecordingRenderer = { fail: false, documents: [] };
  const deps: CreditNotesDeps = {
    renderPdf: async (document, layout, assets) => {
      renderer.documents.push(document);
      if (renderer.fail) throw new Error('renderer failed on purpose');
      return renderInvoicePdf(document, layout, assets);
    },
  };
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
    [createCreditNotesModule(deps)],
  );
  const sessionFor = (user: (typeof bed.users)['owner'], workspaceId = bed.workspaces.a.id) =>
    bed.signIn(user, { activeWorkspaceId: workspaceId });
  return {
    bed,
    renderer,
    deps,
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
        app.request(`/api/v1/corrections${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
  };
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

/** Company profile and a small-business status from 2027-01-01. */
export async function setUpCompany(t: CorrectionsBed, workspace: TestWorkspace): Promise<void> {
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
      validFrom: '2027-01-01',
      regime: 'small_business',
      isFoundingYear: false,
      incomeType: 'freelance',
      reason: 'Einrichtung',
    });
  }, workspace);
}

/** An invented customer with a billing address; returns its ID. */
export async function createCustomer(t: CorrectionsBed, workspace: TestWorkspace): Promise<string> {
  const id = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id,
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

export type Item = InvoiceDraftContent['items'][number];

export const item = (overrides: Partial<Item> = {}): Item => ({
  productId: null,
  name: 'Website-Pflege',
  description: null,
  quantityMilli: 3000,
  unit: 'Std.',
  unitPriceCents: 8500,
  discount: null,
  ...overrides,
});

/** A finalized invoice for `contactId` (default: 3 × 85,00 € = 255,00 €), dated 2027-03-01. */
export async function finalizedInvoice(
  t: CorrectionsBed,
  contactId: string,
  overrides: Partial<InvoiceDraftContent> = {},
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
        subject: 'Website-Pflege Februar',
        headerText: 'Guten Tag,\nwir berechnen:',
        footerText: 'Bitte überweise bis {{invoice.due_date}}.',
        items: [item()],
        totalDiscount: null,
        ...overrides,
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

/** A payment on the invoice, as the bank matching (3.1) will make it. */
export const pay = (t: CorrectionsBed, invoiceId: string, cents: number): Promise<Invoice> =>
  t.inA((ctx) => invoices.applyPayment(ctx, invoiceId, cents));

export const getInvoice = async (t: CorrectionsBed, id: string): Promise<Invoice> => {
  const invoice = await t.inA((ctx) => invoices.getInvoice(ctx, id));
  if (!invoice) throw new Error('invoice not found');
  return invoice;
};

export async function readInvoice(response: Response, status = 200): Promise<Invoice> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return invoiceSchema.parse(body);
}

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;
