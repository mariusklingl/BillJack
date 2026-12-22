// Test harness of the export: the kernel's testbed (real PostgreSQL, real job queue) with ALL real
// modules mounted and the export module added, so the archive is built from what every module
// announces. The reports module gets the renderer pair and the "verified" schema of the tests.
// Data is made through the routes of the real modules and plain inserts (invented customer,
// company, invoices, bank lines). Used by `*.integration.test.ts` only.
import { invoiceSchema, type Invoice, type InvoiceDraftContent } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { euerSchemaFor } from '@billjack/domain';
import { renderEuerPdf } from '@billjack/pdf';
import { composeApp } from './kernel/app-factory.ts';
import { exportSourcesOf, type Ctx, type ExportSource } from './kernel/index.ts';
import { startJobWorkers } from './kernel/jobs/runner.ts';
import { TEST_SESSION_HEADER } from './kernel/testing/test-sessions.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type TestUser,
  type Testbed,
} from './kernel/testing/testbed.ts';
import { createExportModule } from './modules/export/module.ts';
import { modules } from './modules/index.ts';
import { createReportsModule } from './modules/reports/module.ts';

type ReportsDeps = NonNullable<Parameters<typeof createReportsModule>[0]>;

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
  /** A multipart body (file uploads). */
  readonly form?: FormData;
}

export interface ExportBed {
  readonly bed: Testbed;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/export`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** `path` below `/api/v1`. */
  request(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** Runs the queued jobs (and events) until nothing is left. */
  settle(): Promise<void>;
  /** Another session of the same user (or of another one). */
  sessionOf(user: TestUser, workspaceId?: string): string;
  inA<T>(fn: (ctx: Ctx) => Promise<T>): Promise<T>;
}

export interface ExportBedOptions {
  readonly reports?: ReportsDeps;
  /** Sources added to the real ones (a test makes one that fails). */
  readonly extraSources?: readonly ExportSource[];
}

/** The schema of every year marked as compared with the official form – only in tests. */
const verifiedSchemaFor: ReportsDeps['schemaFor'] = (year) => {
  const result = euerSchemaFor(year);
  return { ...result, schema: { ...result.schema, verified: true } };
};

export async function startExportBed(options: ExportBedOptions = {}): Promise<ExportBed> {
  const bed = await startTestbed();
  const reportsModule = createReportsModule(
    options.reports ?? { renderPdf: renderEuerPdf, schemaFor: verifiedSchemaFor },
  );
  const mounted = [
    ...modules.filter((module) => module.name !== 'reports' && module.name !== 'export'),
    reportsModule,
  ];
  const sources = [...exportSourcesOf(mounted), ...(options.extraSources ?? [])];
  const exportModule = createExportModule(() => sources);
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
        token: { limit: 100_000, windowSeconds: 60 },
      },
    },
    [...mounted, exportModule],
  );
  await startJobWorkers(
    bed.runtime,
    bed.queue,
    exportModule.jobs ?? [],
    bed.handlers,
    TEST_JOB_SETTINGS,
  );

  const request: ExportBed['request'] = (method, path, options = {}) => {
    const headers: Record<string, string> = {};
    if (options.session) headers[TEST_SESSION_HEADER] = options.session;
    if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
    let body: string | FormData | undefined;
    if (options.form !== undefined && method !== 'GET') {
      body = options.form;
    } else if (options.body !== undefined && method !== 'GET') {
      body = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }
    return Promise.resolve(
      app.request(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body }) }),
    );
  };
  const sessionOf = (user: TestUser, workspaceId?: string): string =>
    bed.signIn(user, { activeWorkspaceId: workspaceId ?? bed.workspaces.a.id });
  return {
    bed,
    sessions: {
      owner: sessionOf(bed.users.owner),
      member: sessionOf(bed.users.member),
      readonly: sessionOf(bed.users.readonly),
      ownerB: sessionOf(bed.users.ownerB, bed.workspaces.b.id),
    },
    call: (method, path, options) => request(method, `/export${path}`, options),
    request,
    settle: () => bed.settle(),
    sessionOf,
    inA: (fn) => bed.inWorkspace(bed.workspaces.a, fn),
  };
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

const OWN_IBAN = 'DE89370400440532013000';

/** Company profile and a small-business status from 2025-01-01. */
export async function setUpCompany(t: ExportBed): Promise<void> {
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
  });
}

/** An invented customer with a billing address. */
export async function createCustomer(t: ExportBed): Promise<string> {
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
  });
  return id;
}

/** A finalized invoice over `grossCents` (one item), made through the routes. */
export async function finalizedInvoice(
  t: ExportBed,
  contactId: string,
  grossCents: number,
  invoiceDate: string,
): Promise<Invoice> {
  const content: InvoiceDraftContent = {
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
  };
  const created = await t.request('POST', '/invoices', {
    session: t.sessions.owner,
    body: { contactId },
  });
  if (created.status !== 201) throw new Error(`draft failed: ${await created.text()}`);
  const first = invoiceSchema.parse(await created.json());
  const saved = await t.request('PUT', `/invoices/${first.id}`, {
    session: t.sessions.owner,
    body: { revision: first.revision, content },
  });
  if (saved.status !== 200) throw new Error(`save failed: ${await saved.text()}`);
  const made = invoiceSchema.parse(await saved.json());
  const done = await t.request('POST', `/invoices/${made.id}/finalize`, {
    session: t.sessions.owner,
    body: {
      revision: made.revision,
      acknowledge: { thresholdExceeded: true, dateBeforeLastReason: 'Nachtrag' },
    },
  });
  if (done.status !== 200) throw new Error(`finalize failed: ${await done.text()}`);
  return invoiceSchema.parse(await done.json());
}

/** A bank line as an import would make it (signed amount, open in full). */
export async function createLine(
  t: ExportBed,
  input: { amountCents: number; bookingDate: string },
): Promise<string> {
  const id = uuidv7();
  await t.inA(async (ctx) => {
    const accountId = uuidv7();
    await ctx.db.insert(schema.paymentAccounts).values({
      id: accountId,
      workspaceId: ctx.workspaceId,
      name: `Geschäftskonto ${id.slice(-6)}`,
      kind: 'bank',
      iban: OWN_IBAN,
    });
    await ctx.db.insert(schema.transactions).values({
      id,
      workspaceId: ctx.workspaceId,
      accountId,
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
  });
  return id;
}
