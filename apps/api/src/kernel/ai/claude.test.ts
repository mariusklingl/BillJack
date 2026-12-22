// The Claude provider without a real service: a recording stand-in for `fetch` (the SDK's own test
// seam) answers like the Messages API, and one test goes through the pinned fetch to a local TLS
// server acting as a compatible gateway. Checked: how the request is built (key, address, model,
// structured output, file as document, no tools), how each kind of answer is read, and that
// nothing of the process environment (ANTHROPIC_API_KEY, ANTHROPIC_BASE_URL) is ever used.
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { NetTargetError } from '../net/address.ts';
import type { PinnedFetch } from '../net/pinned-fetch.ts';
import { TEST_TLS_CERT, TEST_TLS_KEY } from '../net/test-tls.ts';
import { ANTHROPIC_BASE_URL, createClaudeProvider } from './claude.ts';
import { STRICT_AI_POLICY } from './policy.ts';
import { AiProviderError, type AiRequest } from './provider.ts';

const KEY = 'sk-test-erfunden-workspace-0001';

interface Seen {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown>;
}

function scripted(answers: (() => Response)[]): { fetch: PinnedFetch; seen: Seen[] } {
  const seen: Seen[] = [];
  const fetch: PinnedFetch = (input, init = {}) => {
    const body =
      typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    seen.push({
      url: input instanceof Request ? input.url : input.toString(),
      headers: new Headers(init.headers),
      body,
    });
    const next = answers.shift();
    return next ? Promise.resolve(next()) : Promise.reject(new Error('no answer scripted'));
  };
  return { fetch, seen };
}

const json =
  (status: number, body: unknown, headers: Record<string, string> = {}) =>
  () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });

const message = (stopReason: string, text: string) =>
  json(200, {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text },
    ],
    stop_reason: stopReason,
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 1234, output_tokens: 56 },
  });

const output = z.object({ total_cents: z.number().int().nullable() });

const request = (overrides: Partial<AiRequest<z.infer<typeof output>>> = {}) => ({
  purpose: 'receipt_extraction' as const,
  model: 'claude-opus-5-5' as const,
  system: 'Lies den Beleg.',
  content: [
    {
      type: 'document' as const,
      mime: 'application/pdf' as const,
      bytes: new TextEncoder().encode('%PDF-1.7 erfunden'),
    },
    { type: 'text' as const, text: 'Kategorien: keine' },
  ],
  output,
  maxTokens: 16_000,
  effort: 'medium' as const,
  ...overrides,
});

const provider = (fetch: PinnedFetch, baseUrl: string | null = null) =>
  createClaudeProvider({ apiKey: KEY, baseUrl, policy: STRICT_AI_POLICY, fetch });

const failureOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof AiProviderError ? error.kind : 'other error';
  }
};

const ENV_NAMES = ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN'] as const;
const savedEnv = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of ENV_NAMES) {
    const value = savedEnv[name];
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
});

describe('createClaudeProvider – request', () => {
  it('sends the workspace key to the provider address with structured output and no tools', async () => {
    // Values of this process must never stand in for those of the workspace.
    process.env['ANTHROPIC_API_KEY'] = 'sk-process-environment';
    process.env['ANTHROPIC_BASE_URL'] = 'https://process.billjack.example';
    process.env['ANTHROPIC_AUTH_TOKEN'] = 'process-token';
    const { fetch, seen } = scripted([message('end_turn', '{"total_cents":4760}')]);

    const outcome = await provider(fetch).generate(request());

    expect(outcome).toEqual({
      status: 'ok',
      value: { total_cents: 4760 },
      usage: { inputTokens: 1234, outputTokens: 56 },
    });
    const [call] = seen;
    expect(call?.url).toBe(`${ANTHROPIC_BASE_URL}/v1/messages`);
    // The SDK sends the key as bearer credential; only the workspace's key, nothing else.
    expect(call?.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(call?.headers.get('x-api-key')).toBeNull();
    expect(call?.body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16_000,
      system: 'Lies den Beleg.',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'document',
              source: {
                type: 'base64',
                media_type: 'application/pdf',
                data: Buffer.from('%PDF-1.7 erfunden').toString('base64'),
              },
            },
            { type: 'text', text: 'Kategorien: keine' },
          ],
        },
      ],
    });
    expect(call?.body).not.toHaveProperty('tools');
  });

  it('uses the base address of the workspace when one is set', async () => {
    const { fetch, seen } = scripted([message('end_turn', '{"total_cents":null}')]);
    await provider(fetch, 'https://gateway.billjack.example/anthropic').generate(request());
    expect(seen[0]?.url).toBe('https://gateway.billjack.example/anthropic/v1/messages');
  });

  it('sends a picture as image block', async () => {
    const { fetch, seen } = scripted([message('end_turn', '{"total_cents":1}')]);
    await provider(fetch).generate(
      request({
        content: [{ type: 'image', mime: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) }],
      }),
    );
    expect(seen[0]?.body).toMatchObject({
      messages: [{ content: [{ type: 'image', source: { media_type: 'image/png' } }] }],
    });
  });
});

