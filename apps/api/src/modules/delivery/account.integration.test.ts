// The mailbox of a workspace through its routes (MAIL-01, MAIL-06, SET-09): passwords go in once
// and are never returned, logged or written in clear; servers are checked against internal
// addresses (SSRF); the connection test speaks German through codes and never shows a password.
import {
  mailAccountResponseSchema,
  mailAccountSchema,
  mailAccountTestResponseSchema,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  errorOf,
  IMAP_PASSWORD,
  mailpitAccount,
  mailpitSmtp,
  SMTP_PASSWORD,
  startDeliveryBed,
  stubImap,
  type DeliveryBed,
} from './testing.ts';

let t: DeliveryBed;

beforeAll(async () => {
  t = await startDeliveryBed();
}, 180_000);

afterAll(async () => {
  await t?.close();
});

const PATH = '/delivery/account';

const everythingStored = async (): Promise<string> => {
  const parts: string[] = [];
  await t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) => {
    parts.push(JSON.stringify(await ctx.db.select().from(schema.mailAccounts)));
    parts.push(JSON.stringify(await ctx.db.select().from(schema.outboxEvents)));
    parts.push(JSON.stringify(await ctx.db.select().from(schema.auditLog)));
  });
  return parts.join('\n');
};

describe('GET/PUT /delivery/account', () => {
  it('answers null before the first save', async () => {
    const response = await t.call('GET', PATH, { session: t.sessions.owner });
    expect(response.status).toBe(200);
    expect(mailAccountResponseSchema.parse(await response.json())).toEqual({ account: null });
  });

  it('needs a password for a new mailbox', async () => {
    const response = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: mailpitAccount(t, {
        smtp: { ...mailpitSmtp(t), password: null },
      }),
    });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { issues: [expect.objectContaining({ path: 'smtp.password' })] },
    });
  });

  it('stores the passwords sealed and returns only "stored: yes"', async () => {
    const response = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: mailpitAccount(t),
    });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    expect(text).not.toContain(SMTP_PASSWORD);
    expect(text).not.toContain(IMAP_PASSWORD);
    const account = mailAccountSchema.parse(JSON.parse(text));
    expect(account).toMatchObject({
      fromEmail: 'hallo@billjack.example',
      smtp: { host: '127.0.0.1', security: 'none', username: 'hallo@billjack.example' },
      hasSmtpSecret: true,
      hasImapSecret: true,
      imap: { sentFolder: 'Gesendet', port: 993 },
      verifiedAt: null,
    });
    const read = await t.call('GET', PATH, { session: t.sessions.owner });
    expect(await read.text()).not.toContain(SMTP_PASSWORD);

    await t.bed.settle();
    const stored = await everythingStored();
    expect(stored).not.toContain(SMTP_PASSWORD);
    expect(stored).not.toContain(IMAP_PASSWORD);
    expect(stored).toContain('mail.account_saved');
    expect(t.bed.logLines.join('\n')).not.toContain(SMTP_PASSWORD);
  });

  it('keeps the stored password when none is sent – but not for another server', async () => {
    const keep = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: mailpitAccount(t, {
        fromName: 'Nordlicht Webstudio · Jana Petersen',
        smtp: { ...mailpitSmtp(t), password: null },
        imap: { ...stubImap(t), password: null },
        bccSelf: true,
      }),
    });
    expect(keep.status).toBe(200);
    expect(mailAccountSchema.parse(await keep.json())).toMatchObject({
      hasSmtpSecret: true,
      hasImapSecret: true,
      bccSelf: true,
    });

    const moved = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: mailpitAccount(t, {
        smtp: {
          ...mailpitSmtp(t),
          host: 'smtp.billjack.example',
          port: 587,
          security: 'starttls',
          password: null,
        },
      }),
    });
    expect(moved.status).toBe(400);
    expect(await errorOf(moved)).toMatchObject({
      details: { issues: [{ path: 'smtp.password' }] },
    });
  });

  it('refuses mail servers in internal address ranges (SSRF)', async () => {
    t.policy.allowPrivateHosts = false;
    try {
      for (const host of [
        '127.0.0.1',
        '10.0.0.5',
        '169.254.169.254',
        '[::1]',
        'intern.billjack.example',
      ]) {
        const response = await t.call('PUT', PATH, {
          session: t.sessions.owner,
          body: mailpitAccount(t, {
            smtp: { ...mailpitSmtp(t), host, port: 587, security: 'starttls' },
            imap: null,
          }),
        });
        expect(response.status, host).toBe(422);
        const error = await errorOf(response);
        expect(error.code).toBe('MAIL_HOST_REJECTED');
        expect(error.details).toEqual({ server: 'smtp', reason: 'host_not_allowed' });
      }
      const imap = await t.call('PUT', PATH, {
        session: t.sessions.owner,
        body: mailpitAccount(t, {
          smtp: {
            ...mailpitSmtp(t),
            host: 'smtp.billjack.example',
            port: 587,
            security: 'starttls',
          },
          imap: { ...stubImap(t), host: '10.0.0.5' },
        }),
      });
      expect((await errorOf(imap)).details).toEqual({ server: 'imap', reason: 'host_not_allowed' });
    } finally {
      t.policy.allowPrivateHosts = true;
    }
  });

  it('refuses an unencrypted connection and a port outside 465, 587 and 993', async () => {
    const plain = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: mailpitAccount(t, {
        smtp: {
          ...mailpitSmtp(t),
          host: 'smtp.billjack.example',
          port: 587,
          security: 'none',
        },
        imap: null,
      }),
    });
    expect(plain.status).toBe(422);
    expect((await errorOf(plain)).details).toEqual({
      server: 'smtp',
      reason: 'insecure_connection',
    });
    const port = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: mailpitAccount(t, {
        smtp: {
          ...mailpitSmtp(t),
          host: 'smtp.billjack.example',
          port: 25,
          security: 'starttls',
        },
        imap: null,
      }),
    });
    expect((await errorOf(port)).details).toEqual({ server: 'smtp', reason: 'port_not_allowed' });
  });

  it('validates the input', async () => {
    const response = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: {
        ...mailpitAccount(t),
        fromEmail: 'keine-adresse',
        fromName: 'Jana\r\nBcc: x@y.example',
      },
    });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
  });

  it('is for owners only: 401 without session, 403 for member and read-only', async () => {
    expect((await t.call('GET', PATH)).status).toBe(401);
    expect((await t.call('PUT', PATH, { body: mailpitAccount(t) })).status).toBe(401);
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      expect((await t.call('GET', PATH, { session })).status).toBe(403);
      expect((await t.call('PUT', PATH, { session, body: mailpitAccount(t) })).status).toBe(403);
      expect((await t.call('POST', `${PATH}/test`, { session })).status).toBe(403);
    }
  });

  it('never shows another workspace its mailbox', async () => {
    const response = await t.call('GET', PATH, { session: t.sessions.ownerB });
    expect(mailAccountResponseSchema.parse(await response.json())).toEqual({ account: null });
    const test = await t.call('POST', `${PATH}/test`, { session: t.sessions.ownerB });
    expect(test.status).toBe(409);
    expect((await errorOf(test)).code).toBe('MAIL_ACCOUNT_MISSING');
  });
});

