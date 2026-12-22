// Acceptance of the sign-in – sign-in: second factor is mandatory, failures are braked, the
// answers do not reveal whether an account exists, registration is impossible, the cookie is
// hardened and the session ends after idle time and absolute lifetime.
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import {
  browser,
  createTestAccount,
  enrol,
  secretOf,
  sessionsOf,
  signInWithCode,
  totpCode,
  newId,
  type TestAccount,
} from './test-support.ts';

let bed: Testbed;
let jana: TestAccount;
let janaSecret: Buffer;

beforeAll(async () => {
  bed = await startTestbed({ sessions: 'auth' });
  jana = await createTestAccount(bed, {
    name: 'Jana Petersen',
    email: 'jana@nordlicht-webstudio.example',
    memberships: [{ workspaceId: bed.workspaces.a.id, role: 'owner' }],
  });
  janaSecret = await enrol(browser(bed), jana);
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string; details?: Record<string, unknown> } }).error;

/** The error body without the request ID, which differs per request. */
const comparable = async (response: Response) => {
  const body = (await response.json()) as { error: Record<string, unknown> };
  const { requestId: _requestId, ...rest } = body.error;
  return { status: response.status, error: rest };
};

describe('sign-in with the second factor', () => {
  it('needs password and code; only then the workspace routes open', async () => {
    const client = browser(bed);
    const step1 = await client.request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: jana.email, password: jana.password },
    });
    expect(step1.status).toBe(200);
    expect(await step1.json()).toEqual({ next: 'two_factor' });
    // No session yet: just the challenge cookie.
    expect(client.cookie('.session_token')).toBeUndefined();
    expect(client.cookie('.two_factor')).toBeDefined();
    expect((await client.request('/api/v1/session')).status).toBe(401);
    expect((await client.request('/api/v1/probe/me')).status).toBe(401);

    const step2 = await client.request('/api/v1/auth/sign-in/two-factor', {
      method: 'POST',
      body: { code: totpCode(janaSecret) },
    });
    expect(step2.status).toBe(200);
    expect(await step2.json()).toEqual({ next: 'done' });
    // The token is in the HttpOnly cookie only, never in a body.
    expect(
      JSON.stringify(await (await client.request('/api/v1/session')).clone().json()),
    ).not.toContain(client.cookie('.session_token')?.split('.')[0] ?? 'no-token');
    const session = await client.request('/api/v1/session');
    expect(session.status).toBe(200);
    const body = (await session.json()) as {
      user: { email: string; twoFactorEnabled: boolean };
      activeWorkspace?: { id: string; role: string };
    };
    expect(body.user).toMatchObject({ email: jana.email, twoFactorEnabled: true });
    expect(body.activeWorkspace).toMatchObject({ id: bed.workspaces.a.id, role: 'owner' });
    expect((await client.request('/api/v1/probe/me')).status).toBe(200);
  });

  it('gives an account without second factor a session that reaches nothing but the setup', async () => {
    const tom = await createTestAccount(bed, {
      name: 'Tom Berger',
      email: 'tom@nordlicht-webstudio.example',
      memberships: [{ workspaceId: bed.workspaces.a.id, role: 'member' }],
    });
    const client = browser(bed);
    const signIn = await client.request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: tom.email, password: tom.password },
    });
    expect(await signIn.json()).toEqual({ next: 'two_factor_setup' });
    expect(client.cookie('.session_token')).toBeDefined();
    for (const path of ['/api/v1/session', '/api/v1/probe/me', '/api/v1/session/devices']) {
      const response = await client.request(path);
      expect({ path, status: response.status }).toEqual({ path, status: 401 });
    }
    const write = await client.request('/api/v1/probe/items', {
      method: 'POST',
      body: { name: 'Versuch' },
    });
    expect(write.status).toBe(401);

    const setup = await client.request('/api/v1/auth/two-factor/setup', {
      method: 'POST',
      body: { password: tom.password },
    });
    expect(setup.status).toBe(200);
    const { totpUri, recoveryCodes } = (await setup.json()) as {
      totpUri: string;
      recoveryCodes: string[];
    };
    expect(totpUri).toMatch(/^otpauth:\/\/totp\/BillJack/);
    expect(recoveryCodes).toHaveLength(10);
    // Still nothing before the first code is confirmed.
    expect((await client.request('/api/v1/probe/me')).status).toBe(401);
    const before = client.cookie('.session_token');
    const confirm = await client.request('/api/v1/auth/two-factor/confirm', {
      method: 'POST',
      body: { code: totpCode(secretOf(totpUri)) },
    });
    expect(confirm.status).toBe(200);
    // A new session ID after the second factor (session fixation).
    expect(client.cookie('.session_token')).not.toBe(before);
    expect((await client.request('/api/v1/probe/me')).status).toBe(200);
  });

  it('stores recovery codes only as hashes and accepts each one once', async () => {
    const ines = await createTestAccount(bed, {
      name: 'Ines Wolf',
      email: 'ines@nordlicht-webstudio.example',
    });
    const client = browser(bed);
    await client.request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: ines.email, password: ines.password },
    });
    const setup = await client.request('/api/v1/auth/two-factor/setup', {
      method: 'POST',
      body: { password: ines.password },
    });
    const { totpUri, recoveryCodes } = (await setup.json()) as {
      totpUri: string;
      recoveryCodes: string[];
    };
    await client.request('/api/v1/auth/two-factor/confirm', {
      method: 'POST',
      body: { code: totpCode(secretOf(totpUri)) },
    });
    const [row] = await bed.runtime.db
      .select({ backupCodes: schema.twoFactors.backupCodes, secret: schema.twoFactors.secret })
      .from(schema.twoFactors)
      .where(eq(schema.twoFactors.userId, ines.userId));
    const code = recoveryCodes[0] ?? '';
    expect(row?.backupCodes).not.toContain(code);
    expect(JSON.parse(row?.backupCodes ?? '[]')).toHaveLength(10);
    expect(row?.secret).not.toBe(new URL(totpUri).searchParams.get('secret'));

    const useCode = async () => {
      const other = browser(bed);
      await other.request('/api/v1/auth/sign-in', {
        method: 'POST',
        body: { email: ines.email, password: ines.password },
      });
      return other.request('/api/v1/auth/sign-in/recovery-code', {
        method: 'POST',
        body: { code },
      });
    };
    expect((await useCode()).status).toBe(200);
    const again = await useCode();
    expect(again.status).toBe(401);
    expect((await errorOf(again)).code).toBe('INVALID_CODE');
  });

  it('rejects a wrong code', async () => {
    const client = browser(bed);
    await client.request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: jana.email, password: jana.password },
    });
    const wrong = totpCode(janaSecret) === '000000' ? '111111' : '000000';
    const response = await client.request('/api/v1/auth/sign-in/two-factor', {
      method: 'POST',
      body: { code: wrong },
    });
    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe('INVALID_CODE');
    expect(client.cookie('.session_token')).toBeUndefined();
  });
});

