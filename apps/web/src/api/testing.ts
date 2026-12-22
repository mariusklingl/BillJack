// Helpers for tests: a scripted `fetch` that records every call. Not imported by app code.
import type { FetchLike } from './transport.ts';

export type RecordedCall = { url: string; method: string; body: unknown; headers: Headers };

export type Reply = Response | ((call: RecordedCall) => Response | Promise<Response>);

export function json(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export function apiFailure(
  status: number,
  code: string,
  details?: Record<string, unknown>,
): Response {
  return json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );
}

/** Replies are used in order; the last one repeats. */
export function scriptedFetch(...replies: Reply[]) {
  const calls: RecordedCall[] = [];
  let index = 0;
  const fetchLike: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = init?.body;
    const call: RecordedCall = {
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    const reply = replies[Math.min(index, replies.length - 1)];
    index += 1;
    if (!reply) throw new Error('scriptedFetch: no reply defined');
    return typeof reply === 'function' ? reply(call) : reply.clone();
  };
  return { fetch: fetchLike, calls };
}
