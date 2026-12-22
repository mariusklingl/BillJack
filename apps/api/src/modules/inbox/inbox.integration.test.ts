// The inbox (MAIL-08, RCP-13, RCP-15) against a real database and the in-memory
// IMAP stand-in: settings, "jetzt abrufen", read-only runs without duplicates, attachments to
// drafts (PDF → draft for the AI, e-invoice → filled draft, anything else skipped with a reason),
// the list "Eingang", discarding, following the receipt, the worklist, failures and the access
// rules of every route.
import {
  inboxFetchResponseSchema,
  inboxItemPageSchema,
  inboxItemResponseSchema,
  inboxItemStateConflictDetailsSchema,
  inboxSettingsSchema,
  type InboxItem,
  type Receipt,
  type SaveInboxSettingsRequest,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MailTransportError } from '../../kernel/index.ts';
import { exeBytes, mailWith, pdfBytes } from '../../kernel/mail/inbound/testing.ts';
import { listCategories } from '../categories/public.ts';
import { discardReceiptDraft, getReceipt } from '../receipts/public.ts';
import { inboxWorkItems } from './work-items.ts';
import {
  changeImapUser,
  CII_XML,
  finalizeReceipt,
  INBOX_IMAP_PASSWORD,
  setUpMailAccount,
  startInboxBed,
  UBL_XML,
  zugferdPdf,
  type InboxBed,
} from './testing.ts';

let t: InboxBed;
let folderCounter = 0;
let folder = 'INBOX';

beforeAll(async () => {
  t = await startInboxBed();
  await setUpMailAccount(t, t.bed.workspaces.a);
}, 180_000);

afterAll(async () => {
  await t?.close();
});

/** Every test reads its own folder, so runs of other tests do not mix in. */
beforeEach(async () => {
  folderCounter += 1;
  folder = `Rechnungen-${String(folderCounter)}`;
  t.imap.folder(folder, 100 + folderCounter);
  t.imap.fail = null;
  await saveSettings({ enabled: true, folders: [folder], intervalMinutes: 15 });
  // First read: notes where the folder stands.
  await t.fetch(t.bed.workspaces.a, { manual: true });
});

const json = async (response: Response, status = 200): Promise<unknown> => {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return body;
};

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string; details?: unknown } }).error;

async function saveSettings(body: SaveInboxSettingsRequest, session = t.sessions.owner) {
  return inboxSettingsSchema.parse(
    await json(await t.call('PUT', '/inbox/settings', { session, body })),
  );
}

async function listView(view = 'open', session = t.sessions.owner) {
  return inboxItemPageSchema.parse(
    await json(await t.call('GET', `/inbox/items?view=${view}&limit=200`, { session })),
  );
}

const itemsOfMessage = async (messageId: string): Promise<InboxItem[]> =>
  (await listView('all')).items
    .filter((item) => item.message.id === messageId)
    .sort((a, b) => a.fileName.localeCompare(b.fileName));

const readReceipt = (id: string): Promise<Receipt | null> => t.inA((ctx) => getReceipt(ctx, id));

/** Delivers a mail, runs the job and the handlers; returns the IDs of the recorded mail. */
async function receive(mail: Parameters<typeof mailWith>[0]): Promise<string> {
  const uid = t.imap.deliver(folder, mailWith(mail));
  await t.fetch(t.bed.workspaces.a, { manual: true });
  await t.deliver();
  const [row] = await t.inA((ctx) =>
    ctx.db
      .select({ id: schema.inboundMessages.id })
      .from(schema.inboundMessages)
      .where(
        and(
          eq(schema.inboundMessages.workspaceId, ctx.workspaceId),
          eq(schema.inboundMessages.folder, folder),
          eq(schema.inboundMessages.uid, uid),
        ),
      ),
  );
  if (!row) throw new Error('mail not recorded');
  return row.id;
}

const countMessages = () =>
  t.inA(
    async (ctx) =>
      (
        await ctx.db
          .select({ id: schema.inboundMessages.id })
          .from(schema.inboundMessages)
          .where(eq(schema.inboundMessages.workspaceId, ctx.workspaceId))
      ).length,
  );

