// Test harness of the offers module: the kernel's testbed (real PostgreSQL) with this module
// mounted, a renderer that records its input and can be made to fail, and invented company and
// contact data. Other modules are reachable only through their `public.ts`, so the company profile,
// tax status and contacts are written straight into their tables here.
// Used by `*.integration.test.ts` only.
import { offerSchema, type Offer, type OfferDraftContent } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { renderOfferPdf, type OfferPdfInput } from '@billjack/pdf';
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
import { createOffersModule } from './module.ts';

export interface RecordingRenderer {
  /** The next calls throw while this is set. */
  fail: boolean;
  /** Every input the renderer was given, in order. */
  readonly inputs: OfferPdfInput[];
}

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface OffersBed {
  readonly bed: Testbed;
  readonly renderer: RecordingRenderer;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/offers`, e.g. `/summary`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
}

export async function startOffersBed(): Promise<OffersBed> {
  const bed = await startTestbed();
  const renderer: RecordingRenderer = { fail: false, inputs: [] };
  const offersModule = createOffersModule({
    renderPdf: async (input, layout, assets) => {
      renderer.inputs.push(input);
      if (renderer.fail) throw new Error('renderer failed on purpose');
      return renderOfferPdf(input, layout, assets);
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
    [offersModule],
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
        app.request(`/api/v1/offers${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
  };
}

// ── invented data ───────────────────────────────────────────────────────────────────────────

/** Company profile and a small-business status from 2027-01-01. */
export async function setUpCompany(t: OffersBed, workspace: TestWorkspace): Promise<void> {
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

/** An organization with a billing address and a billing e-mail; returns its ID. */
export async function createContact(
  t: OffersBed,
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
    await ctx.db.insert(schema.contactChannels).values({
      workspaceId: ctx.workspaceId,
      contactId: id,
      kind: 'email',
      value: 'buchhaltung@holzwerk.example',
      isBillingEmail: true,
    });
  });
  return id;
}

export const item = (
  overrides: Partial<OfferDraftContent['items'][number]> = {},
): OfferDraftContent['items'][number] => ({
  productId: null,
  name: 'Relaunch der Website',
  description: null,
  quantityMilli: 12000,
  unit: 'Std.',
  unitPriceCents: 8500,
  discount: null,
  ...overrides,
});

export function contentOf(offer: Offer): OfferDraftContent {
  return {
    contactId: offer.contactId,
    recipient: offer.recipient,
    placeOfSupply: offer.placeOfSupply,
    offerDate: offer.offerDate,
    validUntil: offer.validUntil,
    reference: offer.reference,
    subject: offer.subject,
    headerText: offer.headerText,
    footerText: offer.footerText,
    items: offer.items.map((line) => ({
      productId: line.productId,
      name: line.name,
      description: line.description,
      quantityMilli: line.quantityMilli,
      unit: line.unit,
      unitPriceCents: line.unitPriceCents,
      discount: line.discount,
    })),
    totalDiscount: offer.totalDiscount,
  };
}

export async function readOffer(response: Response, status = 200): Promise<Offer> {
  const json: unknown = await response.json();
  expect(response.status, JSON.stringify(json)).toBe(status);
  return offerSchema.parse(json);
}

/** A draft for the contact with a subject and one item – ready to finalize. */
export async function readyDraft(
  t: OffersBed,
  contactId: string,
  session = t.sessions.owner,
): Promise<Offer> {
  const draft = await readOffer(await t.call('POST', '', { session, body: { contactId } }), 201);
  return readOffer(
    await t.call('PUT', `/${draft.id}`, {
      session,
      body: {
        revision: draft.revision,
        content: { ...contentOf(draft), subject: 'Relaunch der Website', items: [item()] },
      },
    }),
  );
}

export async function finalize(t: OffersBed, offer: Offer, session = t.sessions.owner) {
  return readOffer(
    await t.call('POST', `/${offer.id}/finalize`, { session, body: { revision: offer.revision } }),
  );
}

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;