describe('createClaudeProvider – answers', () => {
  it('reads refused, cut-off and off-schema answers as such – never as data', async () => {
    const cases: [() => Response, string][] = [
      [message('refusal', '{"total_cents":4760}'), 'refused'],
      [message('max_tokens', '{"total_cents":47'), 'truncated'],
      [message('model_context_window_exceeded', ''), 'truncated'],
      [message('end_turn', 'Der Betrag ist 47,60 €.'), 'invalid'],
      [message('end_turn', '{"total_cents":"4760"}'), 'invalid'],
      [message('end_turn', '{"total_cents":47.6}'), 'invalid'],
      [message('tool_use', '{"total_cents":4760}'), 'invalid'],
      [message('schema_enforcement_failed', ''), 'invalid'],
    ];
    for (const [answer, status] of cases) {
      const { fetch } = scripted([answer]);
      const outcome = await provider(fetch).generate(request());
      expect(outcome.status).toBe(status);
      expect(outcome).not.toHaveProperty('value');
    }
  });

  it('turns failures into kinds without any text of the provider', async () => {
    const error = (status: number) =>
      json(
        status,
        { type: 'error', error: { type: 'x', message: `geheimer Text ${KEY}` } },
        { 'retry-after': '0', 'x-should-retry': 'false' },
      );
    const cases: [number, string][] = [
      [400, 'bad_request'],
      [401, 'auth_failed'],
      [403, 'permission_denied'],
      [404, 'model_not_found'],
      [429, 'rate_limited'],
      [500, 'unavailable'],
      [529, 'overloaded'],
    ];
    for (const [status, kind] of cases) {
      const { fetch } = scripted([error(status), error(status)]);
      let caught: unknown;
      try {
        await provider(fetch).generate(request());
      } catch (thrown) {
        caught = thrown;
      }
      expect(caught).toBeInstanceOf(AiProviderError);
      expect((caught as AiProviderError).kind).toBe(kind);
      expect((caught as AiProviderError).message).not.toContain('geheimer');
      expect((caught as AiProviderError).message).not.toContain(KEY);
    }
  });

  it('reports a refused address as host_not_allowed', async () => {
    const refused: PinnedFetch = () => Promise.reject(new NetTargetError('host_not_allowed'));
    expect(await failureOf(provider(refused).generate(request()))).toBe('host_not_allowed');
    expect(await failureOf(provider(refused).ping('claude-opus-5-5'))).toBe('host_not_allowed');
  });

  it('pings with the smallest call', async () => {
    const { fetch, seen } = scripted([message('end_turn', 'OK')]);
    await expect(provider(fetch).ping('claude-haiku-5-5')).resolves.toEqual({
      inputTokens: 1234,
      outputTokens: 56,
    });
    expect(seen[0]?.body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 64 });
  });
});

describe('createClaudeProvider – through the pinned fetch', () => {
  let server: Server;
  let port: number;
  const keys: (string | undefined)[] = [];

  beforeAll(async () => {
    server = createServer({ key: TEST_TLS_KEY, cert: TEST_TLS_CERT }, (req, res) => {
      keys.push(req.headers.authorization);
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'msg_gateway',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5-5',
            content: [{ type: 'text', text: '{"total_cents":990}' }],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 5 },
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('reaches a gateway on a private address only with the switch', async () => {
    const gateway = `https://gateway.billjack.example:${String(port)}`;
    const lookup = () => Promise.resolve(['127.0.0.1']);
    const allowed = createClaudeProvider({
      apiKey: KEY,
      baseUrl: gateway,
      policy: { allowPrivateHosts: true },
      lookup,
      ca: TEST_TLS_CERT,
    });
    await expect(allowed.generate(request())).resolves.toMatchObject({
      status: 'ok',
      value: { total_cents: 990 },
    });
    expect(keys).toEqual([`Bearer ${KEY}`]);

    const strict = createClaudeProvider({
      apiKey: KEY,
      baseUrl: gateway,
      policy: STRICT_AI_POLICY,
      lookup,
      ca: TEST_TLS_CERT,
    });
    expect(await failureOf(strict.generate(request()))).toBe('host_not_allowed');
    expect(keys).toHaveLength(1);
  });
});