describe('no account enumeration, braked guessing', () => {
  it('answers an unknown account exactly like a wrong password', async () => {
    const unknown = await browser(bed, { ip: '198.51.100.20' }).request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: 'niemand@billjack.example', password: 'irgendein Passwort 1' },
    });
    const wrong = await browser(bed, { ip: '198.51.100.21' }).request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: jana.email, password: 'falsches Passwort 12' },
    });
    expect(await comparable(unknown)).toEqual(await comparable(wrong));
    expect(unknown.status).toBe(401);
  });

  it('brakes after five failures per account, also for the right password', async () => {
    const victim = await createTestAccount(bed, {
      name: 'Hauke Petersen',
      email: 'hauke@petersen.example',
    });
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await browser(bed, { ip: `198.51.100.${30 + attempt}` }).request(
        '/api/v1/auth/sign-in',
        { method: 'POST', body: { email: victim.email, password: `falsch ${attempt} Passwort` } },
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401]);
    const right = await browser(bed, { ip: '198.51.100.40' }).request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: victim.email, password: victim.password },
    });
    expect(right.status).toBe(429);
    const error = await errorOf(right);
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.details?.['retryAfterSeconds']).toBe(30);

    // The same brake for an address without account – nothing to learn from the 429 either.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await browser(bed, { ip: `198.51.100.${50 + attempt}` }).request('/api/v1/auth/sign-in', {
        method: 'POST',
        body: { email: 'gibt-es-nicht@billjack.example', password: `falsch ${attempt} Passwort` },
      });
    }
    const unknown = await browser(bed, { ip: '198.51.100.60' }).request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: 'gibt-es-nicht@billjack.example', password: 'noch ein Versuch' },
    });
    expect(unknown.status).toBe(429);

    // The wait grows and ends: after it, the right password works again.
    bed.clock.advance(31_000);
    const later = await browser(bed, { ip: '198.51.100.41' }).request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: victim.email, password: victim.password },
    });
    expect(later.status).toBe(200);
  });

  it('records failures without the address typed for an unknown account', async () => {
    await browser(bed, { ip: '198.51.100.70' }).request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: 'spur@unbekannt.example', password: 'geheimes Passwort 99' },
    });
    const events = await bed.runtime.db.select().from(schema.securityEvents);
    const serialized = JSON.stringify(events);
    expect(serialized).not.toContain('spur@unbekannt.example');
    expect(serialized).not.toContain('geheimes Passwort 99');
    expect(serialized).not.toContain(jana.password);
    expect(events.some((event) => event.kind === 'auth.failed' && event.userId === null)).toBe(
      true,
    );
    expect(bed.logLines.join('\n')).not.toContain('geheimes Passwort 99');
    expect(bed.logLines.join('\n')).not.toContain('spur@unbekannt.example');
  });
});

