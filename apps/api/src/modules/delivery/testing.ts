// Test harness of the delivery module: the kernel's testbed (real PostgreSQL, real job queue)
// with the delivery module mounted, a mail catcher (Mailpit) for SMTP, an IMAP stand-in, a
// switchable target policy and a transport that can be made to fail. Company, tax status and
// contacts are written straight into their tables; invoices come from the invoices module's
// public.ts (see `finalizedInvoice`). Used by `*.integration.test.ts` only.
import type { Invoice, Offer, SaveMailAccountRequest } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { composeApp } from '../../kernel/app-factory.ts';
import {
  createMailTransport,
  files,
  type MailTransport,
  type MailTransportError,
} from '../../kernel/index.ts';
import { startJobWorkers } from '../../kernel/jobs/runner.ts';
import { systemLookup } from '../../kernel/mail/target.ts';
import {
  createRecordingImap,
  startMailpit,
  type Mailpit,
  type RecordingImap,
} from '../../kernel/mail/testing.ts';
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
import { createDraft, getInvoice } from '../invoices/public.ts';
import { getOffer } from '../offers/public.ts';
import type { DeliveryDeps } from './deps.ts';
import { createDeliveryModule } from './module.ts';

/** An invented password; no test output may ever contain it. */
export const SMTP_PASSWORD = 'Erfunden-Smtp-Geheimnis-2027';
export const IMAP_PASSWORD = 'Erfunden-Imap-Geheimnis-2027';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

/** The policy of `kernel/mail`, switchable per test. */
export interface MutablePolicy {
  allowPrivateHosts: boolean;
  allowedPorts: number[];
}

