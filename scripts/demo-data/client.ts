// A small client for the public API of BillJack, used by the demo data: it signs in like a person
// does (password and a code of the authenticator app) and keeps the session cookie. Nothing here
// touches the database – the seed only does what the app itself offers.
import { createHmac } from 'node:crypto';

/** RFC 6238 code (SHA-1, 30 s, 6 digits) – what the authenticator app shows. */
export function totp(base32Secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of base32Secret.replace(/=+$/, '').toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(method: string, path: string, status: number, body: string) {
    super(`${method} ${path} → ${String(status)} ${body.slice(0, 400)}`);
    this.status = status;
    this.body = body;
  }
}

export type Credentials = { email: string; password: string; totpSecret: string };

export class DemoClient {
  private readonly cookies = new Map<string, string>();
  private readonly apiUrl: string;
  /** The address of the web app: the API accepts changes only from this origin. */
  private readonly origin: string;
  private readonly credentials: Credentials;

  constructor(apiUrl: string, origin: string, credentials: Credentials) {
    this.apiUrl = apiUrl;
    this.origin = origin;
    this.credentials = credentials;
  }

  private async raw(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const isForm = body instanceof FormData;
    const response = await fetch(`${this.apiUrl}/api/v1${path}`, {
      method,
      headers: {
        Origin: this.origin,
        Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        ...(body === undefined || isForm ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      // The API never redirects: a redirect would carry the sign-in to an address nobody chose.
      redirect: 'error',
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const index = (pair ?? '').indexOf('=');
      if (index > 0) this.cookies.set(pair!.slice(0, index), pair!.slice(index + 1));
    }
    return response;
  }

  async signIn(): Promise<void> {
    const { email, password, totpSecret } = this.credentials;
    await this.send('POST', '/auth/sign-in', { email, password });
    // A code is accepted once: wait for the next 30-second step if a run of the seed used this one.
    await this.send('POST', '/auth/sign-in/two-factor', { code: totp(totpSecret) });
  }

  /** Answers the question "is it you?" for actions that ask for it again. */
  private async stepUp(): Promise<void> {
    const { password, totpSecret } = this.credentials;
    let code = totp(totpSecret);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await this.raw('POST', '/session/reauth', { password, code });
      if (response.status === 204) return;
      await new Promise((resolve) => setTimeout(resolve, 31_000));
      code = totp(totpSecret);
    }
    throw new Error('The identity check was not accepted.');
  }

  /** Sends a request; a 401 once triggers the identity check and a second try. */
  async send<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    let response = await this.raw(method, path, body);
    // The API limits how fast changes may follow each other: wait for the time it names.
    for (let attempt = 0; attempt < 8 && response.status === 429; attempt += 1) {
      const text = await response.text();
      const wait = Number(/"retryAfterSeconds":\s*(\d+)/.exec(text)?.[1] ?? 5);
      await new Promise((resolve) => setTimeout(resolve, (wait + 1) * 1000));
      response = await this.raw(method, path, body);
    }
    if (response.status === 401 && path !== '/auth/sign-in' && !path.startsWith('/auth/')) {
      await this.stepUp();
      response = await this.raw(method, path, body);
    }
    const text = await response.text();
    if (response.status >= 400) throw new ApiError(method, path, response.status, text);
    return (text === '' ? undefined : JSON.parse(text)) as T;
  }

  get<T = unknown>(path: string): Promise<T> {
    return this.send<T>('GET', path);
  }

  post<T = unknown>(path: string, body: unknown = {}): Promise<T> {
    return this.send<T>('POST', path, body);
  }

  put<T = unknown>(path: string, body: unknown): Promise<T> {
    return this.send<T>('PUT', path, body);
  }

  /** `multipart/form-data` with one file and some text fields. */
  upload<T = unknown>(
    path: string,
    file: { name: string; type: string; bytes: Uint8Array | string },
    fields: Record<string, string> = {},
  ): Promise<T> {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    form.set('file', new Blob([file.bytes], { type: file.type }), file.name);
    return this.send<T>('POST', path, form);
  }

  /** Every item of a list with a cursor. */
  async all<T>(path: string): Promise<T[]> {
    const items: T[] = [];
    let cursor: string | undefined;
    do {
      const separator = path.includes('?') ? '&' : '?';
      const page = await this.get<{ items: T[]; nextCursor?: string }>(
        `${path}${cursor === undefined ? '' : `${separator}cursor=${encodeURIComponent(cursor)}`}`,
      );
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    return items;
  }
}
