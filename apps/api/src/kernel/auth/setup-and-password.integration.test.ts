// Acceptance of the sign-in – first-start setup (token, once only, then 2FA setup), password
// reset (once, expires, ends sessions, reveals nothing), re-authentication and password change.
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestbed, TEST_SETUP_TOKEN, type Testbed } from '../testing/testbed.ts';
import { browser, secretOf, sessionsOf, totpCode, type Browser } from './test-support.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed({ sessions: 'auth', seedIdentities: false });
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const OWNER = {
  name: 'Jana Petersen',
  email: 'jana@nordlicht-webstudio.example',
  password: 'erfundenes Startpasswort 1',
  workspaceName: 'Nordlicht Webstudio',
};

const setup = (client: Browser, token: string | undefined, body: unknown = OWNER) =>
  client.request('/api/v1/setup', {
    method: 'POST',
    body,
    headers: token === undefined ? {} : { 'X-Setup-Token': token },
  });

let owner: { userId: string; secret: Buffer; password: string } | undefined;

describe('first-start setup', () => {
  it('is hidden without the token or with a wrong one', async () => {
    const client = browser(bed);
    expect(await (await client.request('/api/v1/setup')).json()).toEqual({ setupRequired: true });
    expect((await setup(client, undefined)).status).toBe(404);
    expect((await setup(client, 'falsches-token-falsches-token-1234')).status).toBe(404);
    expect((await setup(client, `${TEST_SETUP_TOKEN}x`)).status).toBe(404);
    expect(await bed.runtime.db.select().from(schema.users)).toHaveLength(0);
  });

  it('creates the instance admin and the first workspace, then requires the second factor', async () => {
    const client = browser(bed);
    const response = await setup(client, TEST_SETUP_TOKEN);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ next: 'two_factor_setup' });
    const [user] = await bed.runtime.db.select().from(schema.users);
    expect(user).toMatchObject({
      email: OWNER.email,
      isInstanceAdmin: true,
      twoFactorEnabled: false,
    });
    const members = await bed.runtime.db.select().from(schema.workspaceMembers);
    expect(members).toEqual([expect.objectContaining({ userId: user?.id, role: 'owner' })]);
    // Without the second factor nothing but its setup is reachable.
    expect((await client.request('/api/v1/session')).status).toBe(401);
    expect((await client.request('/api/v1/instance')).status).toBe(401);

    const twoFactor = await client.request('/api/v1/auth/two-factor/setup', {
      method: 'POST',
      body: { password: OWNER.password },
    });
    const { totpUri } = (await twoFactor.json()) as { totpUri: string };
    const secret = secretOf(totpUri);
    const confirm = await client.request('/api/v1/auth/two-factor/confirm', {
      method: 'POST',
      body: { code: totpCode(secret) },
    });
    expect(confirm.status).toBe(200);
    const session = (await (await client.request('/api/v1/session')).json()) as {
      user: { isInstanceAdmin: boolean };
      activeWorkspace: { name: string; role: string };
    };
    expect(session.user.isInstanceAdmin).toBe(true);
    expect(session.activeWorkspace).toMatchObject({ name: OWNER.workspaceName, role: 'owner' });
    owner = { userId: user?.id ?? '', secret, password: OWNER.password };

    await bed.settle();
    const events = await bed.runtime.db.select().from(schema.securityEvents);
    expect(events.map((event) => event.kind)).toEqual(
      expect.arrayContaining(['setup.completed', 'auth.two_factor_enabled']),
    );
    expect(JSON.stringify(events)).not.toContain(OWNER.password);
    expect(JSON.stringify(events)).not.toContain(TEST_SETUP_TOKEN);
  });

  it('is gone once a user exists – even with the right token', async () => {
    const client = browser(bed);
    expect(await (await client.request('/api/v1/setup')).json()).toEqual({ setupRequired: false });
    const second = await setup(client, TEST_SETUP_TOKEN, {
      ...OWNER,
      email: 'zweiter@billjack.example',
    });
    expect(second.status).toBe(404);
    expect(await bed.runtime.db.select().from(schema.users)).toHaveLength(1);
  });

  it('stays locked when no SETUP_TOKEN is configured', async () => {
    const closed = await startTestbed({
      sessions: 'auth',
      seedIdentities: false,
      identity: { setupToken: undefined },
    });
    try {
      const client = browser(closed);
      expect(await (await client.request('/api/v1/setup')).json()).toEqual({
        setupRequired: false,
      });
      expect((await setup(client, TEST_SETUP_TOKEN)).status).toBe(404);
      expect((await setup(client, '')).status).toBe(404);
    } finally {
      await closed.close();
    }
  }, 180_000);
});

const signedIn = async (password: string): Promise<Browser> => {
  const client = browser(bed);
  const step = await client.request('/api/v1/auth/sign-in', {
    method: 'POST',
    body: { email: OWNER.email, password },
  });
  expect(step.status).toBe(200);
  const code = await client.request('/api/v1/auth/sign-in/two-factor', {
    method: 'POST',
    body: { code: totpCode(owner?.secret ?? Buffer.alloc(20)) },
  });
  expect(code.status).toBe(200);
  return client;
};