export interface DeliveryBed {
  readonly bed: Testbed;
  readonly mailpit: Mailpit;
  readonly imap: RecordingImap;
  readonly policy: MutablePolicy;
  readonly deps: DeliveryDeps;
  readonly control: TransportControl;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1`, e.g. `/delivery/account`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  close(): Promise<void>;
}

export interface TransportControl {
  /** While set, `send` throws it instead of handing the message to the server. */
  sendFailure: MailTransportError | null;
  /** How often `send` reached the server. */
  sendCount: number;
}

/** Host names the tests resolve without DNS. */
const TEST_HOSTS: Record<string, string[]> = {
  'intern.billjack.example': ['10.0.0.5'],
  'smtp.billjack.example': ['203.0.114.10'],
  'imap.billjack.example': ['203.0.114.11'],
};

export async function startDeliveryBed(): Promise<DeliveryBed> {
  const bed = await startTestbed();
  const mailpit = await startMailpit();
  const imap = createRecordingImap();
  const policy: MutablePolicy = { allowPrivateHosts: true, allowedPorts: [465, 587, 993] };
  const real = createMailTransport({
    policy,
    imap,
    lookup: (host) => {
      const fixed = TEST_HOSTS[host];
      return fixed ? Promise.resolve(fixed) : systemLookup(host);
    },
    timeouts: { connect: 5_000, socket: 10_000 },
  });
  const control: TransportControl = { sendFailure: null, sendCount: 0 };
  const transport: MailTransport = {
    ...real,
    send: async (server, helo, message) => {
      if (control.sendFailure) throw control.sendFailure;
      control.sendCount += 1;
      await real.send(server, helo, message);
    },
  };
  const deps: DeliveryDeps = { transport };
  const deliveryModule = createDeliveryModule(deps);
  // Only the delivery module: the others are reached through their public.ts (module boundary).
  const modules = [deliveryModule] as const;
  await startJobWorkers(
    bed.runtime,
    bed.queue,
    deliveryModule.jobs ?? [],
    bed.handlers,
    TEST_JOB_SETTINGS,
  );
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
  const sessionFor = (user: TestUser, workspaceId = bed.workspaces.a.id): string =>
    bed.signIn(user, { activeWorkspaceId: workspaceId });
  return {
    bed,
    mailpit,
    imap,
    policy,
    deps,
    control,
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
        app.request(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body }) }),
      );
    },
    close: async () => {
      await bed.close();
      await mailpit.stop();
    },
  };
}

// ── invented data ────────────────────────────────────────────────────────────────────────────

/** SMTP of the mail catcher (no TLS – allowed only for a private address). */
export const mailpitSmtp = (t: DeliveryBed) => ({
  host: t.mailpit.smtpHost,
  port: t.mailpit.smtpPort,
  security: 'none' as const,
  username: 'hallo@billjack.example',
  password: SMTP_PASSWORD as string | null,
});

/** IMAP of the stand-in. */
export const stubImap = (t: DeliveryBed) => ({
  host: t.mailpit.smtpHost,
  port: 993,
  security: 'tls' as const,
  username: 'hallo@billjack.example',
  password: IMAP_PASSWORD as string | null,
  sentFolder: 'Gesendet',
});

/** The mailbox pointing at the mail catcher and the IMAP stand-in. */
export function mailpitAccount(
  t: DeliveryBed,
  overrides: Partial<SaveMailAccountRequest> = {},
): SaveMailAccountRequest {
  return {
    fromName: 'Nordlicht Webstudio',
    fromEmail: 'hallo@billjack.example',
    smtp: mailpitSmtp(t),
    imap: stubImap(t),
    bccSelf: false,
    ...overrides,
  };
}

/** Saves the mailbox and tests it, so documents can be sent. */
export async function setUpMailbox(
  t: DeliveryBed,
  session: string,
  overrides: Partial<SaveMailAccountRequest> = {},
): Promise<void> {
  const saved = await t.call('PUT', '/delivery/account', {
    session,
    body: mailpitAccount(t, overrides),
  });
  expect(saved.status, await saved.clone().text()).toBe(200);
  const tested = await t.call('POST', '/delivery/account/test', { session });
  const body = (await tested.json()) as { ok: boolean };
  expect(body.ok, JSON.stringify(body)).toBe(true);
}

export async function setUpCompany(t: DeliveryBed, workspace: TestWorkspace): Promise<void> {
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

/** An organization with a billing address and – unless `null` – a billing e-mail. */
export async function createContact(
  t: DeliveryBed,
  workspace: TestWorkspace,
  billingEmail: string | null = 'buchhaltung@holzwerk.example',
): Promise<string> {
  const id = uuidv7();
  await t.bed.inWorkspace(workspace, async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id,
      workspaceId: ctx.workspaceId,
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

const DRAFT_CONTENT = {
  placeOfSupply: 'DE' as const,
  invoiceDate: '2027-03-05',
  serviceDate: '2027-03-05',
  servicePeriodStart: null,
  servicePeriodEnd: null,
  paymentTermDays: 14,
  reference: null,
  subject: 'Website-Pflege',
  headerText: null,
  footerText: null,
  items: [
    {
      productId: null,
      name: 'Website-Pflege',
      description: null,
      quantityMilli: 3000,
      unit: 'Std.',
      unitPriceCents: 8500,
      discount: null,
    },
  ],
  totalDiscount: null,
};

/** A draft for the contact, made through the invoices module (3 × 85,00 € = 255,00 €). */
export function draftInvoice(
  t: DeliveryBed,
  workspace: TestWorkspace,
  contactId: string,
): Promise<Invoice> {
  return t.bed.inWorkspace(workspace, (ctx) =>
    createDraft(
      ctx,
      {
        ...DRAFT_CONTENT,
        contactId,
        recipient: {
          name: 'Tischlerei Holzwerk GmbH',
          contactPerson: null,
          addressLines: ['Werftstraße 8', '24143 Kiel'],
          country: 'DE',
          vatId: null,
          number: null,
        },
      },
      'blank',
    ),
  );
}

let invoiceCounter = 1000;

/**
 * A finalized invoice with a stored PDF. The delivery module may reach the invoices module only
 * through its public.ts, which has no "finalize" – so this fixture writes what finalizing writes
 * (number, sender, texts, stored PDF) straight onto a draft of the invoices module. Rendering and
 * the checks of finalizing are the invoices module's tests.
 */
export async function finalizedInvoice(
  t: DeliveryBed,
  workspace: TestWorkspace,
  contactId: string,
): Promise<Invoice> {
  const draft = await draftInvoice(t, workspace, contactId);
  invoiceCounter += 1;
  const number = `RE-${String(invoiceCounter)}`;
  return t.bed.inWorkspace(workspace, async (ctx) => {
    const pdf = await files.store(ctx, {
      bytes: new TextEncoder().encode(`%PDF-1.7\n% Testdokument ${number}\n%%EOF\n`),
      originalName: `Rechnung_${number}.pdf`,
      allowedMimeTypes: ['application/pdf'],
    });
    const [period] = await ctx.db.select().from(schema.taxStatusPeriods);
    await ctx.db
      .update(schema.invoices)
      .set({
        status: 'open',
        number,
        finalizedAt: ctx.clock.now(),
        issuer: {
          name: 'Nordlicht Webstudio',
          nameAddition: null,
          owner: 'Jana Petersen',
          legalForm: null,
          addressLines: ['Musterweg 12', '24103 Kiel'],
          country: 'DE',
          phone: null,
          email: 'hallo@billjack.example',
          website: null,
          taxNumber: '12/345/67890',
          vatId: null,
          bank: null,
          logoFileId: null,
          smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
          taxStatus: {
            periodId: period?.id ?? uuidv7(),
            regime: 'small_business',
            incomeType: 'freelance',
          },
        },
        taxMode: 'small_business',
        headerTextResolved: '',
        footerTextResolved: '',
        openCents: draft.grossCents,
        pdfFileId: pdf.id,
        pdfSha256: pdf.sha256,
        retainUntil: '2037-12-31',
      })
      .where(eq(schema.invoices.id, draft.id));
    const invoice = await getInvoice(ctx, draft.id);
    if (!invoice) throw new Error('fixture: invoice vanished');
    return invoice;
  });
}

let offerCounter = 1000;

/**
 * A finalized offer with a stored PDF. Like `finalizedInvoice`, the fixture
 * writes what finalizing writes straight into the offers table; finalizing is the offers module's
 * test.
 */
export async function finalizedOffer(
  t: DeliveryBed,
  workspace: TestWorkspace,
  contactId: string,
): Promise<Offer> {
  offerCounter += 1;
  const number = `AN-${String(offerCounter)}`;
  return t.bed.inWorkspace(workspace, async (ctx) => {
    const id = uuidv7();
    const recipient = {
      name: 'Tischlerei Holzwerk GmbH',
      contactPerson: null,
      addressLines: ['Werftstraße 8', '24143 Kiel'],
      country: 'DE',
      vatId: null,
      number: null,
    };
    await ctx.db.insert(schema.offers).values({
      id,
      workspaceId: ctx.workspaceId,
      contactId,
      recipient,
      offerDate: '2027-03-05',
      validUntil: '2027-04-04',
      subject: 'Relaunch der Website',
      netCents: 102_000,
      taxCents: 0,
      grossCents: 102_000,
      searchText: '',
    });
    await ctx.db.insert(schema.offerItems).values({
      workspaceId: ctx.workspaceId,
      offerId: id,
      position: 1,
      name: 'Relaunch der Website',
      quantity: '12.000',
      unit: 'Std.',
      unitPriceCents: 8500,
      taxCode: 'KU19',
      taxRateBp: 0,
      netCents: 102_000,
      taxCents: 0,
      grossCents: 102_000,
    });
    const pdf = await files.store(ctx, {
      bytes: new TextEncoder().encode(`%PDF-1.7\n% Testangebot ${number}\n%%EOF\n`),
      originalName: `Angebot ${number}.pdf`,
      allowedMimeTypes: ['application/pdf'],
    });
    const [period] = await ctx.db.select().from(schema.taxStatusPeriods);
    await ctx.db
      .update(schema.offers)
      .set({
        status: 'open',
        number,
        finalizedAt: ctx.clock.now(),
        issuer: {
          name: 'Nordlicht Webstudio',
          nameAddition: null,
          owner: 'Jana Petersen',
          legalForm: null,
          addressLines: ['Musterweg 12', '24103 Kiel'],
          country: 'DE',
          phone: null,
          email: 'hallo@billjack.example',
          website: null,
          taxNumber: '12/345/67890',
          vatId: null,
          bank: null,
          logoFileId: null,
          smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
          taxStatus: {
            periodId: period?.id ?? uuidv7(),
            regime: 'small_business',
            incomeType: 'freelance',
          },
        },
        taxMode: 'small_business',
        headerTextResolved: '',
        footerTextResolved: '',
        pdfFileId: pdf.id,
        pdfSha256: pdf.sha256,
      })
      .where(eq(schema.offers.id, id));
    const offer = await getOffer(ctx, id);
    if (!offer) throw new Error('fixture: offer vanished');
    return offer;
  });
}

/**
 * A reminder letter for a finalized invoice, written straight into its table
 * with a stored PDF – creating letters is the dunning module's test.
 */
export async function dunningNotice(
  t: DeliveryBed,
  workspace: TestWorkspace,
  invoice: Invoice,
): Promise<string> {
  return t.bed.inWorkspace(workspace, async (ctx) => {
    const pdf = await files.store(ctx, {
      bytes: new TextEncoder().encode(`%PDF-1.7\n% Testerinnerung ${invoice.id}\n%%EOF\n`),
      originalName: `Zahlungserinnerung ${invoice.number ?? ''}.pdf`,
      allowedMimeTypes: ['application/pdf'],
    });
    const id = uuidv7();
    await ctx.db.insert(schema.dunningNotices).values({
      id,
      workspaceId: ctx.workspaceId,
      invoiceId: invoice.id,
      contactId: invoice.contactId,
      level: 1,
      levelName: 'Zahlungserinnerung',
      noticeDate: '2027-03-05',
      invoiceNumber: invoice.number ?? '',
      dueDate: '2027-02-20',
      paymentDeadline: '2027-03-12',
      openCents: invoice.openCents,
      feeCents: 0,
      interestCents: 0,
      totalCents: invoice.openCents,
      subject: `Zahlungserinnerung zur Rechnung ${invoice.number ?? ''}`,
      letterText: 'Guten Tag, die Rechnung ist noch offen.',
      mailBody: 'Guten Tag,\n\nanbei eine freundliche Erinnerung.\n\nViele Grüße\nJana Petersen',
      issuer: { name: 'Nordlicht Webstudio' },
      recipient: { name: 'Tischlerei Holzwerk GmbH' },
      pdfFileId: pdf.id,
      pdfSha256: pdf.sha256,
    });
    return id;
  });
}

/** The invoice as the invoices module answers it. */
export async function readInvoice(
  t: DeliveryBed,
  workspace: TestWorkspace,
  id: string,
): Promise<Invoice | null> {
  return t.bed.inWorkspace(workspace, (ctx) => getInvoice(ctx, id));
}

export const errorOf = async (
  response: Response,
): Promise<{ code: string; details?: Record<string, unknown> }> =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;
