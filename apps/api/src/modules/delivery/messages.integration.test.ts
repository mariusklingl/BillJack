// Sending documents through the routes and the job (MAIL-02, MAIL-04, R-RE-09, R-RE-10): the
// dialog's starting point, the queue, exactly the stored PDF attached (hash), retries with a
// visible reason, "send again" as a new message, and the roles.
import { createHash } from 'node:crypto';
import {
  mailComposeSchema,
  mailEvents,
  mailMessageListResponseSchema,
  mailMessageSchema,
  type Invoice,
  type MailMessage,
  type Offer,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MailTransportError } from '../../kernel/index.ts';
import { deliverMessage, letterRetainUntil } from './deliver.ts';
import { getDunningNotice } from '../dunning/public.ts';
import { getOffer } from '../offers/public.ts';
import { sendDocument } from './messages.ts';
import { canAutoSend, listMessages } from './public.ts';
import {
  createContact,
  draftInvoice,
  dunningNotice,
  errorOf,
  finalizedInvoice,
  finalizedOffer,
  IMAP_PASSWORD,
  readInvoice,
  setUpCompany,
  setUpMailbox,
  SMTP_PASSWORD,
  startDeliveryBed,
  type DeliveryBed,
} from './testing.ts';

let t: DeliveryBed;
let contactId: string;
let invoice: Invoice;

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

beforeAll(async () => {
  t = await startDeliveryBed();
  await setUpCompany(t, t.bed.workspaces.a);
  await setUpCompany(t, t.bed.workspaces.b);
  contactId = await createContact(t, t.bed.workspaces.a);
  invoice = await finalizedInvoice(t, t.bed.workspaces.a, contactId);
}, 180_000);

afterAll(async () => {
  await t?.close();
});

beforeEach(async () => {
  t.control.sendFailure = null;
  t.imap.fail = null;
  await t.mailpit.clear();
});

const entityOf = (id: string) => ({ type: 'invoice' as const, id });

const sendBody = (id: string, overrides: Record<string, unknown> = {}) => ({
  entity: entityOf(id),
  to: ['buchhaltung@holzwerk.example'],
  cc: [],
  bcc: [],
  subject: 'Rechnung zur Website-Pflege',
  body: 'Guten Tag,\n\nanbei die Rechnung.\n\nViele Grüße\nJana Petersen',
  ...overrides,
});

async function send(body: unknown, session = t.sessions.owner): Promise<MailMessage> {
  const response = await t.call('POST', '/delivery/messages', { session, body });
  const json: unknown = await response.json();
  expect(response.status, JSON.stringify(json)).toBe(202);
  return mailMessageSchema.parse(json);
}

async function messageOf(id: string): Promise<MailMessage> {
  const list = await t.call('GET', `/delivery/messages?entityType=invoice&entityId=${invoice.id}`, {
    session: t.sessions.readonly,
  });
  const found = mailMessageListResponseSchema
    .parse(await list.json())
    .items.find((m) => m.id === id);
  if (!found) throw new Error('message not in the log');
  return found;
}

const deliver = (messageId: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => deliverMessage(ctx, t.deps, messageId));

const eventsOf = async (type: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
    ctx.db
      .select()
      .from(schema.outboxEvents)
      .where(
        and(
          eq(schema.outboxEvents.workspaceId, ctx.workspaceId),
          eq(schema.outboxEvents.type, type),
        ),
      ),
  );

