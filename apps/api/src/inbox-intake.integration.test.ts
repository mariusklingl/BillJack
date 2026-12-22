// docs/security.md §10: mail from outside must not use up the AI, flood
// the inbox or slip changed bank details through. The inbox and the AI module together, with the
// in-memory IMAP stand-in and the fake provider – invented senders and data only.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  INBOX_MAX_ITEMS_PER_SENDER_PER_RUN,
  inboxItemPageSchema,
  inboxItemResponseSchema,
  inboxSettingsSchema,
  workItemsResponseSchema,
  type InboxItem,
  type InboxSenderFilter,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFakeAi, type FakeAi } from './kernel/ai/testing.ts';
import { composeApp } from './kernel/app-factory.ts';
import { createHandlerIndex } from './kernel/bootstrap.ts';
import { runAsSystem } from './kernel/ctx/unit-of-work.ts';
import { deliverEvent } from './kernel/events/dispatcher.ts';
import { createMailInbox, secrets, workItemSources } from './kernel/index.ts';
import { startJobWorkers } from './kernel/jobs/runner.ts';
import { createMemoryImap, mailWith, pdfBytes } from './kernel/mail/inbound/testing.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type Testbed,
} from './kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from './kernel/testing/test-sessions.ts';
import { createAiModule } from './modules/ai/module.ts';
import { createDashboardModule } from './modules/dashboard/module.ts';
import { createInboxModule } from './modules/inbox/module.ts';

const imap = createMemoryImap();
let bed: Testbed;
let fake: FakeAi;
let owner: string;
let call: (method: string, path: string, body?: unknown) => Promise<Response>;
let settle: () => Promise<void>;
let folder = 'INBOX';
let folderCounter = 0;

const encoder = new TextEncoder();
const CII = (): Uint8Array =>
  readFileSync(
    fileURLToPath(
      new URL(
        '../../../packages/domain/src/e-invoice/read/fixtures/cii-xrechnung.xml',
        import.meta.url,
      ),
    ),
  );
/** The IBAN of the CII fixture, normalised. */
const FIXTURE_IBAN = 'DE89370400440532013000';
/** An invented IBAN of the same shape. */
const OTHER_IBAN = 'DE12500105170000000042';
/** The CII fixture with another IBAN to pay to. */
const ciiWithIban = (iban: string): Uint8Array =>
  encoder.encode(new TextDecoder().decode(CII()).replace('DE89 3704 0044 0532 0130 00', iban));