describe('POST /delivery/account/test', () => {
  it('signs in at SMTP and IMAP and marks the mailbox verified', async () => {
    const saved = await t.call('PUT', PATH, { session: t.sessions.owner, body: mailpitAccount(t) });
    expect(saved.status).toBe(200);
    const response = await t.call('POST', `${PATH}/test`, { session: t.sessions.owner });
    const result = mailAccountTestResponseSchema.parse(await response.json());
    expect(result).toMatchObject({
      ok: true,
      smtp: { ok: true, failure: null },
      imap: { ok: true, failure: null },
    });
    expect(result.account.verifiedAt).not.toBeNull();
    expect(t.imap.verified.at(-1)).toMatchObject({
      folder: 'Gesendet',
      username: 'hallo@billjack.example',
    });
  });

  it('reports a failure by kind, without the password, and clears the mark', async () => {
    // Mailpit offers no STARTTLS: with encryption required the test must fail.
    const saved = await t.call('PUT', PATH, {
      session: t.sessions.owner,
      body: mailpitAccount(t, { smtp: { ...mailpitSmtp(t), security: 'starttls' } }),
    });
    expect(saved.status).toBe(200);
    const response = await t.call('POST', `${PATH}/test`, { session: t.sessions.owner });
    const text = await response.text();
    expect(text).not.toContain(SMTP_PASSWORD);
    const result = mailAccountTestResponseSchema.parse(JSON.parse(text));
    expect(result.ok).toBe(false);
    expect(result.smtp.failure?.kind).toBe('insecure_connection');
    expect(result.account.verifiedAt).toBeNull();
    await t.bed.settle();
    expect(await everythingStored()).not.toContain(SMTP_PASSWORD);
  });

  it('a stored password that cannot be opened is reported, not crashed on', async () => {
    await t.call('PUT', PATH, { session: t.sessions.owner, body: mailpitAccount(t) });
    await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .update(schema.mailAccounts)
        .set({ smtpSecretEnc: 'bj1.unlesbar' })
        .where(eq(schema.mailAccounts.workspaceId, ctx.workspaceId)),
    );
    const response = await t.call('POST', `${PATH}/test`, { session: t.sessions.owner });
    const result = mailAccountTestResponseSchema.parse(await response.json());
    expect(result.smtp.failure).toEqual({ kind: 'secret_unreadable', detail: null });
    // Put the mailbox back for whoever runs next.
    await t.call('PUT', PATH, { session: t.sessions.owner, body: mailpitAccount(t) });
  });
});
