// Test harness of the recurring module: the kernel's testbed (real PostgreSQL, real job queue)
// with this module mounted, the real PDF renderer behind a switch that makes it fail, and invented
// data. Company, tax status, contacts and the mailbox are written straight into their tables;
// invoices and mails are reached through the public.ts of their modules only.
// Used by `*.integration.test.ts` only.
import {
  recurringTemplateSchema,
  type RecurringTemplate,
  type RecurringTemplateInput,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { renderInvoicePdf } from '@billjack/pdf';
import { and, asc, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { composeApp } from '../../kernel/app-factory.ts';
import type { Ctx } from '../../kernel/index.ts';
import { startJobWorkers } from '../../kernel/jobs/runner.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type Testbed,
  type TestUser,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { createRecurringModule } from './module.ts';
import type { RecurringDeps } from './runner.ts';

/** The queue `delivery/public.ts` `sendDocument` puts a message on. */
const DELIVERY_SEND_MAIL_QUEUE = 'delivery.send_mail';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

export interface RecurringBed {
  readonly bed: Testbed;
  readonly deps: RecurringDeps;
  /** While set, rendering the PDF fails (R-NUM-02: nothing is finalized). */
  readonly renderer: { fail: boolean };
  readonly module: ReturnType<typeof createRecurringModule>;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/recurring`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** Sets the clock to 09:30 UTC (10:30 in Berlin) of a day. */
  setDay(day: string): void;
  /** A unit of work in workspace A as a job gets it. */
  inA<T>(fn: (ctx: Ctx) => Promise<T>): Promise<T>;
}

export async function startRecurringBed(): Promise<RecurringBed> {
  const bed = await startTestbed();
  const renderer = { fail: false };
  const deps: RecurringDeps = {
    invoices: {
      renderPdf: async (document, layout, assets) => {
        if (renderer.fail) throw new Error('renderer failed on purpose');
        return renderInvoicePdf(document, layout, assets);
      },
    },
  };
  const module = createRecurringModule(deps);
  await startJobWorkers(bed.runtime, bed.queue, module.jobs ?? [], bed.handlers, TEST_JOB_SETTINGS);
  // Sending queues the delivery module's job; the queue must exist, its worker is not needed
  // here (the delivery module's own tests deliver).
  await bed.queue.ensureQueue(DELIVERY_SEND_MAIL_QUEUE, TEST_JOB_SETTINGS.jobs);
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
    deps,
    renderer,
    module,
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
        app.request(`/api/v1/recurring${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
    setDay: (day) => {
      bed.clock.set(`${day}T09:30:00.000Z`);
    },
    inA: (fn) => bed.inWorkspace(bed.workspaces.a, fn),
  };
}

// ── invented data, written straight into the tables of settings, contacts and delivery ─────

/** Company profile and the small-business regime since 2020 (complete for R-RE-02). */
export async function setUpCompany(t: RecurringBed, workspace: TestWorkspace): Promise<void> {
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
      validFrom: '2020-01-01',
      regime: 'small_business',
      isFoundingYear: false,
      incomeType: 'freelance',
      reason: 'Einrichtung',
    });
  });
}

/** An organization with a billing address and – unless `null` – a billing e-mail. */
export async function createContact(
  t: RecurringBed,
  workspace: TestWorkspace,
  billingEmail: string | null = 'Buchhaltung@Holzwerk.example',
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
    if (billingEmail) {
      await ctx.db.insert(schema.contactChannels).values({
        workspaceId: ctx.workspaceId,
        contactId: id,
        kind: 'email',
        value: billingEmail,
        isBillingEmail: true,
      });
    }
  });
  return id;
}

/** Changes the billing e-mail of a contact (as the contacts module would). */
export async function changeBillingEmail(
  t: RecurringBed,
  contactId: string,
  email: string,
): Promise<void> {
  await t.inA((ctx) =>
    ctx.db
      .update(schema.contactChannels)
      .set({ value: email })
      .where(
        and(
          eq(schema.contactChannels.contactId, contactId),
          eq(schema.contactChannels.isBillingEmail, true),
        ),
      ),
  );
}

/**
 * A mailbox that passed its test (the delivery module's own tests cover saving and testing it).
 * The sealed password is a stand-in: nothing is delivered here, mails are only queued.
 */
export async function setUpVerifiedMailbox(t: RecurringBed, workspace: TestWorkspace) {
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db.insert(schema.mailAccounts).values({
      workspaceId: ctx.workspaceId,
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'hallo@billjack.example',
      smtpHost: 'smtp.billjack.example',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      smtpUsername: 'hallo@billjack.example',
      smtpSecretEnc: 'bj1.stand-in',
      smtpKeyVersion: 1,
      verifiedAt: ctx.clock.now(),
    }),
  );
}

export const CONTENT = {
  recipient: {
    // What the editor showed – every run takes the contact's current address instead.
    name: 'Alter Name aus dem Editor',
    contactPerson: null,
    addressLines: ['Alte Straße 1', '24103 Kiel'],
    country: 'DE',
    vatId: null,
    number: null,
  },
  placeOfSupply: 'DE' as const,
  paymentTermDays: 14,
  reference: null,
  subject: 'Hosting Plan M',
  headerText: 'Leistungszeitraum: {{document.service_period}}',
  footerText: null,
  items: [
    {
      productId: null,
      name: 'Hosting Plan M',
      description: null,
      quantityMilli: 1000,
      unit: 'Monat',
      unitPriceCents: 5999,
      discount: null,
    },
  ],
  totalDiscount: null,
};

export function templateInput(
  contactId: string,
  overrides: Partial<RecurringTemplateInput> = {},
): RecurringTemplateInput {
  return {
    contactId,
    content: CONTENT,
    schedule: {
      intervalCount: 1,
      intervalUnit: 'month',
      startDate: '2027-01-31',
      endDate: null,
      servicePeriodRule: 'calendar_month',
    },
    automation: 'draft',
    mail: null,
    ...overrides,
  };
}

/** Creates a template over the route (the owner of workspace A). */
export async function createTemplate(
  t: RecurringBed,
  input: RecurringTemplateInput,
): Promise<RecurringTemplate> {
  const response = await t.call('POST', '', { session: t.sessions.owner, body: input });
  expect(response.status, await response.clone().text()).toBe(201);
  return recurringTemplateSchema.parse(await response.json());
}

/** The runs of a template straight from the table, oldest date first. */
export function runsOf(t: RecurringBed, templateId: string) {
  return t.inA((ctx) =>
    ctx.db
      .select()
      .from(schema.recurringRuns)
      .where(eq(schema.recurringRuns.templateId, templateId))
      .orderBy(asc(schema.recurringRuns.periodStart)),
  );
}

/** The invoices a template created, oldest date first. */
export function invoicesOf(t: RecurringBed, templateId: string) {
  return t.inA((ctx) =>
    ctx.db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.recurringTemplateId, templateId))
      .orderBy(asc(schema.invoices.recurringPeriodStart)),
  );
}

/** The events written for a template, in order. */
export function eventsOf(t: RecurringBed, templateId: string) {
  return t.inA((ctx) =>
    ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(eq(schema.outboxEvents.entityId, templateId))
      .orderBy(asc(schema.outboxEvents.occurredAt)),
  );
}