beforeAll(async () => {
  bed = await startTestbed();
  fake = createFakeAi();
  const inboxModule = createInboxModule({
    inbox: createMailInbox({
      policy: { allowPrivateHosts: true, allowedPorts: [993] },
      reader: imap,
      lookup: (host) =>
        host === 'imap.billjack.example'
          ? Promise.resolve(['203.0.114.11'])
          : Promise.reject(new Error('unknown test host')),
    }),
  });
  const aiModule = createAiModule({
    policy: { allowPrivateHosts: false },
    providerFor: fake.factory,
  });
  const features = [inboxModule, aiModule] as const;
  const modules = [...features, createDashboardModule(workItemSources(features))] as const;
  const handlers = createHandlerIndex(modules);
  await startJobWorkers(
    bed.runtime,
    bed.queue,
    [...(inboxModule.jobs ?? []), ...(aiModule.jobs ?? [])],
    handlers,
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
  owner = bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id });
  call = (method, path, body) => {
    const headers: Record<string, string> = { [TEST_SESSION_HEADER]: owner };
    if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return Promise.resolve(
      app.request(`/api/v1${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  };
  // Events go straight to the handlers of these two modules; jobs run from the queue.
  settle = async () => {
    for (let round = 0; round < 40; round += 1) {
      const events = await runAsSystem(bed.runtime, 'test.deliver', (system) =>
        system.db
          .select()
          .from(schema.outboxEvents)
          .orderBy(asc(schema.outboxEvents.occurredAt), asc(schema.outboxEvents.id)),
      );
      let delivered = 0;
      for (const event of events) {
        for (const handler of handlers.forEvent(event.type, event.version)) {
          const result = await deliverEvent(bed.runtime, handlers, {
            eventId: event.id,
            workspaceId: event.workspaceId,
            handler: handler.name,
          });
          if (result === 'delivered') delivered += 1;
        }
      }
      const processed = await bed.queue.drain();
      if (delivered === 0 && processed === 0) return;
    }
    throw new Error('settle(): events or jobs keep coming');
  };

  // The mailbox of `delivery`, sealed as delivery seals it.
  await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
    const smtp = await secrets.seal(ctx, 'mail_account.smtp', 'Erfunden-Smtp-2027');
    const imapSecret = await secrets.seal(ctx, 'mail_account.imap', 'Erfunden-Imap-2027');
    await ctx.db.insert(schema.mailAccounts).values({
      workspaceId: ctx.workspaceId,
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'hallo@billjack.example',
      smtpHost: 'smtp.billjack.example',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      smtpUsername: 'hallo@billjack.example',
      smtpSecretEnc: smtp.ciphertext,
      smtpKeyVersion: smtp.keyVersion,
      imapHost: 'imap.billjack.example',
      imapPort: 993,
      imapSecurity: 'tls',
      imapUsername: 'hallo@billjack.example',
      imapSecretEnc: imapSecret.ciphertext,
      imapKeyVersion: imapSecret.keyVersion,
      sentFolder: 'Gesendet',
    });
  });
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

async function json<T>(response: Response, status = 200): Promise<T> {
  const text = await response.text();
  expect(response.status, text).toBe(status);
  return JSON.parse(text) as T;
}

async function saveInbox(senderFilter?: InboxSenderFilter) {
  return inboxSettingsSchema.parse(
    await json(
      await call('PUT', '/inbox/settings', {
        enabled: true,
        folders: [folder],
        intervalMinutes: 15,
        ...(senderFilter ? { senderFilter } : {}),
      }),
    ),
  );
}

/** AI on for receipts, with the monthly limit given. */
async function aiOn(monthlyCallLimit: number) {
  await json(await call('PUT', '/ai/settings/key', { apiKey: 'sk-test-Erfunden-2027-QX7w' }));
  await json(
    await call('PUT', '/ai/settings', {
      model: 'claude-opus-5-5',
      baseUrl: null,
      enabledCapabilities: ['receipt_extraction'],
      monthlyCallLimit,
      acceptDataTransfer: true,
    }),
  );
}

/** One run of the inbox ("jetzt abrufen"), then everything that follows from it. */
async function fetchNow() {
  await json(await call('POST', '/inbox/fetch'), 202);
  await settle();
}

const aiCalls = () =>
  bed.inWorkspace(bed.workspaces.a, (ctx) => ctx.db.select().from(schema.aiCalls));

async function itemsOfFolder(): Promise<InboxItem[]> {
  const page = inboxItemPageSchema.parse(
    await json(await call('GET', '/inbox/items?view=all&limit=200')),
  );
  return page.items.filter((item) => item.message.folder === folder);
}

/** A contact with this e-mail address and, optionally, a stored IBAN. */
async function contactWith(email: string, iban?: string): Promise<string> {
  const id = uuidv7();
  await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
    await ctx.db.insert(schema.contacts).values({
      id,
      workspaceId: ctx.workspaceId,
      number: null,
      kind: 'organization',
      roles: ['supplier'],
      organizationName: `Lieferant ${email}`,
      isBusiness: true,
      displayName: `Lieferant ${email}`,
    });
    await ctx.db
      .insert(schema.contactChannels)
      .values({ workspaceId: ctx.workspaceId, contactId: id, kind: 'email', value: email });
    if (iban) {
      await ctx.db
        .insert(schema.contactBankAccounts)
        .values({ workspaceId: ctx.workspaceId, contactId: id, iban });
    }
  });
  return id;
}

const pdfs = (count: number, label: string) =>
  Array.from({ length: count }, (_, index) => ({
    name: `beleg-${String(index + 1)}.pdf`,
    type: 'application/pdf',
    bytes: pdfBytes(`${label}-${String(index + 1)}`),
  }));

beforeEach(async () => {
  fake.reset();
  fake.fallback = {
    output: {
      counterparty_name: 'Papierhaus Nord GmbH',
      receipt_number: 'R-2027-118',
      receipt_date: '2027-03-04',
      due_date: null,
      service_date: null,
      currency: 'EUR',
      total_cents: 5_950,
      category_id: null,
      items: [],
      confidence: {
        counterparty_name: 'high',
        receipt_number: 'high',
        receipt_date: 'high',
        total_cents: 'high',
        items: 'medium',
        category_id: 'low',
      },
      reason: 'Rechnung eines Bürobedarfshändlers.',
    },
  };
  folderCounter += 1;
  folder = `Eingang-${String(folderCounter)}`;
  imap.folder(folder, 500 + folderCounter);
  await saveInbox('all');
  await aiOn(200);
  await fetchNow(); // the first read notes where the folder stands
});

describe('mail from unknown senders', () => {
  it('flood: 20 mails × 10 PDFs of an unknown sender → no AI call, entries capped, limit untouched', async () => {
    const before = (await aiCalls()).length;
    for (let mail = 1; mail <= 20; mail += 1) {
      imap.deliver(
        folder,
        mailWith({
          from: 'rechnung@flut.billjack.example',
          subject: `Rechnung ${String(mail)}`,
          attachments: pdfs(10, `flut-${String(folderCounter)}-${String(mail)}`),
        }),
      );
    }
    // A mail of another sender behind the flood is not held up.
    imap.deliver(
      folder,
      mailWith({
        from: 'buchhaltung@lieferant-sued.billjack.example',
        attachments: pdfs(1, `sued-${String(folderCounter)}`),
      }),
    );
    await fetchNow();

    let items = await itemsOfFolder();
    const flood = items.filter((item) => item.message.fromAddress?.startsWith('rechnung@flut'));
    expect(flood).toHaveLength(INBOX_MAX_ITEMS_PER_SENDER_PER_RUN);
    expect(
      items.filter((item) => item.message.fromAddress?.startsWith('buchhaltung')),
    ).toHaveLength(1);
    // Drafts, but not read by the AI: the sender is no contact.
    expect(new Set(flood.map((item) => item.state))).toEqual(new Set(['draft']));
    expect(new Set(items.map((item) => item.aiReading))).toEqual(new Set(['unknown_sender']));
    expect(items.every((item) => !item.message.knownSender)).toBe(true);
    expect(fake.records).toHaveLength(0);
    expect((await aiCalls()).length).toBe(before);

    const settings = inboxSettingsSchema.parse(await json(await call('GET', '/inbox/settings')));
    expect(settings.status.deferredLastRun).toBe(19);

    // The mails over the limit stayed in the mailbox: the next run reads the next one of them.
    await fetchNow();
    items = await itemsOfFolder();
    expect(
      items.filter((item) => item.message.fromAddress?.startsWith('rechnung@flut')),
    ).toHaveLength(2 * INBOX_MAX_ITEMS_PER_SENDER_PER_RUN);
    expect(
      inboxSettingsSchema.parse(await json(await call('GET', '/inbox/settings'))).status
        .deferredLastRun,
    ).toBe(18);
    expect(fake.records).toHaveLength(0);
    expect((await aiCalls()).length).toBe(before);

    // "Mit KI lesen" by hand stays possible.
    const one = items[0];
    expect((await call('POST', `/ai/receipts/${one?.receiptId ?? ''}/extract`)).status).toBe(202);
    await settle();
    expect(fake.records).toHaveLength(1);
  });

  it('an address with the same domain but another name counts as unknown', async () => {
    await contactWith('rechnung@gleiche-domain.billjack.example');
    imap.deliver(
      folder,
      mailWith({
        from: 'mahnung@gleiche-domain.billjack.example',
        attachments: pdfs(1, `domain-${String(folderCounter)}`),
      }),
    );
    imap.deliver(
      folder,
      mailWith({
        from: 'Rechnung@Gleiche-Domain.billjack.example',
        attachments: pdfs(1, `domain-ok-${String(folderCounter)}`),
      }),
    );
    await fetchNow();
    const items = await itemsOfFolder();
    const byAddress = Object.fromEntries(
      items.map((item): [string, [boolean, string | null]] => [
        item.message.fromAddress ?? '',
        [item.message.knownSender, item.aiReading],
      ]),
    );
    expect(byAddress).toEqual({
      'mahnung@gleiche-domain.billjack.example': [false, 'unknown_sender'],
      // The whole address, case does not matter.
      'rechnung@gleiche-domain.billjack.example': [true, 'queued'],
    });
    expect(fake.records).toHaveLength(1);
  });

  it('filter "nur bekannte Kontakte": mail of unknown senders becomes no entry, counted and listed', async () => {
    await contactWith('rechnung@bekannt.billjack.example');
    await saveInbox('known_contacts');
    imap.deliver(
      folder,
      mailWith({
        from: 'angebot@werbung.billjack.example',
        subject:
          'Ein sehr langer Betreff einer Werbemail, die niemand bestellt hat und die BillJack nicht braucht',
        attachments: pdfs(3, `werbung-${String(folderCounter)}`),
      }),
    );
    imap.deliver(
      folder,
      mailWith({
        from: 'rechnung@bekannt.billjack.example',
        attachments: pdfs(1, `bekannt-${String(folderCounter)}`),
      }),
    );
    await fetchNow();
    const items = await itemsOfFolder();
    expect(items.map((item) => item.message.fromAddress)).toEqual([
      'rechnung@bekannt.billjack.example',
    ]);
    const settings = inboxSettingsSchema.parse(await json(await call('GET', '/inbox/settings')));
    expect(settings.mailbox?.senderFilter).toBe('known_contacts');
    expect(settings.status.filteredLastRun).toBe(1);
    const [held] = settings.filtered;
    expect(held?.senderDomain).toBe('werbung.billjack.example');
    expect(held?.subject?.length).toBeLessThanOrEqual(60);
    // Nothing of it is kept beyond domain and short subject: no address, no attachment, no file.
    const rows = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.inboundMessages)
        .where(
          and(
            eq(schema.inboundMessages.folder, folder),
            eq(schema.inboundMessages.disposition, 'filtered'),
          ),
        ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.fromAddress).toBeNull();
    const attachments = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.inboundAttachments)
        .where(eq(schema.inboundAttachments.messageId, rows[0]?.id ?? '')),
    );
    expect(attachments).toHaveLength(0);
    // A second run neither takes nor counts it again.
    await fetchNow();
    expect(
      inboxSettingsSchema.parse(await json(await call('GET', '/inbox/settings'))).status
        .filteredLastRun,
    ).toBe(0);
    await saveInbox('all');
  });
});

describe('mail from known senders', () => {
  it('is read by the AI on its own – but only up to the share of the monthly limit', async () => {
    // Limit 2 × (calls of this month so far + 2): the share leaves room for exactly two more.
    const inboxCalls = (await aiCalls()).filter((row) => row.inboxAutomatic).length;
    await aiOn(2 * (inboxCalls + 2));
    await contactWith('rechnung@stammlieferant.billjack.example');
    imap.deliver(
      folder,
      mailWith({
        from: 'rechnung@stammlieferant.billjack.example',
        attachments: pdfs(3, `stamm-${String(folderCounter)}`),
      }),
    );
    await fetchNow();
    expect(fake.records).toHaveLength(2);
    const items = await itemsOfFolder();
    expect(items.map((item) => item.aiReading).sort()).toEqual(['queued', 'queued', 'share_used']);
    expect(items.every((item) => item.message.knownSender)).toBe(true);
    await aiOn(200);
  });
});

describe('changed bank details', () => {
  const sender = () => `rechnung@bank-${String(folderCounter)}.billjack.example`;

  async function receiveInvoice(xml: Uint8Array): Promise<InboxItem> {
    imap.deliver(
      folder,
      mailWith({ from: sender(), attachments: [{ name: 'x.xml', type: 'text/xml', bytes: xml }] }),
    );
    await fetchNow();
    const items = await itemsOfFolder();
    const newest = items[0];
    if (!newest) throw new Error('no entry');
    return newest;
  }

  it('an IBAN other than the one at the contact → warning and a mark that stays until confirmed', async () => {
    const contactId = await contactWith(sender(), OTHER_IBAN);
    const item = await receiveInvoice(CII());
    expect(item.bankCheck).toEqual({ payeeIban: FIXTURE_IBAN, confirmedAt: null });
    // The draft is assigned to the contact the mail came from; its IBAN stays untouched.
    const accounts = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.contactBankAccounts)
        .where(eq(schema.contactBankAccounts.contactId, contactId)),
    );
    expect(accounts.map((account) => account.iban)).toEqual([OTHER_IBAN]);
    // On the worklist, without the IBAN.
    const work = workItemsResponseSchema.parse(
      await json(await call('GET', '/dashboard/work-items')),
    );
    const entry = work.items.find((candidate) => candidate.kind === 'inbox_bank_check');
    expect(entry?.severity).toBe('warning');
    expect(JSON.stringify(work)).not.toContain(FIXTURE_IBAN);

    const confirmed = inboxItemResponseSchema.parse(
      await json(await call('POST', `/inbox/items/${item.id}/confirm-bank-details`)),
    );
    expect(confirmed.item.bankCheck?.confirmedAt).toBe(bed.clock.now().toISOString());
    const again = inboxItemResponseSchema.parse(
      await json(await call('POST', `/inbox/items/${item.id}/confirm-bank-details`)),
    );
    expect(again.item.bankCheck).toEqual(confirmed.item.bankCheck);
    const after = workItemsResponseSchema.parse(
      await json(await call('GET', '/dashboard/work-items')),
    );
    expect(after.items.some((candidate) => candidate.kind === 'inbox_bank_check')).toBe(false);
    // Recorded in the audit trail, without the IBAN.
    const events = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.type, 'inbox.bank_details_confirmed')),
    );
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(FIXTURE_IBAN);
  });

  it('the same IBAN as at the contact → no warning', async () => {
    await contactWith(sender(), FIXTURE_IBAN);
    const item = await receiveInvoice(CII());
    expect(item.bankCheck).toBeNull();
    const refused = await call('POST', `/inbox/items/${item.id}/confirm-bank-details`);
    expect(refused.status).toBe(409);
  });

  it('no IBAN at the contact, but an earlier invoice named another one → warning', async () => {
    await contactWith(sender());
    const first = await receiveInvoice(ciiWithIban(OTHER_IBAN));
    expect(first.bankCheck).toBeNull();
    const second = await receiveInvoice(CII());
    expect(second.bankCheck).toEqual({ payeeIban: FIXTURE_IBAN, confirmedAt: null });
  });

  it('nothing of it changes anything in the mailbox', async () => {
    // The stand-in offers reading only; every folder was opened read-only and the mails are there.
    expect(imap.opened).toContain(folder);
    const rows = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.inboundFolderCursors)
        .where(
          and(
            eq(schema.inboundFolderCursors.folder, folder),
            isNull(schema.inboundFolderCursors.retryFromUid),
          ),
        ),
    );
    expect(rows).toHaveLength(1);
  });
});
