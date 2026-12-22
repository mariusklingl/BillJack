import { describe, expect, it } from 'vitest';
import { MailTransportError } from './failure.ts';
import { mailPolicyFromEnv, STRICT_MAIL_POLICY } from './policy.ts';
import { isInternalAddress, resolveTarget, type Lookup } from './target.ts';

const answers =
  (table: Record<string, string[]>): Lookup =>
  (host) =>
    table[host] ? Promise.resolve(table[host]) : Promise.reject(new Error('ENOTFOUND'));

const lookup = answers({
  'smtp.billjack.example': ['203.0.114.10'],
  'intern.billjack.example': ['10.0.0.5'],
  'gemischt.billjack.example': ['203.0.114.10', '192.168.1.20'],
  'metadata.billjack.example': ['169.254.169.254'],
  'v6.billjack.example': ['2a00:1450:4001:80b::200e'],
  localhost: ['127.0.0.1', '::1'],
});

const reason = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof MailTransportError ? error.kind : 'other error';
  }
};

const starttls = (host: string, port = 587) => ({ host, port, security: 'starttls' as const });

describe('mail target check (SSRF)', () => {
  it('refuses private, loopback, link-local and metadata addresses', async () => {
    for (const host of [
      '127.0.0.1',
      '10.0.0.5',
      '169.254.169.254',
      '::1',
      '[::1]',
      '172.16.4.2',
      '192.168.178.1',
      '100.64.0.1',
      '0.0.0.0',
      'fd00::1',
      'fe80::1',
      '::ffff:10.0.0.5',
      '::ffff:127.0.0.1',
      'localhost',
    ]) {
      expect(await reason(resolveTarget(starttls(host), STRICT_MAIL_POLICY, lookup)), host).toBe(
        'host_not_allowed',
      );
    }
  });

  it('refuses a name that resolves to a private address – also when only one answer is', async () => {
    for (const host of [
      'intern.billjack.example',
      'gemischt.billjack.example',
      'metadata.billjack.example',
    ]) {
      expect(await reason(resolveTarget(starttls(host), STRICT_MAIL_POLICY, lookup)), host).toBe(
        'host_not_allowed',
      );
    }
  });

  it('connects to exactly the checked address and keeps the name for the certificate', async () => {
    const target = await resolveTarget(
      starttls('smtp.billjack.example'),
      STRICT_MAIL_POLICY,
      lookup,
    );
    expect(target).toEqual({
      address: '203.0.114.10',
      port: 587,
      security: 'starttls',
      servername: 'smtp.billjack.example',
    });
    const v6 = await resolveTarget(
      starttls('v6.billjack.example', 465),
      STRICT_MAIL_POLICY,
      lookup,
    );
    expect(v6.address).toBe('2a00:1450:4001:80b::200e');
  });

  it('allows only 465, 587 and 993 towards public servers, more only by switch', async () => {
    expect(
      await reason(
        resolveTarget(starttls('smtp.billjack.example', 25), STRICT_MAIL_POLICY, lookup),
      ),
    ).toBe('port_not_allowed');
    const policy = mailPolicyFromEnv({ MAIL_EXTRA_PORTS: '2525' }).policy;
    expect(
      await reason(resolveTarget(starttls('smtp.billjack.example', 2525), policy, lookup)),
    ).toBe('resolved');
  });

  it('refuses an unencrypted connection to a public server, even with the switch', async () => {
    const plain = { host: 'smtp.billjack.example', port: 587, security: 'none' as const };
    expect(await reason(resolveTarget(plain, STRICT_MAIL_POLICY, lookup))).toBe(
      'insecure_connection',
    );
    const devPolicy = { ...STRICT_MAIL_POLICY, allowPrivateHosts: true };
    expect(await reason(resolveTarget(plain, devPolicy, lookup))).toBe('insecure_connection');
  });

  it('with MAIL_ALLOW_PRIVATE_HOSTS reaches a local mail catcher on any port, also unencrypted', async () => {
    const devPolicy = { ...STRICT_MAIL_POLICY, allowPrivateHosts: true };
    const target = await resolveTarget(
      { host: '127.0.0.1', port: 1025, security: 'none' },
      devPolicy,
      lookup,
    );
    expect(target).toMatchObject({ address: '127.0.0.1', port: 1025, servername: undefined });
  });

  it('reports a name that does not resolve', async () => {
    expect(
      await reason(
        resolveTarget(starttls('unbekannt.billjack.example'), STRICT_MAIL_POLICY, lookup),
      ),
    ).toBe('host_not_found');
  });

  it('classifies public addresses as public', () => {
    expect(isInternalAddress('203.0.114.10')).toBe(false);
    expect(isInternalAddress('2a00:1450:4001:80b::200e')).toBe(false);
    expect(isInternalAddress('kein-ip')).toBe(true);
  });
});

describe('mail policy from the environment', () => {
  it('is strict by default and in production, with a warning for an ignored switch', () => {
    expect(mailPolicyFromEnv({}).policy).toEqual(STRICT_MAIL_POLICY);
    const production = mailPolicyFromEnv({
      NODE_ENV: 'production',
      MAIL_ALLOW_PRIVATE_HOSTS: 'true',
    });
    expect(production.policy.allowPrivateHosts).toBe(false);
    expect(production.warnings).toEqual([expect.stringContaining('MAIL_ALLOW_PRIVATE_HOSTS')]);
    expect(
      mailPolicyFromEnv({ NODE_ENV: 'development', MAIL_ALLOW_PRIVATE_HOSTS: 'true' }).policy
        .allowPrivateHosts,
    ).toBe(true);
  });

  it('reports wrong values by variable name only', () => {
    const result = mailPolicyFromEnv({
      MAIL_EXTRA_PORTS: '25,abc',
      MAIL_ALLOW_PRIVATE_HOSTS: 'ja',
    });
    expect(result.policy).toEqual(STRICT_MAIL_POLICY);
    expect(result.problems.join('\n')).toMatch(/MAIL_EXTRA_PORTS/);
    expect(result.problems.join('\n')).toMatch(/MAIL_ALLOW_PRIVATE_HOSTS/);
    expect(result.problems.join('\n')).not.toMatch(/abc|ja/);
  });
});