describe('without a tested mailbox', () => {
  it('compose names the blockers; sending is refused with MAIL_ACCOUNT_MISSING', async () => {
    const response = await t.call(
      'GET',
      `/delivery/compose?entityType=invoice&entityId=${invoice.id}`,
      { session: t.sessions.member },
    );
    const compose = mailComposeSchema.parse(await response.json());
    expect(compose.blockers).toEqual(['no_account']);
    expect(compose.from).toBeNull();

    const refused = await t.call('POST', '/delivery/messages', {
      session: t.sessions.owner,
      body: sendBody(invoice.id),
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('MAIL_ACCOUNT_MISSING');
  });

  it('R-ABO-04: automatic sending is not possible', async () => {
    expect(await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => canAutoSend(ctx, contactId))).toBe(
      false,
    );
  });

  it('an untested mailbox refuses sending with MAIL_ACCOUNT_NOT_VERIFIED', async () => {
    const { mailpitAccount } = await import('./testing.ts');
    await t.call('PUT', '/delivery/account', {
      session: t.sessions.owner,
      body: mailpitAccount(t),
    });
    const refused = await t.call('POST', '/delivery/messages', {
      session: t.sessions.owner,
      body: sendBody(invoice.id),
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('MAIL_ACCOUNT_NOT_VERIFIED');
    const compose = mailComposeSchema.parse(
      await (
        await t.call('GET', `/delivery/compose?entityType=invoice&entityId=${invoice.id}`, {
          session: t.sessions.owner,
        })
      ).json(),
    );
    expect(compose.blockers).toEqual(['account_not_verified']);
  });
});

describe('with a tested mailbox', () => {
  beforeAll(async () => {
    await setUpMailbox(t, t.sessions.owner, { bccSelf: true });
  });

  it('compose: recipient from the contact, own copy as Bcc, template with placeholders', async () => {
    const response = await t.call(
      'GET',
      `/delivery/compose?entityType=invoice&entityId=${invoice.id}`,
      { session: t.sessions.member },
    );
    expect(response.status).toBe(200);
    const compose = mailComposeSchema.parse(await response.json());
    expect(compose).toMatchObject({
      blockers: [],
      from: { name: 'Nordlicht Webstudio', email: 'hallo@billjack.example' },
      to: ['buchhaltung@holzwerk.example'],
      bcc: ['hallo@billjack.example'],
      attachment: { name: invoice.pdf?.name, sizeBytes: invoice.pdf?.sizeBytes },
    });
    expect(compose.subject).toContain(invoice.number ?? 'missing');
    expect(compose.body).toContain('Guten Tag');
    expect(compose.body).toContain('255,00');
    expect(compose.body).not.toMatch(/\{\{/);
  });

  it('compose of a draft says not_finalized; a foreign document is 404; read-only is 403', async () => {
    const draft = await draftInvoice(t, t.bed.workspaces.a, contactId);
    const compose = mailComposeSchema.parse(
      await (
        await t.call('GET', `/delivery/compose?entityType=invoice&entityId=${draft.id}`, {
          session: t.sessions.owner,
        })
      ).json(),
    );
    expect(compose.blockers).toEqual(['not_finalized']);
    expect(compose.attachment).toBeNull();
    const foreign = await t.call(
      'GET',
      `/delivery/compose?entityType=invoice&entityId=${invoice.id}`,
      { session: t.sessions.ownerB },
    );
    expect(foreign.status).toBe(404);
    const readonly = await t.call(
      'GET',
      `/delivery/compose?entityType=invoice&entityId=${invoice.id}`,
      { session: t.sessions.readonly },
    );
    expect(readonly.status).toBe(403);
    expect(
      (await t.call('GET', `/delivery/compose?entityType=invoice&entityId=${invoice.id}`)).status,
    ).toBe(401);
    const invalid = await t.call('GET', '/delivery/compose?entityType=offer&entityId=x', {
      session: t.sessions.owner,
    });
    expect(invalid.status).toBe(400);
  });

  it('R-RE-09: sends exactly the stored PDF, files a copy and marks the invoice as sent', async () => {
    const queued = await send(
      sendBody(invoice.id, { bcc: ['hallo@billjack.example'] }),
      t.sessions.member,
    );
    expect(queued).toMatchObject({ status: 'queued', attempts: 0, createdByName: 'Tom Berger' });
    expect(queued.attachment.sha256).toBe(invoice.pdf?.sha256);

    await t.bed.settle();
    const sent = await messageOf(queued.id);
    expect(sent).toMatchObject({ status: 'sent', attempts: 1, archive: 'stored', failure: null });

    const [arrived] = await t.mailpit.messages();
    expect(arrived?.Subject).toBe('Rechnung zur Website-Pflege');
    const [attachment] = await t.mailpit.attachments(arrived?.ID ?? '');
    expect(sha256(attachment?.bytes ?? new Uint8Array())).toBe(invoice.pdf?.sha256);
    expect(arrived?.Bcc?.map((entry) => entry.Address)).toEqual(['hallo@billjack.example']);

    const filed = t.imap.appended.at(-1);
    expect(filed?.folder).toBe('Gesendet');
    expect(Buffer.from(filed?.raw ?? new Uint8Array()).toString('utf8')).toContain(
      `Message-ID: ${sent.messageId}`,
    );

    const reread = await readInvoice(t, t.bed.workspaces.a, invoice.id);
    expect(reread?.firstSentAt).toBe('2027-03-05T09:30:00.000Z');
    expect((await eventsOf(mailEvents.MailSent.type)).length).toBeGreaterThanOrEqual(1);

    const row = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.mailMessages).where(eq(schema.mailMessages.id, sent.id)),
    );
    expect(row[0]?.retainUntil).toBe(letterRetainUntil('2027-03-05'));
    expect(row[0]?.retainUntil).toBe('2033-12-31');
  });

  it('with a token a document goes only to the address stored at the contact or to the mailbox itself', async () => {
    // What a script or an MCP client does through `POST /delivery/messages` with the scope `send`.
    const withToken = (body: ReturnType<typeof sendBody>) =>
      t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        sendDocument(
          {
            ...ctx,
            actor: {
              kind: 'api_token',
              userId: t.bed.users.owner.id,
              tokenId: uuidv7(),
              scopes: ['send'],
            },
          },
          body,
        ),
      );
    for (const field of ['to', 'cc', 'bcc'] as const) {
      await expect(
        withToken(sendBody(invoice.id, { [field]: ['fremd@anderswo.example'] })),
      ).rejects.toMatchObject({ status: 422, code: 'MAIL_RECIPIENT_NOT_ON_RECORD' });
    }
    const queued = await withToken(
      sendBody(invoice.id, {
        to: ['Buchhaltung@Holzwerk.example'],
        bcc: ['hallo@billjack.example'],
      }),
    );
    expect(queued.status).toBe('queued');
    await t.bed.settle();
  });

  it('neutralizes a line break in the subject (header injection)', async () => {
    const queued = await send(
      sendBody(invoice.id, { subject: 'Rechnung\r\nBcc: fremd@angreifer.example' }),
    );
    expect(queued.subject).toBe('Rechnung Bcc: fremd@angreifer.example');
    await t.bed.settle();
    const [arrived] = await t.mailpit.messages();
    expect(arrived?.Bcc ?? []).toEqual([]);
    expect(arrived?.To.map((entry) => entry.Address)).toEqual(['buchhaltung@holzwerk.example']);
  });

  it('refuses invalid recipients and more than ten', async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `k${String(i)}@billjack.example`);
    for (const body of [
      sendBody(invoice.id, { to: eleven }),
      sendBody(invoice.id, { to: ['keine adresse'] }),
      sendBody(invoice.id, { to: ['a@billjack.example\r\nBcc: b@billjack.example'] }),
      sendBody(invoice.id, { to: [] }),
      sendBody(invoice.id, { subject: '' }),
    ]) {
      const response = await t.call('POST', '/delivery/messages', {
        session: t.sessions.owner,
        body,
      });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
  });

  it('refuses drafts, foreign documents, read-only members and missing sessions', async () => {
    const draft = await draftInvoice(t, t.bed.workspaces.a, contactId);
    const notFinal = await t.call('POST', '/delivery/messages', {
      session: t.sessions.owner,
      body: sendBody(draft.id),
    });
    expect(notFinal.status).toBe(409);
    expect((await errorOf(notFinal)).code).toBe('MAIL_DOCUMENT_NOT_FINALIZED');
    const foreign = await t.call('POST', '/delivery/messages', {
      session: t.sessions.ownerB,
      body: sendBody(invoice.id),
    });
    expect([404, 409]).toContain(foreign.status);
    const readonly = await t.call('POST', '/delivery/messages', {
      session: t.sessions.readonly,
      body: sendBody(invoice.id),
    });
    expect(readonly.status).toBe(403);
    expect(
      (await t.call('POST', '/delivery/messages', { body: sendBody(invoice.id) })).status,
    ).toBe(401);
  });

  it('a foreign document is 404 also when the other workspace has a mailbox', async () => {
    await setUpMailbox(t, t.sessions.ownerB);
    const foreign = await t.call('POST', '/delivery/messages', {
      session: t.sessions.ownerB,
      body: sendBody(invoice.id),
    });
    expect(foreign.status).toBe(404);
    const log = await t.call(
      'GET',
      `/delivery/messages?entityType=invoice&entityId=${invoice.id}`,
      {
        session: t.sessions.ownerB,
      },
    );
    expect(log.status).toBe(404);
  });

  it('the log is readable for read-only members and needs a session', async () => {
    const response = await t.call(
      'GET',
      `/delivery/messages?entityType=invoice&entityId=${invoice.id}`,
      { session: t.sessions.readonly },
    );
    expect(response.status).toBe(200);
    const { items } = mailMessageListResponseSchema.parse(await response.json());
    expect(items.length).toBeGreaterThan(0);
    expect(JSON.stringify(items)).not.toContain(SMTP_PASSWORD);
    expect(
      (await t.call('GET', `/delivery/messages?entityType=invoice&entityId=${invoice.id}`)).status,
    ).toBe(401);
    const invalid = await t.call('GET', '/delivery/messages?entityType=invoice&entityId=kaputt', {
      session: t.sessions.readonly,
    });
    expect(invalid.status).toBe(400);
  });

  it('retries a passing failure with growing pauses and gives up after six attempts', async () => {
    t.control.sendFailure = new MailTransportError('timeout', null, false);
    const queued = await send(sendBody(invoice.id));
    await t.bed.settle();
    let message = await messageOf(queued.id);
    expect(message).toMatchObject({
      status: 'queued',
      attempts: 1,
      failure: { kind: 'timeout', detail: null },
    });
    expect(message.nextAttemptAt).toBe('2027-03-05T09:31:00.000Z');

    for (let attempt = 2; attempt <= 5; attempt += 1) {
      expect(await deliver(queued.id)).toBe('retry');
    }
    expect(await deliver(queued.id)).toBe('failed');
    message = await messageOf(queued.id);
    expect(message).toMatchObject({ status: 'failed', attempts: 6, nextAttemptAt: null });
    expect(message.failure?.kind).toBe('timeout');
    expect(await deliver(queued.id)).toBe('skipped');
    expect((await eventsOf(mailEvents.MailFailed.type)).length).toBeGreaterThanOrEqual(1);
    expect((await eventsOf(mailEvents.MailRetryScheduled.type)).length).toBeGreaterThanOrEqual(5);
  });

  it('gives up at once on a permanent refusal and shows the reason without the password', async () => {
    t.control.sendFailure = new MailTransportError(
      'auth_failed',
      '535 5.7.8 Authentication failed',
      true,
    );
    const queued = await send(sendBody(invoice.id));
    await t.bed.settle();
    const message = await messageOf(queued.id);
    expect(message).toMatchObject({
      status: 'failed',
      attempts: 1,
      failure: { kind: 'auth_failed', detail: '535 5.7.8 Authentication failed' },
    });
    expect(JSON.stringify(message)).not.toContain(SMTP_PASSWORD);
  });

  it('"send again" creates a new message; the old one stays as it was', async () => {
    t.control.sendFailure = new MailTransportError('recipient_rejected', '550 unknown user', true);
    const failed = await send(sendBody(invoice.id));
    await t.bed.settle();
    t.control.sendFailure = null;

    const response = await t.call('POST', `/delivery/messages/${failed.id}/resend`, {
      session: t.sessions.member,
    });
    expect(response.status).toBe(202);
    const again = mailMessageSchema.parse(await response.json());
    expect(again.id).not.toBe(failed.id);
    expect(again).toMatchObject({
      status: 'queued',
      resendOfId: failed.id,
      subject: failed.subject,
    });
    await t.bed.settle();
    expect((await messageOf(again.id)).status).toBe('sent');
    expect(await messageOf(failed.id)).toMatchObject({
      status: 'failed',
      failure: { kind: 'recipient_rejected' },
    });
  });

  it('"send again" is refused while the message is still queued, for read-only and abroad', async () => {
    t.control.sendFailure = new MailTransportError('timeout', null, false);
    const pending = await send(sendBody(invoice.id));
    await t.bed.settle();
    const refused = await t.call('POST', `/delivery/messages/${pending.id}/resend`, {
      session: t.sessions.owner,
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).code).toBe('MAIL_MESSAGE_PENDING');
    expect(
      (
        await t.call('POST', `/delivery/messages/${pending.id}/resend`, {
          session: t.sessions.readonly,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.call('POST', `/delivery/messages/${pending.id}/resend`, {
          session: t.sessions.ownerB,
        })
      ).status,
    ).toBe(404);
    expect((await t.call('POST', `/delivery/messages/${pending.id}/resend`)).status).toBe(401);
    expect(
      (await t.call('POST', '/delivery/messages/kaputt/resend', { session: t.sessions.owner }))
        .status,
    ).toBe(400);
  });

  it('a filing failure in IMAP does not fail the delivery', async () => {
    t.imap.fail = new MailTransportError('folder_failed', null, true);
    const queued = await send(sendBody(invoice.id));
    await t.bed.settle();
    expect(await messageOf(queued.id)).toMatchObject({ status: 'sent', archive: 'failed' });
    expect(await t.mailpit.messages()).toHaveLength(1);
  });

  it('two workers on the same message send it once', async () => {
    t.control.sendFailure = new MailTransportError('timeout', null, false);
    const queued = await send(sendBody(invoice.id));
    await t.bed.settle();
    t.control.sendFailure = null;
    const before = t.control.sendCount;
    const outcomes = await Promise.all([deliver(queued.id), deliver(queued.id)]);
    expect(outcomes.toSorted()).toEqual(['sent', 'skipped']);
    expect(t.control.sendCount - before).toBe(1);
    expect(await t.mailpit.messages()).toHaveLength(1);
  });

  it('R-ABO-04: automatic sending needs the tested mailbox and a billing e-mail', async () => {
    const without = await createContact(t, t.bed.workspaces.a, null);
    const check = (id: string) =>
      t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => canAutoSend(ctx, id));
    expect(await check(contactId)).toBe(true);
    expect(await check(without)).toBe(false);
    expect(await check('01900000-0000-7000-8000-000000000099')).toBe(false);
    const log = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      listMessages(ctx, entityOf(invoice.id)),
    );
    expect(log.length).toBeGreaterThan(0);
  });

  it('no password ever reaches a log line, an event or the audit log', async () => {
    await t.bed.settle();
    const stored = await t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) =>
      JSON.stringify([
        await ctx.db.select().from(schema.outboxEvents),
        await ctx.db.select().from(schema.auditLog),
        await ctx.db.select().from(schema.mailMessages),
      ]),
    );
    for (const secret of [SMTP_PASSWORD, IMAP_PASSWORD]) {
      expect(stored).not.toContain(secret);
      expect(t.bed.logLines.join('\n')).not.toContain(secret);
    }
  });
});