describe('settings', () => {
  it('need a mailbox with IMAP access', async () => {
    const workspace = t.bed.workspaces.b;
    const before = inboxSettingsSchema.parse(
      await json(await t.call('GET', '/inbox/settings', { session: t.sessions.ownerB })),
    );
    expect(before).toEqual({
      imapAvailable: false,
      mailbox: null,
      status: {
        lastFetchAt: null,
        lastSuccessAt: null,
        lastFailure: null,
        pending: false,
        filteredLastRun: 0,
        deferredLastRun: 0,
      },
      filtered: [],
    });
    const refused = await t.call('PUT', '/inbox/settings', {
      session: t.sessions.ownerB,
      body: { enabled: true, folders: ['INBOX'], intervalMinutes: 15 },
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('INBOX_IMAP_MISSING');
    const fetch = await t.call('POST', '/inbox/fetch', { session: t.sessions.ownerB });
    expect(fetch.status).toBe(409);
    expect((await errorOf(fetch)).code).toBe('INBOX_IMAP_MISSING');
    // Without IMAP the job does nothing.
    await t.fetch(workspace, { manual: true });
    expect(t.imap.sessions.filter((session) => session.username === 'b@billjack.example')).toEqual(
      [],
    );
  });

  it('are saved with an event and an audit entry without folder names', async () => {
    const saved = await saveSettings({
      enabled: true,
      folders: [folder, 'INBOX'],
      intervalMinutes: 60,
    });
    expect(saved.imapAvailable).toBe(true);
    expect(saved.mailbox).toMatchObject({
      enabled: true,
      folders: [folder, 'INBOX'],
      intervalMinutes: 60,
    });
    const events = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.workspaceId, ctx.workspaceId),
            eq(schema.outboxEvents.type, 'inbox.settings_saved'),
          ),
        ),
    );
    const last = events.at(-1);
    expect(last?.payload).toMatchObject({ enabled: true, folderCount: 2, intervalMinutes: 60 });
    expect(JSON.stringify(events)).not.toContain(folder);
    await t.bed.settle();
    const audit = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.workspaceId, ctx.workspaceId),
            eq(schema.auditLog.entityType, 'inbound_mailbox'),
          ),
        ),
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toContain(folder);
  });

  it('validate folders and interval', async () => {
    for (const body of [
      { enabled: true, folders: [], intervalMinutes: 15 },
      { enabled: true, folders: ['INBOX', 'INBOX'], intervalMinutes: 15 },
      { enabled: true, folders: ['A\nB'], intervalMinutes: 15 },
      { enabled: true, folders: ['A', 'B', 'C', 'D', 'E', 'F'], intervalMinutes: 15 },
      { enabled: true, folders: ['INBOX'], intervalMinutes: 7 },
    ]) {
      const response = await t.call('PUT', '/inbox/settings', { session: t.sessions.owner, body });
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
  });

  it('switched off: "jetzt abrufen" is refused and the job reads nothing', async () => {
    await saveSettings({ enabled: false, folders: [folder], intervalMinutes: 15 });
    const refused = await t.call('POST', '/inbox/fetch', { session: t.sessions.owner });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('INBOX_DISABLED');
    const sessions = t.imap.sessions.length;
    await t.fetch(t.bed.workspaces.a, { manual: true });
    expect(t.imap.sessions).toHaveLength(sessions);
  });
});