describe('registration is closed', () => {
  it('has no public sign-up route and better-auth refuses sign-ups', async () => {
    for (const path of [
      '/api/v1/auth/sign-up/email',
      '/api/v1/auth/sign-up',
      '/api/v1/auth/get-session',
    ]) {
      const response = await browser(bed).request(path, {
        method: 'POST',
        body: { email: 'neu@billjack.example', password: 'ein langes Passwort', name: 'Neu' },
      });
      expect({ path, status: response.status }).toEqual({ path, status: 404 });
    }
    await expect(
      bed.identity.auth.api.signUpEmail({
        body: { email: 'neu@billjack.example', password: 'ein langes Passwort', name: 'Neu' },
      }),
    ).rejects.toThrow();
    const users = await bed.runtime.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'neu@billjack.example'));
    expect(users).toHaveLength(0);
  });
});

describe('session cookie and lifetime', () => {
  it('sets an HttpOnly, SameSite=Strict cookie', async () => {
    const client = browser(bed);
    await signInWithCode(client, jana, janaSecret);
    const cookie = client.lastSetCookies.find((line) => line.startsWith('billjack.session_token='));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\//i);
  });

  it('ends a session after 12 hours without activity', async () => {
    const client = browser(bed);
    await signInWithCode(client, jana, janaSecret);
    expect((await client.request('/api/v1/session')).status).toBe(200);
    bed.clock.advance(11 * 60 * 60 * 1000);
    expect((await client.request('/api/v1/session')).status).toBe(200);
    bed.clock.advance(11 * 60 * 60 * 1000); // active 11 h ago: still alive
    expect((await client.request('/api/v1/session')).status).toBe(200);
    bed.clock.advance(12 * 60 * 60 * 1000 + 1000);
    expect((await client.request('/api/v1/session')).status).toBe(401);
  });

  it('ends a session 14 days after sign-in, however active', async () => {
    const client = browser(bed);
    await signInWithCode(client, jana, janaSecret);
    // Active every 10 hours (never idle for 12) – alive for 14 days, then over.
    const hour = 60 * 60 * 1000;
    for (let elapsed = 10 * hour; elapsed < 14 * 24 * hour; elapsed += 10 * hour) {
      bed.clock.advance(10 * hour);
      expect({ elapsed, status: (await client.request('/api/v1/session')).status }).toEqual({
        elapsed,
        status: 200,
      });
    }
    bed.clock.advance(10 * hour);
    expect((await client.request('/api/v1/session')).status).toBe(401);
  });

  it('lists devices, ends one, and signs out everywhere', async () => {
    const laptop = browser(bed, { userAgent: 'Laptop/1.0' });
    const phone = browser(bed, { userAgent: 'Telefon/2.0' });
    await signInWithCode(laptop, jana, janaSecret);
    await signInWithCode(phone, jana, janaSecret);
    const devices = (await (await laptop.request('/api/v1/session/devices')).json()) as {
      items: { id: string; current: boolean; userAgent?: string }[];
    };
    const current = devices.items.find((item) => item.current);
    const other = devices.items.find((item) => item.userAgent === 'Telefon/2.0');
    expect(current?.userAgent).toBe('Laptop/1.0');
    expect(other).toBeDefined();
    expect(JSON.stringify(devices)).not.toContain(laptop.cookie('.session_token')?.split('.')[0]);

    const end = await laptop.request(`/api/v1/session/devices/${other?.id ?? ''}`, {
      method: 'DELETE',
    });
    expect(end.status).toBe(204);
    expect((await phone.request('/api/v1/session')).status).toBe(401);
    // An unknown or foreign session is not found.
    const unknown = await laptop.request(`/api/v1/session/devices/${newId()}`, {
      method: 'DELETE',
    });
    expect(unknown.status).toBe(404);
    const tomsDevice = browser(bed);
    const tom = await createTestAccount(bed, {
      name: 'Tom Berger',
      email: 'tom.geraet@nordlicht-webstudio.example',
    });
    await tomsDevice.request('/api/v1/auth/sign-in', {
      method: 'POST',
      body: { email: tom.email, password: tom.password },
    });
    const [tomsSession] = await sessionsOf(bed, tom.userId);
    const foreign = await laptop.request(`/api/v1/session/devices/${tomsSession?.id ?? newId()}`, {
      method: 'DELETE',
    });
    expect(foreign.status).toBe(404);
    expect(await sessionsOf(bed, tom.userId)).toHaveLength(1);

    await signInWithCode(phone, jana, janaSecret);
    const everywhere = await laptop.request('/api/v1/session/sign-out-everywhere', {
      method: 'POST',
    });
    expect(everywhere.status).toBe(204);
    expect((await laptop.request('/api/v1/session')).status).toBe(401);
    expect((await phone.request('/api/v1/session')).status).toBe(401);
  });

  it('signs out', async () => {
    const client = browser(bed);
    await signInWithCode(client, jana, janaSecret);
    const out = await client.request('/api/v1/auth/sign-out', { method: 'POST' });
    expect(out.status).toBe(204);
    expect((await client.request('/api/v1/session')).status).toBe(401);
  });
});

