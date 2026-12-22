// The address check behind every outgoing connection a workspace can name (SSRF protection):
// unusual forms of internal addresses are refused like the plain ones.
import { describe, expect, it } from 'vitest';
import { isAllowedPublicPort, isInternalAddress, resolveHost } from './address.ts';

const internal = [
  '127.0.0.1',
  '10.1.2.3',
  '169.254.169.254',
  '100.64.0.1',
  '0.0.0.0',
  '255.255.255.255',
  '::1',
  '::',
  '::ffff:127.0.0.1',
  '::ffff:7f00:1',
  '0:0:0:0:0:ffff:169.254.169.254',
  '64:ff9b::7f00:1',
  '2002:7f00:1::',
  'fe80::1',
  'fd00::1',
  'fe80::1%lo0',
  '::1%1',
  // IPv4-compatible (deprecated, ::/96) – not routed by current kernels, still not public.
  '::127.0.0.1',
  '::a9fe:a9fe',
];

describe('isInternalAddress', () => {
  for (const address of internal) {
    it(`refuses ${address}`, () => {
      expect(isInternalAddress(address)).toBe(true);
    });
  }

  it('accepts a public address', () => {
    expect(isInternalAddress('93.184.216.34')).toBe(false);
    expect(isInternalAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });
});

describe('resolveHost', () => {
  it('refuses a host whose second answer is internal (rebinding with several A records)', async () => {
    await expect(
      resolveHost('mix.billjack.example', { allowPrivateHosts: false }, () =>
        Promise.resolve(['93.184.216.34', '127.0.0.1']),
      ),
    ).rejects.toMatchObject({ kind: 'host_not_allowed' });
  });

  it('refuses short and numeric IPv4 forms once the resolver expanded them', async () => {
    // getaddrinfo turns "127.1" or "2130706433" into 127.0.0.1 – the answer is checked.
    await expect(
      resolveHost('127.1', { allowPrivateHosts: false }, () => Promise.resolve(['127.0.0.1'])),
    ).rejects.toMatchObject({ kind: 'host_not_allowed' });
  });

  it('refuses a bracketed IPv6 loopback literal', async () => {
    await expect(resolveHost('[::1]', { allowPrivateHosts: false })).rejects.toMatchObject({
      kind: 'host_not_allowed',
    });
  });
});

describe('isAllowedPublicPort', () => {
  it('allows 443 and the unprivileged range, nothing below', () => {
    expect([443, 1024, 8443, 65535].every(isAllowedPublicPort)).toBe(true);
    expect([0, 22, 25, 80, 465, 587, 993, 1023, 65536].some(isAllowedPublicPort)).toBe(false);
  });
});
