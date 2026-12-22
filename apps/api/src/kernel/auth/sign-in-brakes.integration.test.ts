// Brakes of the sign-in (docs/security.md §2, §3):
// strangers who know the address cannot keep the owner out, password and code guessing stay
// braked with growing waits, guessing the second factor is recorded against the account and
// told to the owner by mail, and none of it makes an account enumerable.
import { schema } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import {
  browser,
  createTestAccount,
  enrol,
  totpCode,
  type Browser,
  type TestAccount,
} from './test-support.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed({ sessions: 'auth' });
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

let addressCounter = 0;
/** A new client address per call (RFC 2544 benchmark range), like a stranger with many. */
function strangerAddress(): string {
  addressCounter += 1;
  return `198.18.${String(Math.floor(addressCounter / 250))}.${String((addressCounter % 250) + 1)}`;
}

/** A six-digit code that is none of the currently valid ones. */
function wrongCode(secret: Buffer): string {
  const valid = new Set([-2, -1, 0, 1, 2].map((offset) => totpCode(secret, Date.now(), offset)));
  for (let n = 0; ; n += 1) {
    const candidate = String(n).padStart(6, '0');
    if (!valid.has(candidate)) return candidate;
  }
}

const comparable = async (response: Response) => {
  const body = (await response.json()) as { error: Record<string, unknown> };
  const { requestId: _requestId, ...rest } = body.error;
  return { status: response.status, error: rest };
};

const retryAfterOf = async (response: Response): Promise<unknown> =>
  ((await response.json()) as { error: { details?: Record<string, unknown> } }).error.details?.[
    'retryAfterSeconds'
  ];

const signIn = (client: Browser, email: string, password: string) =>
  client.request('/api/v1/auth/sign-in', { method: 'POST', body: { email, password } });

const sendCode = (client: Browser, code: string) =>
  client.request('/api/v1/auth/sign-in/two-factor', { method: 'POST', body: { code } });

const wrongPassword = (email: string) =>
  signIn(browser(bed, { ip: strangerAddress() }), email, 'falsches Passwort 0000');

async function resetPassword(account: TestAccount, newPassword: string): Promise<void> {
  await bed.settle();
  bed.mailer.clear();
  const forgot = await browser(bed).request('/api/v1/auth/password/forgot', {
    method: 'POST',
    body: { email: account.email },
  });
  expect(forgot.status).toBe(202);
  await bed.settle();
  const token = /#token=([A-Za-z0-9_-]+)/.exec(bed.mailer.sent.at(-1)?.text ?? '')?.[1] ?? '';
  const reset = await browser(bed).request('/api/v1/auth/password/reset', {
    method: 'POST',
    body: { token, newPassword },
  });
  expect(reset.status).toBe(200);
}

describe('strangers who know the address cannot keep the owner out', () => {
  it('the owner signs in from her device while a stranger sends wrong passwords for hours', async () => {
    const owner = await createTestAccount(bed, {
      name: 'Tom Berger',
      email: 'tom@billjack.example',
      memberships: [{ workspaceId: bed.workspaces.a.id, role: 'owner' }],
    });
    const laptop = browser(bed, { ip: '192.0.2.20' });
    const secret = await enrol(laptop, owner);
    expect(laptop.cookie('.known_device')).toBeDefined();

    // Once a minute for six hours, each time from a new address; the owner comes by every
    // 37 minutes with her laptop and once more with a device she never used.
    const ownerOnLaptop: number[] = [];
    const ownerOnNewDevice: number[] = [];
    const strangerStatuses: number[] = [];
    for (let minute = 0; minute < 360; minute += 1) {
      strangerStatuses.push((await wrongPassword(owner.email)).status);
      if (minute > 0 && minute % 37 === 0) {
        const step1 = await signIn(laptop, owner.email, owner.password);
        ownerOnLaptop.push(step1.status);
        if (step1.status === 200) {
          ownerOnLaptop.push((await sendCode(laptop, totpCode(secret))).status);
        }
        const fresh = browser(bed, { ip: strangerAddress() });
        ownerOnNewDevice.push((await signIn(fresh, owner.email, owner.password)).status);
      }
      bed.clock.advance(60 * 1000);
    }

    // The owner's laptop always gets through: password, then code.
    expect(ownerOnLaptop).toEqual(Array.from({ length: 18 }, () => 200));
    // Guessing stays braked: of 360 attempts only the free ones and one per expired wait were
    // checked at all (4 free, then 30 s doubling up to 15 min ⇒ about 30 in six hours).
    const checked = strangerStatuses.filter((status) => status !== 429);
    expect(checked.every((status) => status === 401)).toBe(true);
    expect(checked.length).toBeLessThanOrEqual(35);
    // A device the owner never used is braked like the stranger: the brake is checked before
    // the password, so a 429 never tells whether the password was right.
    expect(ownerOnNewDevice).toEqual(Array.from({ length: 9 }, () => 429));

    // Her way out on a new device: the reset link ends the brake strangers filled.
    await resetPassword(owner, 'neues erfundenes Passwort 5');
    const fresh = browser(bed, { ip: '192.0.2.21' });
    expect((await signIn(fresh, owner.email, 'neues erfundenes Passwort 5')).status).toBe(200);
  });

  it('the known-device cookie works only for its account and only when it is ours', async () => {
    const lea = await createTestAccount(bed, { name: 'Lea Sommer', email: 'lea@billjack.example' });
    const mara = await createTestAccount(bed, {
      name: 'Mara Lind',
      email: 'mara@billjack.example',
    });
    const leaPhone = browser(bed, { ip: '192.0.2.30' });
    await enrol(leaPhone, lea);
    const maraTablet = browser(bed, { ip: '192.0.2.31' });
    await enrol(maraTablet, mara);
    for (let attempt = 0; attempt < 5; attempt += 1) await wrongPassword(mara.email);

    // Lea's phone is no known device of Mara's account.
    leaPhone.cookies.forEach((_value, name) => {
      if (!name.endsWith('.known_device')) leaPhone.cookies.delete(name);
    });
    expect((await signIn(leaPhone, mara.email, mara.password)).status).toBe(429);

    // A tampered cookie is ignored.
    const forged = browser(bed, { ip: '192.0.2.32' });
    const cookie = maraTablet.cookie('.known_device') ?? '';
    const name = [...maraTablet.cookies.keys()].find((key) => key.endsWith('.known_device')) ?? '';
    forged.cookies.set(name, `${cookie.slice(0, -2)}AA`);
    expect((await signIn(forged, mara.email, mara.password)).status).toBe(429);

    // Mara's own tablet passes the brake strangers filled.
    expect((await signIn(maraTablet, mara.email, mara.password)).status).toBe(200);
  });
});

