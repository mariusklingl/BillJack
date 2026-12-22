// The pinned fetch against a local TLS server: the request goes to the one checked address while
// the certificate is checked against the host name; internal targets are refused without the
// switch; redirects come back unfollowed; size and time limits hold; plain http never goes out.
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NetTargetError, resolveHost, type Lookup } from './address.ts';
import { createPinnedFetch, OutgoingHttpError } from './pinned-fetch.ts';
import { TEST_TLS_CERT, TEST_TLS_KEY } from './test-tls.ts';

let server: Server;
let port: number;
const seen: { host: string | undefined; path: string | undefined; body: string }[] = [];
let lookups = 0;

beforeAll(async () => {
  server = createServer({ key: TEST_TLS_KEY, cert: TEST_TLS_CERT }, (req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      seen.push({ host: req.headers.host, path: req.url, body });
      if (req.url === '/redirect') {
        res.writeHead(302, { location: 'https://169.254.169.254/latest/meta-data' });
        res.end();
      } else if (req.url === '/large') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('x'.repeat(4096));
      } else if (req.url === '/slow') {
        setTimeout(() => res.end('late'), 2_000);
      } else {
        res.writeHead(200, { 'content-type': 'application/json', 'x-answer': 'yes' });
        res.end(JSON.stringify({ ok: true }));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Resolves the invented names to the local server, counting every lookup. */
const lookup: Lookup = (host) => {
  lookups += 1;
  if (host === 'ai.billjack.example') return Promise.resolve(['127.0.0.1']);
  if (host === 'public.billjack.example') return Promise.resolve(['203.0.114.20']);
  return Promise.reject(new Error('ENOTFOUND'));
};

const local = (path: string) => `https://ai.billjack.example:${String(port)}${path}`;

const fetchWith = (overrides: Partial<Parameters<typeof createPinnedFetch>[0]> = {}) =>
  createPinnedFetch({
    allowPrivateHosts: true,
    lookup,
    maxResponseBytes: 1024,
    timeoutMs: 1_000,
    ca: TEST_TLS_CERT,
    ...overrides,
  });

const kindOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    if (error instanceof NetTargetError || error instanceof OutgoingHttpError) return error.kind;
    return error instanceof Error ? error.name : 'other';
  }
};

describe('createPinnedFetch', () => {
  it('reaches the checked address once, with the host name for TLS and the Host header', async () => {
    lookups = 0;
    const response = await fetchWith()(local('/v1/messages'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"hello":"world"}',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-answer')).toBe('yes');
    expect(await response.json()).toEqual({ ok: true });
    expect(lookups).toBe(1);
    expect(seen.at(-1)).toEqual({
      host: `ai.billjack.example:${String(port)}`,
      path: '/v1/messages',
      body: '{"hello":"world"}',
    });
  });

  it('refuses an internal target without the switch – before any connection', async () => {
    const before = seen.length;
    expect(await kindOf(fetchWith({ allowPrivateHosts: false })(local('/')))).toBe(
      'host_not_allowed',
    );
    expect(
      await kindOf(fetchWith({ allowPrivateHosts: false })('https://169.254.169.254/latest')),
    ).toBe('host_not_allowed');
    expect(seen.length).toBe(before);
  });

  it('never sends plain http or credentials in the address', async () => {
    expect(await kindOf(fetchWith()(`http://ai.billjack.example:${String(port)}/`))).toBe(
      'insecure_url',
    );
    expect(await kindOf(fetchWith()(`https://a:b@ai.billjack.example:${String(port)}/`))).toBe(
      'insecure_url',
    );
  });

  it('returns a redirect without following it', async () => {
    const before = seen.length;
    const response = await fetchWith()(local('/redirect'));
    expect(response.status).toBe(302);
    expect(seen.length).toBe(before + 1);
  });

  it('stops at the size limit and the time limit', async () => {
    expect(await kindOf(fetchWith()(local('/large')))).toBe('response_too_large');
    expect(await kindOf(fetchWith({ timeoutMs: 200 })(local('/slow')))).toBe('timeout');
  });

  it('checks the certificate against the host name', async () => {
    // Without the test certificate as trusted root the self-signed server is refused.
    const { ca: _ignored, ...untrusted } = {
      allowPrivateHosts: true,
      lookup,
      maxResponseBytes: 1024,
      timeoutMs: 1_000,
      ca: TEST_TLS_CERT,
    };
    expect(await kindOf(createPinnedFetch(untrusted)(local('/')))).toBe('connection_failed');
    // A name the certificate is not issued for fails although it resolves to the same server.
    const otherName: Lookup = () => Promise.resolve(['127.0.0.1']);
    expect(
      await kindOf(fetchWith({ lookup: otherName })(`https://127.0.0.1:${String(port)}/`)),
    ).toBe('connection_failed');
  });

  it('honours an abort signal', async () => {
    const controller = new AbortController();
    const pending = fetchWith({ timeoutMs: 5_000 })(local('/slow'), { signal: controller.signal });
    controller.abort();
    expect(await kindOf(pending)).toBe('AbortError');
  });
});

describe('resolveHost', () => {
  it('refuses a name with one internal answer and reports unknown names', async () => {
    const mixed: Lookup = () => Promise.resolve(['203.0.114.20', '10.0.0.5']);
    expect(
      await kindOf(resolveHost('mixed.billjack.example', { allowPrivateHosts: false }, mixed)),
    ).toBe('host_not_allowed');
    expect(
      await kindOf(resolveHost('nowhere.billjack.example', { allowPrivateHosts: false }, lookup)),
    ).toBe('host_not_found');
    await expect(
      resolveHost('public.billjack.example', { allowPrivateHosts: false }, lookup),
    ).resolves.toMatchObject({ address: '203.0.114.20', internal: false });
  });
});