describe('reading the mailbox', () => {
  it('MAIL-08: starts with what arrives from now on and never reads a mail twice', async () => {
    const old = t.imap.deliver(folder, mailWith({ attachments: [] }));
    expect(old).toBeGreaterThan(0);
    await saveSettings({ enabled: true, folders: [folder], intervalMinutes: 15 });
    const before = await countMessages();
    await t.fetch(t.bed.workspaces.a, { manual: true });
    // The mail before the first read of this folder (beforeEach) is new; afterwards nothing.
    expect(await countMessages()).toBe(before + 1);
    await t.fetch(t.bed.workspaces.a, { manual: true });
    await t.fetch(t.bed.workspaces.a, { manual: true });
    expect(await countMessages()).toBe(before + 1);
  });

  it('records a mail with the same Message-ID only once, even in another folder', async () => {
    const other = `${folder}-Kopie`;
    t.imap.folder(other, 7);
    await saveSettings({ enabled: true, folders: [folder, other], intervalMinutes: 15 });
    await t.fetch(t.bed.workspaces.a, { manual: true });
    const before = await countMessages();
    const mail = {
      messageId: `<${uuidv7()}@lieferant.billjack.example>`,
      attachments: [{ name: 'rechnung.pdf', type: 'application/pdf', bytes: pdfBytes() }],
    };
    t.imap.deliver(folder, mailWith(mail));
    t.imap.deliver(other, mailWith(mail));
    await t.fetch(t.bed.workspaces.a, { manual: true });
    expect(await countMessages()).toBe(before + 1);
  });

  it('opens folders read-only and keeps only address, subject and date of a mail', async () => {
    const messageId = await receive({
      from: 'Rechnung@Druckerei.billjack.example',
      subject: 'Ihre Rechnung DM-2027-0142\r\nmit Anhang',
      attachments: [{ name: 'rechnung.pdf', type: 'application/pdf', bytes: pdfBytes() }],
    });
    const [row] = await t.inA((ctx) =>
      ctx.db.select().from(schema.inboundMessages).where(eq(schema.inboundMessages.id, messageId)),
    );
    expect(row).toMatchObject({
      fromAddress: 'rechnung@druckerei.billjack.example',
      subject: 'Ihre Rechnung DM-2027-0142 mit Anhang',
      sentAt: new Date('2027-02-05T09:30:00Z'),
      folder,
    });
    // The stand-in only offers reading; the reader opened the folders (EXAMINE) and nothing else.
    expect(t.imap.opened).toContain(folder);
    expect(t.imap.sessions.at(-1)).toEqual({
      target: {
        address: '203.0.114.11',
        port: 993,
        security: 'tls',
        servername: 'imap.billjack.example',
      },
      username: 'hallo@billjack.example',
    });
  });

  it('runs through the job queue without a transaction around the network', async () => {
    t.imap.deliver(
      folder,
      mailWith({ attachments: [{ name: 'a.pdf', type: 'application/pdf', bytes: pdfBytes() }] }),
    );
    const before = await countMessages();
    const queued = inboxFetchResponseSchema.parse(
      await json(await t.call('POST', '/inbox/fetch', { session: t.sessions.member }), 202),
    );
    expect(queued.status.pending).toBe(true);
    await t.bed.settle();
    expect(await countMessages()).toBe(before + 1);
    const settings = inboxSettingsSchema.parse(
      await json(await t.call('GET', '/inbox/settings', { session: t.sessions.owner })),
    );
    expect(settings.status).toMatchObject({ pending: false, lastFailure: null });
    expect(settings.status.lastSuccessAt).not.toBeNull();
  });

  it('reads on the interval only, unless asked to', async () => {
    await saveSettings({ enabled: true, folders: [folder], intervalMinutes: 60 });
    await t.fetch(t.bed.workspaces.a, { manual: true });
    const sessions = t.imap.sessions.length;
    await t.fetch(); // cron tick right after: not due
    expect(t.imap.sessions).toHaveLength(sessions);
    t.bed.clock.set(new Date(t.bed.clock.now().getTime() + 61 * 60_000).toISOString());
    await t.fetch();
    expect(t.imap.sessions).toHaveLength(sessions + 1);
  });

  it('starts a folder anew on another IMAP user (another mailbox)', async () => {
    const [account] = await t.inA((ctx) =>
      ctx.db
        .select({ id: schema.mailAccounts.id })
        .from(schema.mailAccounts)
        .where(eq(schema.mailAccounts.workspaceId, ctx.workspaceId)),
    );
    if (!account) throw new Error('no account');
    t.imap.deliver(folder, mailWith({ attachments: [] }));
    await changeImapUser(t, t.bed.workspaces.a, account.id, 'neu@billjack.example');
    const before = await countMessages();
    await t.fetch(t.bed.workspaces.a, { manual: true });
    expect(await countMessages()).toBe(before);
    await changeImapUser(t, t.bed.workspaces.a, account.id, 'hallo@billjack.example');
    await t.fetch(t.bed.workspaces.a, { manual: true });
  });

  it('records a failure once per kind, on the worklist, without the password anywhere', async () => {
    t.imap.fail = new MailTransportError('auth_failed', 'LOGIN failed', true);
    await t.fetch(t.bed.workspaces.a, { manual: true });
    await t.fetch(t.bed.workspaces.a, { manual: true });
    const settings = inboxSettingsSchema.parse(
      await json(await t.call('GET', '/inbox/settings', { session: t.sessions.owner })),
    );
    expect(settings.status.lastFailure).toEqual({ kind: 'auth_failed', detail: 'LOGIN failed' });
    const failures = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.workspaceId, ctx.workspaceId),
            eq(schema.outboxEvents.type, 'inbox.fetch_failed'),
          ),
        ),
    );
    expect(failures.length).toBeGreaterThanOrEqual(1);
    expect(failures.at(-1)?.payload).toMatchObject({ failure: 'auth_failed' });
    const items = await t.inA((ctx) => inboxWorkItems.load(ctx));
    expect(items.map((item) => item.kind)).toContain('inbox_fetch_failed');

    t.imap.fail = null;
    await t.fetch(t.bed.workspaces.a, { manual: true });
    const fixed = inboxSettingsSchema.parse(
      await json(await t.call('GET', '/inbox/settings', { session: t.sessions.owner })),
    );
    expect(fixed.status.lastFailure).toBeNull();
    expect(t.bed.logLines.join('\n')).not.toContain(INBOX_IMAP_PASSWORD);
    const everything = await t.inA((ctx) => ctx.db.select().from(schema.outboxEvents));
    expect(JSON.stringify(everything)).not.toContain(INBOX_IMAP_PASSWORD);
  });
});

