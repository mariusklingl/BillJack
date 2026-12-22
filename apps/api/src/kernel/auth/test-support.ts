// Test helpers for the identity routes: a client that keeps cookies like a browser, a TOTP
// generator (RFC 6238) for the authenticator app, and invented accounts. Test-only.
import { createHmac } from 'node:crypto';
import { schema, uuidv7 } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import type { Testbed } from '../testing/testbed.ts';
import { PUBLIC_ORIGIN } from '../testing/testbed.ts';
import { createAccount } from './accounts.ts';
import { hashPassword } from './passwords.ts';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('invalid base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** The secret of an `otpauth://totp/…?secret=…` URI. */
export function secretOf(totpUri: string): Buffer {
  const secret = new URL(totpUri).searchParams.get('secret');
  if (!secret) throw new Error('no secret in TOTP URI');
  return base32Decode(secret);
}

/** The 6-digit code of the authenticator app at `at` (30-second steps, SHA-1). */
export function totpCode(secret: Buffer, at: number = Date.now(), offsetSteps = 0): string {
  const counter = Math.floor(at / 1000 / 30) + offsetSteps;
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(message).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, '0');
}

export interface Browser {
  /** Sends a request with the stored cookies; stores the cookies of the response. */
  request(
    path: string,
    options?: { method?: string; body?: unknown; headers?: Record<string, string>; ip?: string },
  ): Promise<Response>;
  cookie(nameSuffix: string): string | undefined;
  readonly cookies: Map<string, string>;
  /** Raw `Set-Cookie` headers of the last response. */
  readonly lastSetCookies: string[];
}

let nextAddress = 0;

/** Every browser gets its own documentation address (RFC 5737), like separate people. */
function freshAddress(): string {
  nextAddress += 1;
  return `203.0.113.${(nextAddress % 250) + 1}`;
}

export function browser(bed: Testbed, defaults: { userAgent?: string; ip?: string } = {}): Browser {
  const defaultIp = defaults.ip ?? freshAddress();
  const cookies = new Map<string, string>();
  const lastSetCookies: string[] = [];
  return {
    cookies,
    lastSetCookies,
    cookie: (suffix) => [...cookies.entries()].find(([name]) => name.endsWith(suffix))?.[1],
    request: async (path, options = {}) => {
      const method = options.method ?? 'GET';
      const headers: Record<string, string> = {
        'User-Agent': defaults.userAgent ?? 'Testbrowser/1.0',
        ...options.headers,
      };
      if (cookies.size > 0) {
        headers['Cookie'] = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
      }
      headers['x-test-ip'] = options.ip ?? defaultIp;
      if (method !== 'GET' && method !== 'HEAD') headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | undefined;
      if (options.body !== undefined) {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      const response = await bed.app.request(path, {
        method,
        headers,
        ...(body === undefined ? {} : { body }),
      });
      lastSetCookies.length = 0;
      for (const line of response.headers.getSetCookie()) {
        lastSetCookies.push(line);
        const [pair = '', ...attributes] = line.split(';');
        const separator = pair.indexOf('=');
        const name = pair.slice(0, separator).trim();
        const value = pair.slice(separator + 1).trim();
        const expired = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '';
        if (expired) cookies.delete(name);
        else cookies.set(name, value);
      }
      return response;
    },
  };
}

export const TEST_PASSWORD = 'erfundenes Passwort 4711!';

export interface TestAccount {
  readonly userId: string;
  readonly email: string;
  readonly password: string;
}

/** An invented account with password (no second factor yet) and optional memberships. */
export async function createTestAccount(
  bed: Testbed,
  input: {
    readonly name: string;
    readonly email: string;
    readonly isInstanceAdmin?: boolean;
    readonly memberships?: readonly {
      workspaceId: string;
      role: 'owner' | 'member' | 'readonly';
    }[];
  },
): Promise<TestAccount> {
  const passwordHash = await hashPassword(TEST_PASSWORD);
  const now = bed.clock.now();
  const userId = await bed.runtime.db.transaction(async (tx) => {
    const id = await createAccount(
      tx,
      {
        name: input.name,
        email: input.email,
        passwordHash,
        isInstanceAdmin: input.isInstanceAdmin ?? false,
      },
      now,
    );
    for (const membership of input.memberships ?? []) {
      await tx.insert(schema.workspaceMembers).values({ ...membership, userId: id });
    }
    return id;
  });
  return { userId, email: input.email, password: TEST_PASSWORD };
}

/** Signs in and sets up the second factor; returns the TOTP secret for later codes. */
export async function enrol(client: Browser, account: TestAccount): Promise<Buffer> {
  const signIn = await client.request('/api/v1/auth/sign-in', {
    method: 'POST',
    body: { email: account.email, password: account.password },
  });
  if (signIn.status !== 200) throw new Error(`sign-in failed: ${signIn.status}`);
  const setup = await client.request('/api/v1/auth/two-factor/setup', {
    method: 'POST',
    body: { password: account.password },
  });
  if (setup.status !== 200) throw new Error(`two-factor setup failed: ${setup.status}`);
  const { totpUri } = (await setup.json()) as { totpUri: string };
  const secret = secretOf(totpUri);
  const confirm = await client.request('/api/v1/auth/two-factor/confirm', {
    method: 'POST',
    body: { code: totpCode(secret) },
  });
  if (confirm.status !== 200) throw new Error(`two-factor confirm failed: ${confirm.status}`);
  return secret;
}

/** A complete sign-in with password and code. */
export async function signInWithCode(
  client: Browser,
  account: TestAccount,
  secret: Buffer,
): Promise<void> {
  const signIn = await client.request('/api/v1/auth/sign-in', {
    method: 'POST',
    body: { email: account.email, password: account.password },
  });
  if (signIn.status !== 200) throw new Error(`sign-in failed: ${signIn.status}`);
  const code = await client.request('/api/v1/auth/sign-in/two-factor', {
    method: 'POST',
    body: { code: totpCode(secret) },
  });
  if (code.status !== 200) throw new Error(`code failed: ${code.status}`);
}

/** Current session row of a user (for assertions). */
export async function sessionsOf(bed: Testbed, userId: string) {
  return bed.runtime.db
    .select()
    .from(schema.sessions)
    .where(and(eq(schema.sessions.userId, userId)));
}

export const newId = (): string => uuidv7();
