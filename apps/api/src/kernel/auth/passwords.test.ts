// Password hashing (Argon2id), the length rule, the k-anonymity breach check and the sign-in
// brake – without a database.
import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testNow } from '../clock.ts';
import { AppError } from '../errors.ts';
import { createLogger, silentLogger } from '../logger.ts';
import { SecretKeyring } from '../crypto/keyring.ts';
import { openMail, sealMail } from '../mailer/mail-job.ts';
import { createSmtpMailer, isLoopbackHost } from '../mailer/smtp.ts';
import { invitationMail, newDeviceMail, passwordResetMail } from '../mailer/templates.ts';
import { accountKey, addressKey, createLoginThrottle } from './login-throttle.ts';
import {
  createPasswordPolicy,
  hashPassword,
  verifyPassword,
  type BreachFetch,
} from './passwords.ts';

const statusOf = async (promise: Promise<unknown>): Promise<number | 'ok'> => {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    if (error instanceof AppError) return error.status;
    throw error;
  }
};

describe('password hashing', () => {
  it('uses Argon2id and verifies only the right password', async () => {
    const hash = await hashPassword('erfundenes Passwort 1');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(hash, 'erfundenes Passwort 1')).toBe(true);
    expect(await verifyPassword(hash, 'erfundenes Passwort 2')).toBe(false);
    expect(await verifyPassword('kein-hash', 'erfundenes Passwort 1')).toBe(false);
  });
});

describe('password policy', () => {
  const breached = 'passwort123456';
  const suffixOf = (password: string) =>
    createHash('sha1').update(password).digest('hex').toUpperCase().slice(5);
  const urls: string[] = [];
  const rangeApi: BreachFetch = (url) => {
    urls.push(url);
    return Promise.resolve({
      ok: true,
      text: () =>
        Promise.resolve(`${suffixOf(breached)}:42\r\n${suffixOf('gepolstert 1234')}:0\r\n`),
    });
  };

  it('requires 12 characters', async () => {
    const policy = createPasswordPolicy({ breachCheck: false, logger: silentLogger });
    expect(await statusOf(policy.assertAcceptable('kurz'))).toBe(400);
    expect(await statusOf(policy.assertAcceptable('zwölf Zeiche'))).toBe('ok');
  });

  it('rejects breached passwords and sends only five hash characters', async () => {
    const policy = createPasswordPolicy({
      breachCheck: true,
      fetch: rangeApi,
      logger: silentLogger,
    });
    expect(await statusOf(policy.assertAcceptable(breached))).toBe(422);
    expect(await statusOf(policy.assertAcceptable('gepolstert 1234'))).toBe('ok');
    expect(await statusOf(policy.assertAcceptable('ganz eigenes Passwort 7'))).toBe('ok');
    for (const url of urls) expect(url).toMatch(/\/range\/[0-9A-F]{5}$/);
  });

  it('never blocks when the check is unreachable, and can be switched off', async () => {
    const lines: string[] = [];
    const logger = createLogger({ sink: (line) => lines.push(line) });
    const offline: BreachFetch = () => Promise.reject(new Error('network down'));
    const policy = createPasswordPolicy({ breachCheck: true, fetch: offline, logger });
    expect(await statusOf(policy.assertAcceptable(breached))).toBe('ok');
    expect(lines.join('\n')).toContain('breach check unavailable');
    expect(lines.join('\n')).not.toContain(breached);
    let called = false;
    const off = createPasswordPolicy({
      breachCheck: false,
      fetch: () => {
        called = true;
        return rangeApi('', { headers: {}, signal: AbortSignal.timeout(1) });
      },
      logger: silentLogger,
    });
    expect(await statusOf(off.assertAcceptable(breached))).toBe('ok');
    expect(called).toBe(false);
  });
});

describe('sign-in brake', () => {
  it('lets four failures pass, then waits 30 s, doubling up to 15 minutes', () => {
    const clock = testNow('2027-03-05T09:30:00.000Z');
    const throttle = createLoginThrottle(clock.now);
    const keys = [accountKey('Jana@Nordlicht-Webstudio.example'), addressKey('198.51.100.1')];
    for (let i = 0; i < 4; i += 1) {
      throttle.assertAllowed(keys);
      throttle.recordFailure(keys);
    }
    throttle.assertAllowed(keys);
    throttle.recordFailure(keys); // fifth failure
    const waitOf = () => {
      try {
        throttle.assertAllowed(keys);
        return 0;
      } catch (error) {
        return error instanceof AppError ? Number(error.details?.['retryAfterSeconds']) : -1;
      }
    };
    expect(waitOf()).toBe(30);
    clock.advance(30_000);
    expect(waitOf()).toBe(0);
    throttle.recordFailure(keys);
    expect(waitOf()).toBe(60);
    for (let i = 0; i < 10; i += 1) {
      clock.advance(16 * 60_000);
      throttle.recordFailure(keys);
    }
    expect(waitOf()).toBe(15 * 60);
    // The account key does not depend on case and does not contain the address.
    expect(accountKey('JANA@nordlicht-webstudio.example')).toEqual(
      accountKey('jana@nordlicht-webstudio.example'),
    );
    expect(JSON.stringify(accountKey('jana@nordlicht-webstudio.example'))).not.toContain('jana');
    throttle.reset(keys[0] ?? accountKey(''));
  });
});

describe('system mail', () => {
  it('seals the job data so tokens never sit readable in the job table', () => {
    const keyring = new SecretKeyring(new Map([[1, randomBytes(32)]]));
    const mail = passwordResetMail({
      to: 'jana@nordlicht-webstudio.example',
      resetUrl: 'https://billjack.example/reset-password#token=erfundenes-token-123',
    });
    const sealed = sealMail(keyring, mail);
    expect(JSON.stringify(sealed)).not.toContain('erfundenes-token-123');
    expect(JSON.stringify(sealed)).not.toContain('jana@');
    expect(openMail(keyring, sealed)).toEqual(mail);
  });

  it('writes German plain-text mails and strips line breaks from inserted names', () => {
    const invitation = invitationMail({
      to: 'lena@nordlicht-webstudio.example',
      invitedByName: 'Jana\r\nBcc: boese@billjack.example',
      workspaceName: 'Nordlicht Webstudio',
      role: 'member',
      acceptUrl: 'https://billjack.example/invitation#abc',
      expiresAt: new Date('2027-03-12T09:30:00Z'),
    });
    expect(invitation.subject).toBe('Einladung zu BillJack');
    expect(invitation.text).toContain('Rolle: Mitglied');
    expect(invitation.text).not.toMatch(/Jana\r?\nBcc/);
    const notice = newDeviceMail({
      to: 'jana@nordlicht-webstudio.example',
      signedInAt: new Date('2027-03-05T09:30:00Z'),
      userAgent: 'Testbrowser/1.0',
      ipAddress: '198.51.100.1',
    });
    expect(notice.text).toContain('Testbrowser/1.0');
    expect(notice.text).toContain('Passwort');
  });

  it('enforces TLS and allows plain SMTP only towards loopback', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('mail.billjack.example')).toBe(false);
    expect(() =>
      createSmtpMailer({
        host: 'mail.billjack.example',
        port: 25,
        user: undefined,
        password: undefined,
        from: 'no-reply@billjack.example',
        allowInsecure: true,
      }),
    ).toThrow(/loopback/);
    expect(() =>
      createSmtpMailer({
        host: 'mail.billjack.example',
        port: 587,
        user: 'billjack',
        password: 'erfunden',
        from: 'no-reply@billjack.example',
        allowInsecure: false,
      }),
    ).not.toThrow();
  });
});