describe('re-authentication and password change', () => {
  it('needs password and code again for sensitive actions after ten minutes', async () => {
    const client = await signedIn(OWNER.password);
    // Fresh after sign-in.
    const fresh = await client.request('/api/v1/instance/workspaces', {
      method: 'POST',
      body: { name: 'Petersen Ferienwohnung', ownerEmail: 'hauke@petersen.example' },
    });
    expect(fresh.status).toBe(201);
    bed.clock.advance(11 * 60 * 1000);
    const stale = await client.request('/api/v1/instance/workspaces', {
      method: 'POST',
      body: { name: 'Zweite Werkstatt', ownerEmail: 'werkstatt@billjack.example' },
    });
    expect(stale.status).toBe(401);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe(
      'REAUTHENTICATION_REQUIRED',
    );
    const wrong = await client.request('/api/v1/session/reauth', {
      method: 'POST',
      body: {
        password: 'falsches Passwort 123',
        code: totpCode(owner?.secret ?? Buffer.alloc(20)),
      },
    });
    expect(wrong.status).toBe(401);
    const reauth = await client.request('/api/v1/session/reauth', {
      method: 'POST',
      body: { password: OWNER.password, code: totpCode(owner?.secret ?? Buffer.alloc(20)) },
    });
    expect(reauth.status).toBe(204);
    const again = await client.request('/api/v1/instance/workspaces', {
      method: 'POST',
      body: { name: 'Zweite Werkstatt', ownerEmail: 'werkstatt@billjack.example' },
    });
    expect(again.status).toBe(201);
  });

  it('changes the password, rejects short ones and keeps only the current session', async () => {
    const other = await signedIn(OWNER.password);
    const client = await signedIn(OWNER.password);
    const short = await client.request('/api/v1/session/password', {
      method: 'POST',
      body: { currentPassword: OWNER.password, newPassword: 'zu kurz' },
    });
    expect(short.status).toBe(400);
    const changed = await client.request('/api/v1/session/password', {
      method: 'POST',
      body: { currentPassword: OWNER.password, newPassword: 'neues erfundenes Passwort 2' },
    });
    expect(changed.status).toBe(204);
    expect((await client.request('/api/v1/session')).status).toBe(200);
    expect((await other.request('/api/v1/session')).status).toBe(401);
    OWNER.password = 'neues erfundenes Passwort 2';
  });
});

describe('password reset', () => {
  const forgot = (email: string, ip?: string) =>
    browser(bed, ip ? { ip } : {}).request('/api/v1/auth/password/forgot', {
      method: 'POST',
      body: { email },
    });

  const resetTokenFromMail = async (): Promise<string> => {
    await bed.settle();
    const mail = bed.mailer.sent.at(-1);
    expect(mail?.to).toBe(OWNER.email);
    const match = /#token=([A-Za-z0-9_-]+)/.exec(mail?.text ?? '');
    return match?.[1] ?? '';
  };

  it('answers the same for known and unknown addresses, and mails only the known one', async () => {
    await bed.settle();
    bed.mailer.clear();
    const startKnown = performance.now();
    const known = await forgot(OWNER.email);
    const knownMs = performance.now() - startKnown;
    const startUnknown = performance.now();
    const unknown = await forgot('niemand@billjack.example');
    const unknownMs = performance.now() - startUnknown;
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(await known.json()).toEqual(await unknown.json());
    // Both are padded to the same minimum duration.
    expect(knownMs).toBeGreaterThanOrEqual(390);
    expect(unknownMs).toBeGreaterThanOrEqual(390);
    await bed.settle();
    expect(bed.mailer.sent.map((mail) => mail.to)).toEqual([OWNER.email]);
    const events = JSON.stringify(await bed.runtime.db.select().from(schema.securityEvents));
    expect(events).not.toContain('niemand@billjack.example');
  });

  it('works once, ends every session and never leaks the token into logs', async () => {
    const before = await signedIn(OWNER.password);
    await bed.settle();
    bed.mailer.clear();
    await forgot(OWNER.email);
    const token = await resetTokenFromMail();
    expect(token.length).toBeGreaterThan(16);
    expect(bed.logLines.join('\n')).not.toContain(token);

    const client = browser(bed);
    const reset = await client.request('/api/v1/auth/password/reset', {
      method: 'POST',
      body: { token, newPassword: 'zurückgesetztes Passwort 3' },
    });
    expect(reset.status).toBe(200);
    expect((await before.request('/api/v1/session')).status).toBe(401);
    expect(await sessionsOf(bed, owner?.userId ?? '')).toHaveLength(0);
    const again = await client.request('/api/v1/auth/password/reset', {
      method: 'POST',
      body: { token, newPassword: 'noch ein anderes Passwort 4' },
    });
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe(
      'RESET_TOKEN_INVALID',
    );
    OWNER.password = 'zurückgesetztes Passwort 3';
    await signedIn(OWNER.password);
  });

  it('expires after 30 minutes', async () => {
    await bed.settle();
    bed.mailer.clear();
    await forgot(OWNER.email);
    const token = await resetTokenFromMail();
    // better-auth stamps reset tokens with the wall clock; age the stored value by 31 minutes.
    const rows = await bed.runtime.db.select().from(schema.verifications);
    for (const row of rows) {
      await bed.runtime.db
        .update(schema.verifications)
        .set({ expiresAt: new Date(row.expiresAt.getTime() - 31 * 60 * 1000) })
        .where(eq(schema.verifications.id, row.id));
    }
    const reset = await browser(bed).request('/api/v1/auth/password/reset', {
      method: 'POST',
      body: { token, newPassword: 'zu spät gesetztes Passwort 5' },
    });
    expect(reset.status).toBe(400);
    await signedIn(OWNER.password);
  });

  it('brakes repeated requests for the same address without telling', async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      statuses.push(
        (await forgot('vielfrager@billjack.example', `198.51.100.${90 + attempt}`)).status,
      );
    }
    expect(statuses.slice(0, 3)).toEqual([202, 202, 202]);
    expect(statuses[3]).toBe(429);
  });
});