describe('offers', () => {
  let offer: Offer;

  beforeAll(async () => {
    offer = await finalizedOffer(t, t.bed.workspaces.a, contactId);
  });

  it('compose starts with the offer mail; sending attaches the stored PDF and marks the offer', async () => {
    const response = await t.call(
      'GET',
      `/delivery/compose?entityType=offer&entityId=${offer.id}`,
      { session: t.sessions.member },
    );
    expect(response.status).toBe(200);
    const compose = mailComposeSchema.parse(await response.json());
    expect(compose).toMatchObject({
      blockers: [],
      to: ['buchhaltung@holzwerk.example'],
      attachment: { name: offer.pdf?.name, sizeBytes: offer.pdf?.sizeBytes },
    });
    expect(compose.subject).toBe(`Angebot ${offer.number ?? ''} von Nordlicht Webstudio`);
    expect(compose.body).toContain('1.020,00');
    expect(compose.body).toContain('04.04.2027');
    expect(compose.body).not.toMatch(/\{\{/);

    const queued = await send({
      ...sendBody(offer.id),
      entity: { type: 'offer', id: offer.id },
      subject: compose.subject,
    });
    expect(queued.attachment.sha256).toBe(offer.pdf?.sha256);
    await t.bed.settle();
    const [arrived] = await t.mailpit.messages();
    const [attachment] = await t.mailpit.attachments(arrived?.ID ?? '');
    expect(sha256(attachment?.bytes ?? new Uint8Array())).toBe(offer.pdf?.sha256);
    const reread = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => getOffer(ctx, offer.id));
    expect(reread?.sentAt).toBe('2027-03-05T09:30:00.000Z');

    const log = mailMessageListResponseSchema.parse(
      await (
        await t.call('GET', `/delivery/messages?entityType=offer&entityId=${offer.id}`, {
          session: t.sessions.readonly,
        })
      ).json(),
    );
    expect(log.items.map((m) => m.id)).toEqual([queued.id]);
  });

  it('an offer of another workspace is 404', async () => {
    const foreign = await t.call('GET', `/delivery/compose?entityType=offer&entityId=${offer.id}`, {
      session: t.sessions.ownerB,
    });
    expect(foreign.status).toBe(404);
  });
});

describe('reminder letters', () => {
  it('compose starts with the stored mail of the letter; sending attaches its PDF and marks it', async () => {
    const noticeId = await dunningNotice(t, t.bed.workspaces.a, invoice);
    const compose = mailComposeSchema.parse(
      await (
        await t.call('GET', `/delivery/compose?entityType=dunning_notice&entityId=${noticeId}`, {
          session: t.sessions.member,
        })
      ).json(),
    );
    expect(compose).toMatchObject({
      blockers: [],
      to: ['buchhaltung@holzwerk.example'],
      subject: `Zahlungserinnerung zur Rechnung ${invoice.number ?? ''}`,
    });
    expect(compose.body).toContain('freundliche Erinnerung');
    const queued = await send({
      ...sendBody(noticeId),
      entity: { type: 'dunning_notice', id: noticeId },
    });
    await t.bed.settle();
    const [arrived] = await t.mailpit.messages();
    const [attachment] = await t.mailpit.attachments(arrived?.ID ?? '');
    expect(sha256(attachment?.bytes ?? new Uint8Array())).toBe(queued.attachment.sha256);
    const notice = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      getDunningNotice(ctx, noticeId),
    );
    expect(notice?.sentAt).toBe('2027-03-05T09:30:00.000Z');
    const foreign = await t.call(
      'GET',
      `/delivery/compose?entityType=dunning_notice&entityId=${noticeId}`,
      { session: t.sessions.ownerB },
    );
    expect(foreign.status).toBe(404);
  });
});
