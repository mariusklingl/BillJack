// Password hashing and the password policy (docs/security.md §3).
//
// Hashing: Argon2id with the OWASP baseline (19 MiB memory, 2 passes, 1 lane) via
// @node-rs/argon2 – the hash string carries its parameters, so they can be raised later.
//
// Policy: 12 to 200 characters (the Zod schemas of @billjack/contracts) and not in a known data
// breach. The breach check uses the k-anonymity range API of "Have I Been Pwned": only the first
// five hex characters of the SHA-1 leave the server; responses are padded. A network failure or
// timeout does not block the user (fail open) – the length rule still applies.
import { createHash } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { AppError } from '../errors.ts';
import type { Logger } from '../logger.ts';

const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1, outputLen: 32 };

export function hashPassword(password: string): Promise<string> {
  // @node-rs/argon2 uses Argon2id unless told otherwise (its `Algorithm` is a const enum).
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
  } catch {
    return false; // malformed hash: never a match, never an exception towards the caller
  }
}

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;

/** `fetch` as far as the breach check needs it – injectable for tests. */
export type BreachFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<{
  ok: boolean;
  text(): Promise<string>;
}>;

export interface PasswordPolicyOptions {
  /** `PASSWORD_BREACH_CHECK=off` disables the online check (air-gapped instances). */
  readonly breachCheck: boolean;
  readonly fetch?: BreachFetch;
  readonly timeoutMs?: number;
  readonly logger: Logger;
}

export interface PasswordPolicy {
  /** Throws `422 PASSWORD_REJECTED` for a password that must not be used. */
  assertAcceptable(password: string): Promise<void>;
}

const RANGE_API = 'https://api.pwnedpasswords.com/range/';

export function passwordRejected(): AppError {
  return new AppError(
    422,
    'PASSWORD_REJECTED',
    'This password appears in a known data breach; choose another one',
  );
}

export function createPasswordPolicy(options: PasswordPolicyOptions): PasswordPolicy {
  const fetchRange: BreachFetch = options.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? 3_000;

  async function isBreached(password: string): Promise<boolean> {
    const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    try {
      const response = await fetchRange(`${RANGE_API}${prefix}`, {
        headers: { 'Add-Padding': 'true', 'User-Agent': 'BillJack-password-check' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error('breach check answered with an error status');
      const body = await response.text();
      for (const line of body.split('\n')) {
        const [candidate, count] = line.trim().split(':');
        // Padding entries have a count of 0.
        if (candidate === suffix && Number(count) > 0) return true;
      }
      return false;
    } catch {
      options.logger.warn('password breach check unavailable; continuing without it');
      return false;
    }
  }

  return {
    assertAcceptable: async (password) => {
      if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
          issues: [{ path: 'password', message: 'Expected 12 to 200 characters' }],
        });
      }
      if (options.breachCheck && (await isBreached(password))) throw passwordRejected();
    },
  };
}
