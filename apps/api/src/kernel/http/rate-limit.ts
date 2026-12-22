// Rate limits (docs/security.md §2): fixed windows per key. The store sits behind an
// interface; the first implementation keeps counters in the process (one API instance). A shared
// store (Postgres or Redis) can replace it without touching the callers.
import { AppError } from '../errors.ts';

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  /** Seconds until the window resets – sent as `Retry-After`. */
  readonly retryAfterSeconds: number;
}

export interface RateLimiter {
  /** Counts one hit for `key` and decides. */
  hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitDecision>;
}

interface Window {
  count: number;
  resetAt: number;
}

/** Counters in memory. Expired windows are swept so the map cannot grow without bound. */
export function createMemoryRateLimiter(now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, Window>();
  let nextSweep = 0;

  const sweep = (time: number): void => {
    if (time < nextSweep) return;
    nextSweep = time + 60_000;
    for (const [key, window] of windows) if (window.resetAt <= time) windows.delete(key);
  };

  return {
    hit: (key, limit, windowSeconds) => {
      const time = now();
      sweep(time);
      let window = windows.get(key);
      if (!window || window.resetAt <= time) {
        window = { count: 0, resetAt: time + windowSeconds * 1000 };
        windows.set(key, window);
      }
      window.count += 1;
      const retryAfterSeconds = Math.max(1, Math.ceil((window.resetAt - time) / 1000));
      return Promise.resolve({
        allowed: window.count <= limit,
        remaining: Math.max(0, limit - window.count),
        retryAfterSeconds,
      });
    },
  };
}

export function rateLimited(retryAfterSeconds: number): AppError {
  return new AppError(429, 'RATE_LIMITED', 'Too many requests', { retryAfterSeconds });
}

/** Throws `429 RATE_LIMITED` when the key is over its limit. */
export async function enforceRateLimit(
  limiter: RateLimiter,
  key: string,
  rule: { readonly limit: number; readonly windowSeconds: number },
): Promise<void> {
  const decision = await limiter.hit(key, rule.limit, rule.windowSeconds);
  if (!decision.allowed) throw rateLimited(decision.retryAfterSeconds);
}