describe('attachments to drafts', () => {
  it('RCP-15: PDF, EXE named .pdf and an XML invoice → 2 drafts and 1 not taken', async () => {
    const messageId = await receive({
      attachments: [
        { name: 'beleg.pdf', type: 'application/pdf', bytes: pdfBytes('Beleg') },
        { name: 'rechnung.pdf', type: 'application/pdf', bytes: exeBytes() },
        { name: 'xrechnung.xml', type: 'application/xml', bytes: CII_XML() },
      ],
    });
    const items = await itemsOfMessage(messageId);
    expect(items.map((item) => [item.fileName, item.state, item.skipReason])).toEqual([
      ['beleg.pdf', 'draft', null],
      ['rechnung.pdf', 'skipped', 'content_not_allowed'],
      ['xrechnung.xml', 'draft', null],
    ]);
    const [pdf, exe, xml] = items;
    expect(exe?.fileId).toBeNull();

    // The PDF: an empty draft from a mail – the AI may read it (source `email`).
    const fromPdf = await readReceipt(pdf?.receiptId ?? '');
    expect(fromPdf).toMatchObject({ status: 'draft', source: 'email', items: [] });
    expect(fromPdf?.file?.mime).toBe('application/pdf');

    // R-KU-05 / R-BEL-04: the e-invoice fills the draft to the cent; the XML is the original.
    expect(xml?.eInvoice).toEqual({ syntax: 'cii', embedded: false });
    expect(xml?.findings).toEqual([]);
    const fromXml = await readReceipt(xml?.receiptId ?? '');
    expect(fromXml).toMatchObject({
      status: 'draft',
      source: 'e_invoice',
      direction: 'expense',
      number: 'DM-2027-0142',
      receiptDate: '2027-02-05',
      dueDate: '2027-02-19',
      serviceDate: '2027-02-03',
      counterpartyName: 'Druckerei Morgenrot GmbH',
      grossCents: 15091,
    });
    expect(fromXml?.items.map((line) => [line.amountCents, line.statedTax])).toEqual([
      [10591, { rateBp: 1900, cents: 1691 }],
      [4500, { rateBp: 700, cents: 294 }],
    ]);
    expect(fromXml?.file?.mime).toBe('application/xml');
    expect(fromXml?.file?.sizeBytes).toBe(CII_XML().length);
  });

  it('R-BEL-09: a ZUGFeRD PDF fills the draft from its embedded UBL, period instead of day', async () => {
    const messageId = await receive({
      attachments: [{ name: 'hybrid.pdf', type: 'application/pdf', bytes: zugferdPdf(UBL_XML()) }],
    });
    const [item] = await itemsOfMessage(messageId);
    expect(item?.eInvoice).toEqual({ syntax: 'ubl', embedded: true });
    const receipt = await readReceipt(item?.receiptId ?? '');
    expect(receipt).toMatchObject({
      source: 'e_invoice',
      number: 'KL-27-011',
      serviceDate: null,
      servicePeriodStart: '2027-01-01',
      servicePeriodEnd: '2027-01-31',
      grossCents: 28560,
    });
    // The PDF is the original that was kept, unchanged (R-BEL-02).
    expect(receipt?.file?.mime).toBe('application/pdf');
  });

  it('finds the seller by the IBAN of the invoice when exactly one contact has it', async () => {
    const contactId = uuidv7();
    await t.inA(async (ctx) => {
      await ctx.db.insert(schema.contacts).values({
        id: contactId,
        workspaceId: ctx.workspaceId,
        number: null,
        kind: 'organization',
        roles: ['supplier'],
        organizationName: 'Druckerei Morgenrot GmbH',
        isBusiness: true,
        displayName: 'Druckerei Morgenrot GmbH',
      });
      await ctx.db.insert(schema.contactBankAccounts).values({
        workspaceId: ctx.workspaceId,
        contactId,
        iban: 'DE89370400440532013000',
      });
    });
    const messageId = await receive({
      attachments: [{ name: 'x.xml', type: 'text/xml', bytes: CII_XML() }],
    });
    const [item] = await itemsOfMessage(messageId);
    expect((await readReceipt(item?.receiptId ?? ''))?.contactId).toBe(contactId);
  });

  it('refuses an XML with an external entity without loading it', async () => {
    const hostile = new TextEncoder().encode(
      '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "http://intern.billjack.example/geheim">]><r>&x;</r>',
    );
    const messageId = await receive({
      attachments: [{ name: 'rechnung.xml', type: 'application/xml', bytes: hostile }],
    });
    const [item] = await itemsOfMessage(messageId);
    expect(item).toMatchObject({
      state: 'skipped',
      skipReason: 'content_not_allowed',
      fileId: null,
    });
  });

  it('an XML that is no e-invoice becomes a plain draft with a hint', async () => {
    const messageId = await receive({
      attachments: [
        {
          name: 'daten.xml',
          type: 'application/xml',
          bytes: new TextEncoder().encode('<a><b>1</b></a>'),
        },
      ],
    });
    const [item] = await itemsOfMessage(messageId);
    expect(item).toMatchObject({ state: 'draft', findings: ['unreadable'], eInvoice: null });
    expect((await readReceipt(item?.receiptId ?? ''))?.source).toBe('email');
  });

  it('takes at most ten attachments; archives and other types are listed with their reason', async () => {
    const pdfs = Array.from({ length: 11 }, (_, index) => ({
      name: `beleg-${String(index).padStart(2, '0')}.pdf`,
      type: 'application/pdf',
      bytes: pdfBytes(`Beleg ${String(index)}`),
    }));
    const messageId = await receive({
      attachments: [
        { name: 'archiv.zip', type: 'application/zip', bytes: pdfBytes() },
        { name: 'notiz.docx', type: 'application/msword', bytes: pdfBytes() },
        ...pdfs,
      ],
    });
    const items = await itemsOfMessage(messageId);
    const reasons = items.map((item) => item.skipReason);
    expect(reasons.filter((reason) => reason === 'archive')).toHaveLength(1);
    expect(reasons.filter((reason) => reason === 'type_not_supported')).toHaveLength(1);
    expect(reasons.filter((reason) => reason === 'too_many_attachments')).toHaveLength(3);
    expect(items.filter((item) => item.state === 'draft')).toHaveLength(8);
  });

  it('makes each draft once, however often the event comes', async () => {
    const messageId = await receive({
      attachments: [{ name: 'beleg.pdf', type: 'application/pdf', bytes: pdfBytes('einmal') }],
    });
    await t.deliver();
    const drafts = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.inboundAttachments)
        .where(eq(schema.inboundAttachments.messageId, messageId)),
    );
    expect(drafts).toHaveLength(1);
    const receipts = await t.inA((ctx) =>
      ctx.db
        .select({ id: schema.receipts.id })
        .from(schema.receipts)
        .where(eq(schema.receipts.fileId, drafts[0]?.fileId ?? uuidv7())),
    );
    expect(receipts).toHaveLength(1);
  });
});

