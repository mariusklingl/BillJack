// Target checks and the outgoing request without a database: the switch for private targets is
// ignored in production; plain http only towards private receivers; a slow receiver runs into the
// time limit; every subscribable event type has a definition.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WEBHOOK_EVENT_TYPES } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { webhookEventDefinitions, webhookHandlers } from './fan-out.ts';
import {
  checkTarget,
  sendDelivery,
  STRICT_WEBHOOK_POLICY,
  webhookPolicyFromEnv,
} from './outbound.ts';

const lookup = (host: string) =>
  host === 'hooks.billjack.example'
    ? Promise.resolve(['203.0.114.20'])
    : Promise.reject(new Error('not found'));

describe('webhookPolicyFromEnv', () => {
  it('allows private targets only outside production and only with "true"', () => {
    expect(webhookPolicyFromEnv({ WEBHOOK_ALLOW_PRIVATE_HOSTS: 'true' }).allowPrivateHosts).toBe(
      true,
    );
    expect(
      webhookPolicyFromEnv({ WEBHOOK_ALLOW_PRIVATE_HOSTS: 'true', NODE_ENV: 'production' })
        .allowPrivateHosts,
    ).toBe(false);
    expect(webhookPolicyFromEnv({ WEBHOOK_ALLOW_PRIVATE_HOSTS: '1' }).allowPrivateHosts).toBe(
      false,
    );
    expect(webhookPolicyFromEnv({}).allowPrivateHosts).toBe(false);
  });
});

describe('checkTarget', () => {
  it('pins the checked address of a public https host', async () => {
    const check = await checkTarget(
      'https://hooks.billjack.example/a',
      STRICT_WEBHOOK_POLICY,
      lookup,
    );
    expect(check).toMatchObject({ ok: true, target: { address: '203.0.114.20', family: 4 } });
  });

  it('refuses the port of another service on a public host; 443 and unprivileged ports pass', async () => {
    for (const port of [22, 25, 80, 587, 993]) {
      expect(
        await checkTarget(
          `https://hooks.billjack.example:${port}/a`,
          STRICT_WEBHOOK_POLICY,
          lookup,
        ),
      ).toEqual({ ok: false, reason: 'port_not_allowed' });
    }
    for (const port of [443, 1024, 8443]) {
      expect(
        await checkTarget(
          `https://hooks.billjack.example:${port}/a`,
          STRICT_WEBHOOK_POLICY,
          lookup,
        ),
      ).toMatchObject({ ok: true });
    }
  });

  it('refuses http to a public host even with the switch on', async () => {
    expect(
      await checkTarget('http://hooks.billjack.example/a', { allowPrivateHosts: true }, lookup),
    ).toEqual({ ok: false, reason: 'not_https' });
  });

  it('allows http to a private receiver only with the switch on', async () => {
    expect(await checkTarget('http://127.0.0.1:9/a', STRICT_WEBHOOK_POLICY, lookup)).toEqual({
      ok: false,
      reason: 'private_address',
    });
    expect(
      await checkTarget('http://127.0.0.1:9/a', { allowPrivateHosts: true }, lookup),
    ).toMatchObject({ ok: true });
  });

  it('refuses IPv4-mapped and other internal IPv6 forms', async () => {
    for (const url of ['https://[::ffff:127.0.0.1]/', 'https://[fd00::1]/', 'https://[fe80::1]/']) {
      expect(await checkTarget(url, STRICT_WEBHOOK_POLICY, lookup)).toEqual({
        ok: false,
        reason: 'private_address',
      });
    }
  });

  it('refuses unknown hosts and non-URLs', async () => {
    expect(
      await checkTarget('https://nirgends.billjack.example/', STRICT_WEBHOOK_POLICY, lookup),
    ).toEqual({ ok: false, reason: 'host_not_found' });
    expect(await checkTarget('kein url', STRICT_WEBHOOK_POLICY, lookup)).toEqual({
      ok: false,
      reason: 'not_https',
    });
  });
});

describe('sendDelivery', () => {
  it('stops a receiver that does not answer within the time limit', async () => {
    const server = createServer(() => {
      // never answers
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const outcome = await sendDelivery(
        { url: new URL(`http://127.0.0.1:${String(port)}/`), address: '127.0.0.1', family: 4 },
        { body: '{}', headers: {} },
        { timeoutMs: 200, maxResponseBytes: 1_024 },
      );
      expect(outcome).toEqual({ ok: false, kind: 'timeout', status: null });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reports a refused connection', async () => {
    const outcome = await sendDelivery(
      { url: new URL('http://127.0.0.1:9/'), address: '127.0.0.1', family: 4 },
      { body: '{}', headers: {} },
      { timeoutMs: 2_000, maxResponseBytes: 1_024 },
    );
    expect(outcome).toEqual({ ok: false, kind: 'connection_failed', status: null });
  });
});

describe('fan-out', () => {
  it('has one handler per subscribable event type', () => {
    expect(
      webhookEventDefinitions()
        .map((definition) => definition.type)
        .sort(),
    ).toEqual([...WEBHOOK_EVENT_TYPES].sort());
    expect(webhookHandlers().map((handler) => handler.name)).toContain(
      'api_access.webhook_invoice_finalized',
    );
  });
});