describe('password guessing stays braked', () => {
  it('per account: wrong passwords from changing addresses wait 30 s, 60 s, 120 s', async () => {
    const account = await createTestAccount(bed, {
      name: 'Ole Brandt',
      email: 'ole@billjack.example',
    });
    const waits: unknown[] = [];
    while (waits.length < 3) {
      const response = await wrongPassword(account.email);
      if (response.status === 429) {
        const wait = await retryAfterOf(response);
        waits.push(wait);
        bed.clock.advance((Number(wait) + 1) * 1000);
      } else {
        expect(response.status).toBe(401);
      }
    }
    expect(waits).toEqual([30, 60, 120]);
  });

  it('per client address: one address guessing many accounts waits 30 s, then 60 s', async () => {
    const client = browser(bed, { ip: '198.51.100.200' });
    const waits: unknown[] = [];
    let n = 0;
    while (waits.length < 2) {
      n += 1;
      const response = await signIn(client, `rate${String(n)}@billjack.example`, 'falsch 0000 x');
      if (response.status === 429) {
        const wait = await retryAfterOf(response);
        waits.push(wait);
        bed.clock.advance((Number(wait) + 1) * 1000);
      } else {
        expect(response.status).toBe(401);
      }
    }
    expect(waits).toEqual([30, 60]);
    // 20 free, the 21st sets the wait, the 22nd waits; the 23rd doubles it, the 24th waits.
    expect(n).toBe(24);
  });
});

describe('no account enumeration', () => {
  it('answers unknown and known accounts the same, braked or not', async () => {
    const known = await createTestAccount(bed, {
      name: 'Pia Krause',
      email: 'pia@billjack.example',
    });
    const unknownEmail = 'niemand-hier@billjack.example';
    expect(await comparable(await wrongPassword(unknownEmail))).toEqual(
      await comparable(await wrongPassword(known.email)),
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await wrongPassword(unknownEmail);
      await wrongPassword(known.email);
    }
    const unknownBraked = await wrongPassword(unknownEmail);
    const knownBraked = await wrongPassword(known.email);
    const rightBraked = await signIn(
      browser(bed, { ip: strangerAddress() }),
      known.email,
      known.password,
    );
    expect(unknownBraked.status).toBe(429);
    const expected = await comparable(unknownBraked);
    expect(await comparable(knownBraked)).toEqual(expected);
    expect(await comparable(rightBraked)).toEqual(expected);
  });
});

