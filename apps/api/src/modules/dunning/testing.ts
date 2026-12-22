// Test harness of dunning: the kernel's testbed (real PostgreSQL) with this module mounted, a
// renderer that records its input and can be made to fail, and invented data. Company, tax status
// and contacts are written straight into their tables; invoices come from the invoices module's
// public.ts (`createDraft`, `finalizeDraft`). Used by `*.integration.test.ts` only.
import type { Invoice } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { renderDunningPdf, type DunningPdfInput } from '@billjack/pdf';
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
import { createDraft, finalizeDraft } from '../invoices/public.ts';
import { createDunningModule } from './module.ts';

export interface RecordingRenderer {
  fail: boolean;
  readonly inputs: DunningPdfInput[];
  readonly codes: Array<string | null>;
}

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface DunningBed {
  readonly bed: Testbed;
  readonly renderer: RecordingRenderer;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/dunning`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
}

export async function startDunningBed(): Promise<DunningBed> {
  const bed = await startTestbed();
  const renderer: RecordingRenderer = { fail: false, inputs: [], codes: [] };
  const module = createDunningModule({
    renderPdf: async (input, layout, assets) => {
      renderer.inputs.push(input);
      renderer.codes.push(assets?.paymentCode?.payload ?? null);
      if (renderer.fail) throw new Error('renderer failed on purpose');
      return renderDunningPdf(input, layout, assets);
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
      rateLimits: {
        ip: { limit: 100_000, windowSeconds: 60 },
        session: { limit: 100_000, windowSeconds: 60 },
      },
    },
    [module],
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
      const headers: Record<string, string> = {};
      if (options.session) headers[TEST_SESSION_HEADER] = options.session;
      if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | undefined;
      if (options.body !== undefined && method !== 'GET') {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1/dunning${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
  };
}

/** Company profile and a small-business status from 2027-01-01. */
export async function setUpCompany(t: DunningBed, workspace: TestWorkspace): Promise<void> {
  await t.bed.inWorkspace(workspace, async (ctx) => {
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
      workspaceId: ctx.workspaceId,
      validFrom: '2027-01-01',
      regime: 'small_business',
      isFoundingYear: false,
      incomeType: 'freelance',
      reason: 'Einrichtung',
    });
  });
}

/** An organization with a billing address; returns its ID. */
export async function createContact(
  t: DunningBed,
  workspace: TestWorkspace,
  name = 'Tischlerei Holzwerk GmbH',
): Promise<string> {
  const id = uuidv7();
  await t.bed.inWorkspace(workspace, async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id,
      workspaceId: ctx.workspaceId,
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
  });
  return id;
}

/** A finalized invoice of 14 days' term over `cents` (one item), dated `invoiceDate`. */
export async function finalizedInvoice(
  t: DunningBed,
  workspace: TestWorkspace,
  contactId: string,
  invoiceDate: string,
  cents = 25_500,
  subject = 'Website-Pflege',
): Promise<Invoice> {
  return t.bed.inWorkspace(workspace, async (ctx) => {
    const draft = await createDraft(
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
        subject,
        headerText: 'Guten Tag,',
        footerText: 'Vielen Dank.',
        items: [
          {
            productId: null,
            name: subject,
            description: null,
            quantityMilli: 1000,
            unit: 'Std.',
            unitPriceCents: cents,
            discount: null,
          },
        ],
        totalDiscount: null,
      },
      'blank',
    );
    return finalizeDraft(ctx, draft.id, {
      revision: draft.revision,
      acknowledge: { thresholdExceeded: false, dateBeforeLastReason: 'Nachtrag im Test' },
    });
  });
}

export async function readJson<T>(
  response: Response,
  status: number,
  parse: (value: unknown) => T,
): Promise<T> {
  const json: unknown = await response.json();
  if (response.status !== status) {
    throw new Error(
      `expected ${String(status)}, got ${String(response.status)}: ${JSON.stringify(json)}`,
    );
  }
  return parse(json);
}

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;