describe('the list "Eingang"', () => {
  it('shows tabs with counts; a foreign workspace sees nothing', async () => {
    const messageId = await receive({
      attachments: [{ name: 'beleg.pdf', type: 'application/pdf', bytes: pdfBytes('liste') }],
    });
    const [item] = await itemsOfMessage(messageId);
    const open = await listView('open');
    expect(open.items.map((entry) => entry.id)).toContain(item?.id);
    expect(open.counts.open).toBeGreaterThanOrEqual(1);

    const foreign = await listView('all', t.sessions.ownerB);
    expect(foreign.items).toEqual([]);
    expect(foreign.counts).toEqual({ open: 0, skipped: 0, done: 0 });
    for (const path of [`/inbox/items/${item?.id ?? ''}`, `/inbox/items/${item?.id ?? ''}/file`]) {
      const response = await t.call('GET', path, { session: t.sessions.ownerB });
      expect(response.status, path).toBe(404);
    }
    const dismiss = await t.call('POST', `/inbox/items/${item?.id ?? ''}/dismiss`, {
      session: t.sessions.ownerB,
    });
    expect(dismiss.status).toBe(404);
  });

  it('pages with an opaque cursor bound to its tab', async () => {
    await receive({
      attachments: [
        { name: 'a.pdf', type: 'application/pdf', bytes: pdfBytes('a') },
        { name: 'b.pdf', type: 'application/pdf', bytes: pdfBytes('b') },
      ],
    });
    const first = inboxItemPageSchema.parse(
      await json(
        await t.call('GET', '/inbox/items?view=all&limit=1', { session: t.sessions.owner }),
      ),
    );
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeDefined();
    const second = inboxItemPageSchema.parse(
      await json(
        await t.call('GET', `/inbox/items?view=all&limit=1&cursor=${first.nextCursor ?? ''}`, {
          session: t.sessions.owner,
        }),
      ),
    );
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    const wrongTab = await t.call(
      'GET',
      `/inbox/items?view=open&limit=1&cursor=${first.nextCursor ?? ''}`,
      { session: t.sessions.owner },
    );
    expect(wrongTab.status).toBe(400);
  });

  it('delivers the original only through the safe file delivery', async () => {
    const messageId = await receive({
      attachments: [{ name: 'beleg.pdf', type: 'application/pdf', bytes: pdfBytes('datei') }],
    });
    const [item] = await itemsOfMessage(messageId);
    const response = await t.call('GET', `/inbox/items/${item?.id ?? ''}/file`, {
      session: t.sessions.readonly,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pdfBytes('datei'));
  });

  it('discarding an entry discards its draft; twice is a state conflict', async () => {
    const messageId = await receive({
      attachments: [{ name: 'beleg.pdf', type: 'application/pdf', bytes: pdfBytes('weg') }],
    });
    const [item] = await itemsOfMessage(messageId);
    const receiptId = item?.receiptId ?? '';
    const dismissed = inboxItemResponseSchema.parse(
      await json(
        await t.call('POST', `/inbox/items/${item?.id ?? ''}/dismiss`, {
          session: t.sessions.member,
        }),
      ),
    );
    expect(dismissed.item).toMatchObject({ state: 'discarded', receiptId: null });
    expect(await readReceipt(receiptId)).toBeNull();
    await t.deliver();
    const again = await t.call('POST', `/inbox/items/${item?.id ?? ''}/dismiss`, {
      session: t.sessions.owner,
    });
    expect(again.status).toBe(409);
    const error = await errorOf(again);
    expect(error.code).toBe('INBOX_ITEM_STATE_CONFLICT');
    expect(inboxItemStateConflictDetailsSchema.parse(error.details)).toEqual({
      state: 'discarded',
    });
  });

  it('follows its receipt: discarded in receipts, finalized there', async () => {
    const messageId = await receive({
      attachments: [
        { name: 'a-weg.pdf', type: 'application/pdf', bytes: pdfBytes('folgt-1') },
        { name: 'b-fest.xml', type: 'application/xml', bytes: CII_XML() },
      ],
    });
    const [discard, keep] = await itemsOfMessage(messageId);
    await t.inA((ctx) => discardReceiptDraft(ctx, discard?.receiptId ?? ''));
    const categories = await t.inA((ctx) => listCategories(ctx, { direction: 'expense' }));
    const office = categories.find((category) => category.key === 'office_supplies');
    if (!office) throw new Error('no category');
    const receiptId = keep?.receiptId ?? '';
    await finalizeReceipt(t, receiptId, office.id);
    await t.deliver();

    const after = await itemsOfMessage(messageId);
    expect(after.map((entry) => [entry.state, entry.receiptId])).toEqual([
      ['discarded', null],
      ['finalized', receiptId],
    ]);
    const refused = await t.call('POST', `/inbox/items/${keep?.id ?? ''}/dismiss`, {
      session: t.sessions.owner,
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ state: 'finalized' });
  });
});

describe('worklist', () => {
  it('PLT-05: names how many entries wait for review – counts only', async () => {
    await receive({
      attachments: [{ name: 'beleg.pdf', type: 'application/pdf', bytes: pdfBytes('arbeit') }],
    });
    const items = await t.inA((ctx) => inboxWorkItems.load(ctx));
    const review = items.find((item) => item.kind === 'inbox_review');
    expect(review).toMatchObject({ severity: 'info', href: '/receipts/inbox' });
    expect(review?.title).toMatch(/^\d+ Eingänge? warte[nt]? auf Prüfung$/u);
    expect(inboxWorkItems.permission).toBe('read');
    const foreign = await t.inA((ctx) => inboxWorkItems.load(ctx), t.bed.workspaces.b);
    expect(foreign).toEqual([]);
  });
});

describe('access', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/inbox/settings'],
    ['PUT', '/inbox/settings', { enabled: true, folders: ['INBOX'], intervalMinutes: 15 }],
    ['POST', '/inbox/fetch'],
    ['GET', '/inbox/items'],
    ['GET', `/inbox/items/${uuidv7()}`],
    ['GET', `/inbox/items/${uuidv7()}/file`],
    ['POST', `/inbox/items/${uuidv7()}/dismiss`],
  ];

  it('refuses every route without a session', async () => {
    for (const [method, path, body] of routes) {
      const response = await t.call(method, path, { session: null, body });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('settings need manage, fetching and discarding need write, the list needs read', async () => {
    for (const [method, path, body] of routes.slice(0, 2)) {
      const response = await t.call(method, path, { session: t.sessions.member, body });
      expect(response.status, `${method} ${path}`).toBe(403);
    }
    for (const [method, path] of [
      ['POST', '/inbox/fetch'],
      ['POST', `/inbox/items/${uuidv7()}/dismiss`],
    ] as const) {
      const response = await t.call(method, path, { session: t.sessions.readonly });
      expect(response.status, `${method} ${path}`).toBe(403);
    }
    const list = await t.call('GET', '/inbox/items', { session: t.sessions.readonly });
    expect(list.status).toBe(200);
    const unknown = await t.call('GET', `/inbox/items/${uuidv7()}`, {
      session: t.sessions.readonly,
    });
    expect(unknown.status).toBe(404);
    const invalid = await t.call('GET', '/inbox/items/kein-id', { session: t.sessions.readonly });
    expect(invalid.status).toBe(400);
    const badView = await t.call('GET', '/inbox/items?view=alles', { session: t.sessions.owner });
    expect(badView.status).toBe(400);
  });
});