describe('guessing the second factor with a known password', () => {
  it('ten wrong codes: events name the account, one mail to the owner, growing waits', async () => {
    const victim = await createTestAccount(bed, {
      name: 'Ines Wolf',
      email: 'ines@billjack.example',
      memberships: [{ workspaceId: bed.workspaces.a.id, role: 'owner' }],
    });
    const secret = await enrol(browser(bed, { ip: '192.0.2.40' }), victim);
    await bed.settle();
    bed.mailer.clear();

    const waits: unknown[] = [];
    let failures = 0;
    const attackerAgent = 'Angreifer-Gerät/6.6 (https://phish.example/login)';
    while (failures < 10 || waits.length < 5) {
      const attacker = browser(bed, { ip: strangerAddress(), userAgent: attackerAgent });
      expect((await signIn(attacker, victim.email, victim.password)).status).toBe(200);
      const response = await sendCode(attacker, wrongCode(secret));
      if (response.status === 429) {
        const wait = await retryAfterOf(response);
        waits.push(wait);
        bed.clock.advance((Number(wait) + 1) * 1000);
      } else {
        expect(response.status).toBe(401);
        failures += 1;
      }
    }
    // Five free failures, then the wait doubles from a minute – past better-auth's fixed 15 min.
    expect(waits).toEqual([60, 120, 240, 480, 960]);

    await bed.settle();
    const events = await bed.runtime.db
      .select({ userId: schema.securityEvents.userId, details: schema.securityEvents.details })
      .from(schema.securityEvents)
      .where(
        and(
          eq(schema.securityEvents.kind, 'auth.two_factor_failed'),
          eq(schema.securityEvents.userId, victim.userId),
        ),
      );
    expect(events).toHaveLength(10);
    expect(
      events.filter((event) => JSON.stringify(event.details).includes('"ownerNotified":true')),
    ).toHaveLength(1);

    const mails = bed.mailer.sent.filter((mail) => mail.to === victim.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toBe('Anmeldeversuch mit deinem Passwort');
    expect(mails[0]?.text).toContain('Ändere es sofort');
    // Nothing the guesser chose ends up in the mail.
    expect(mails[0]?.text).not.toContain('phish.example');
    expect(mails[0]?.text).not.toContain('198.18.');
    expect(bed.mailer.sent).toHaveLength(1);
  });

  it('a stranger without the password reaches neither the code brake nor the owner', async () => {
    const owner = await createTestAccount(bed, {
      name: 'Kai Hansen',
      email: 'kai@billjack.example',
    });
    const laptop = browser(bed, { ip: '192.0.2.50' });
    const secret = await enrol(laptop, owner);
    await bed.settle();
    bed.mailer.clear();
    const before = await bed.runtime.db
      .select()
      .from(schema.securityEvents)
      .where(eq(schema.securityEvents.kind, 'auth.two_factor_failed'));

    for (let attempt = 0; attempt < 30; attempt += 1) {
      const stranger = browser(bed, { ip: strangerAddress() });
      // A wrong password gives no challenge; codes without one, or with a made-up one, fail.
      await signIn(stranger, owner.email, 'falsches Passwort 0000');
      if (attempt % 2 === 1) stranger.cookies.set('billjack.two_factor', '2fa-erfunden.AAAA');
      const response = await sendCode(stranger, wrongCode(secret));
      expect(response.status).toBe(401);
      bed.clock.advance(20 * 60 * 1000); // past the account brake of the password step
    }
    await bed.settle();
    expect(bed.mailer.sent).toHaveLength(0);
    const after = await bed.runtime.db
      .select({ userId: schema.securityEvents.userId })
      .from(schema.securityEvents)
      .where(eq(schema.securityEvents.kind, 'auth.two_factor_failed'));
    expect(after.slice(before.length).every((event) => event.userId === null)).toBe(true);

    expect((await signIn(laptop, owner.email, owner.password)).status).toBe(200);
    expect((await sendCode(laptop, totpCode(secret))).status).toBe(200);
  });

  it('mails at most once in 24 hours, and a new password ends the code brake', async () => {
    const owner = await createTestAccount(bed, {
      name: 'Nele Jansen',
      email: 'nele@billjack.example',
    });
    const secret = await enrol(browser(bed, { ip: '192.0.2.60' }), owner);
    await bed.settle();
    bed.mailer.clear();
    const guess = async (): Promise<number> => {
      const attacker = browser(bed, { ip: strangerAddress() });
      await signIn(attacker, owner.email, owner.password);
      return (await sendCode(attacker, wrongCode(secret))).status;
    };
    const mailsToOwner = async () => {
      await bed.settle();
      return bed.mailer.sent.filter((mail) => mail.to === owner.email).length;
    };

    expect(await guess()).toBe(401);
    expect(await guess()).toBe(401);
    expect(await mailsToOwner()).toBe(1);
    bed.clock.advance(23 * 60 * 60 * 1000);
    expect(await guess()).toBe(401);
    expect(await mailsToOwner()).toBe(1);
    bed.clock.advance(2 * 60 * 60 * 1000);
    expect(await guess()).toBe(401);
    expect(await mailsToOwner()).toBe(2);

    // Three more: the brake is on (five free, the sixth set a wait).
    expect(await guess()).toBe(401);
    expect(await guess()).toBe(401);
    expect(await guess()).toBe(429);

    // The owner follows the mail and resets her password: the code step is open again for her.
    await resetPassword(owner, 'neues erfundenes Passwort 7');
    const phone = browser(bed, { ip: '192.0.2.61' });
    expect((await signIn(phone, owner.email, 'neues erfundenes Passwort 7')).status).toBe(200);
    expect((await sendCode(phone, totpCode(secret))).status).toBe(200);
  });
});
