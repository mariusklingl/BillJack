// Brakes for guessing (docs/security.md §2, §3): failed sign-ins, second-factor codes and
// re-authentications are counted per account and per client address. After a number of free
// attempts every further failure doubles the wait, up to a ceiling – a growing wait instead of a
// permanent lock. Only failures are counted; a check against a key that has to wait is refused
// before anything is verified, so a 429 says nothing about the password.
//
// Who can fill which counter (no lock-out of the owner by third parties):
//   - `accountKey` (password step, typed address): anyone who knows the address. It therefore
//     does not apply to a device that completed a sign-in of this account before; such a device
//     is braked by its own `deviceKey` instead (known-device.ts). A password reset clears it.
//   - `codeKey` (second-factor step): only someone who knows the password reaches it. The owner
//     is told by mail (sign-in-notice.ts) and gets rid of the guesser by changing the password,
//     which also clears this counter.
//   - `addressKey`: only the client address itself.
//
// The account key is a hash of the normalised address and is used whether or not the account
// exists: an unknown address is braked exactly like a known one (no account enumeration).
//
// Counters live in the process, like the request rate limits of 0.2a (one API instance). The
// store sits behind this interface so a shared store can replace it.
import { createHash } from 'node:crypto';
import { rateLimited } from '../http/rate-limit.ts';

export interface ThrottleRule {
  /** Failures without any wait. */
  readonly freeAttempts: number;
  /** Wait after the first failure beyond the free ones; doubles with every further failure. */
  readonly baseWaitSeconds: number;
  readonly maxWaitSeconds: number;
  /** A counter is forgotten after this long without a new failure. */
  readonly forgetAfterSeconds: number;
}

export const ACCOUNT_RULE: ThrottleRule = {
  freeAttempts: 4,
  baseWaitSeconds: 30,
  maxWaitSeconds: 15 * 60,
  forgetAfterSeconds: 24 * 60 * 60,
};

/**
 * The second-factor step per account, beyond better-auth's fixed lock (10 failures, 15 min):
 * after five free failures the wait doubles from one minute up to six hours, so a guesser who
 * knows the password gets a few codes a day at most (≈ 3·10⁻⁶ success per code).
 */
export const CODE_RULE: ThrottleRule = {
  freeAttempts: 5,
  baseWaitSeconds: 60,
  maxWaitSeconds: 6 * 60 * 60,
  forgetAfterSeconds: 7 * 24 * 60 * 60,
};

export const ADDRESS_RULE: ThrottleRule = {
  freeAttempts: 20,
  baseWaitSeconds: 30,
  maxWaitSeconds: 15 * 60,
  forgetAfterSeconds: 24 * 60 * 60,
};

interface Entry {
  failures: number;
  blockedUntil: number;
  lastFailure: number;
  forgetAfterMs: number;
}

export interface ThrottleKey {
  readonly key: string;
  readonly rule: ThrottleRule;
}

export interface LoginThrottle {
  /** Throws `429 RATE_LIMITED` (with `retryAfterSeconds`) while any key has to wait. */
  assertAllowed(keys: readonly ThrottleKey[]): void;
  recordFailure(keys: readonly ThrottleKey[]): void;
  /** After a success: the counter of this key starts again. */
  reset(key: ThrottleKey): void;
}

/** The throttle key of an account, derived from the address typed – existing or not. */
export function accountKey(email: string): ThrottleKey {
  const digest = createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest('hex');
  return { key: `account:${digest}`, rule: ACCOUNT_RULE };
}

export function userKey(userId: string): ThrottleKey {
  return { key: `user:${userId}`, rule: ACCOUNT_RULE };
}

/** The second-factor step of an account (reached only with the right password). */
export function codeKey(userId: string): ThrottleKey {
  return { key: `code:${userId}`, rule: CODE_RULE };
}

/** A device that completed a sign-in of the account before (known-device.ts). */
export function deviceKey(deviceId: string): ThrottleKey {
  return { key: `device:${deviceId}`, rule: ACCOUNT_RULE };
}

export function addressKey(ip: string): ThrottleKey {
  return { key: `ip:${ip}`, rule: ADDRESS_RULE };
}

export function createLoginThrottle(now: () => Date): LoginThrottle {
  const entries = new Map<string, Entry>();
  let nextSweep = 0;

  const sweep = (time: number): void => {
    if (time < nextSweep) return;
    nextSweep = time + 60_000;
    for (const [key, entry] of entries) {
      if (time >= entry.blockedUntil && time - entry.lastFailure > entry.forgetAfterMs) {
        entries.delete(key);
      }
    }
  };

  const current = (key: ThrottleKey, time: number): Entry | undefined => {
    const entry = entries.get(key.key);
    if (entry && time - entry.lastFailure > key.rule.forgetAfterSeconds * 1000) {
      entries.delete(key.key);
      return undefined;
    }
    return entry;
  };

  return {
    assertAllowed: (keys) => {
      const time = now().getTime();
      sweep(time);
      let waitMs = 0;
      for (const key of keys) {
        const entry = current(key, time);
        if (entry && entry.blockedUntil > time)
          waitMs = Math.max(waitMs, entry.blockedUntil - time);
      }
      if (waitMs > 0) throw rateLimited(Math.ceil(waitMs / 1000));
    },
    recordFailure: (keys) => {
      const time = now().getTime();
      for (const key of keys) {
        const entry = current(key, time) ?? {
          failures: 0,
          blockedUntil: 0,
          lastFailure: time,
          forgetAfterMs: key.rule.forgetAfterSeconds * 1000,
        };
        entry.failures += 1;
        entry.lastFailure = time;
        const beyond = entry.failures - key.rule.freeAttempts;
        if (beyond > 0) {
          const waitSeconds = Math.min(
            key.rule.maxWaitSeconds,
            key.rule.baseWaitSeconds * 2 ** Math.min(beyond - 1, 20),
          );
          entry.blockedUntil = time + waitSeconds * 1000;
        }
        entries.set(key.key, entry);
      }
    },
    reset: (key) => {
      entries.delete(key.key);
    },
  };
}