describe('workspace switch', () => {
  it('switches only into workspaces with membership; a foreign one is not found', async () => {
    const client = browser(bed);
    await signInWithCode(client, jana, janaSecret);
    // Jana also owns workspace b for this test.
    await bed.runtime.db
      .insert(schema.workspaceMembers)
      .values({ workspaceId: bed.workspaces.b.id, userId: jana.userId, role: 'member' });
    const switched = await client.request('/api/v1/session/workspace', {
      method: 'POST',
      body: { workspaceId: bed.workspaces.b.id },
    });
    expect(switched.status).toBe(200);
    const body = (await switched.json()) as { activeWorkspace: { id: string; role: string } };
    expect(body.activeWorkspace).toMatchObject({ id: bed.workspaces.b.id, role: 'member' });
    const sequences = await client.request('/api/v1/probe/sequences');
    expect(sequences.status).toBe(200);

    for (const workspaceId of [bed.workspaces.locked.id, newId()]) {
      const foreign = await client.request('/api/v1/session/workspace', {
        method: 'POST',
        body: { workspaceId },
      });
      expect(foreign.status).toBe(404);
    }
    await bed.runtime.db
      .delete(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, jana.userId));
    // Membership gone: its workspace routes close at once.
    expect((await client.request('/api/v1/probe/sequences')).status).toBe(403);
    const events = await bed.runtime.db
      .select()
      .from(schema.securityEvents)
      .where(eq(schema.securityEvents.kind, 'workspace.switched'));
    expect(events.some((event) => event.userId === jana.userId)).toBe(true);
  });
});

describe('new-device notice', () => {
  it('mails after a sign-in from an unknown device, not from a known one', async () => {
    await bed.settle();
    bed.mailer.clear();
    await signInWithCode(browser(bed), jana, janaSecret); // Testbrowser/1.0: known
    await bed.settle();
    expect(bed.mailer.sent).toHaveLength(0);
    await signInWithCode(browser(bed, { userAgent: 'Unbekanntes Tablet/9.0' }), jana, janaSecret);
    await bed.settle();
    expect(bed.mailer.sent).toEqual([
      expect.objectContaining({
        to: jana.email,
        subject: 'Neue Anmeldung von einem unbekannten Gerät',
      }),
    ]);
    expect(bed.mailer.sent[0]?.text).toContain('Unbekanntes Tablet/9.0');
  });
});
