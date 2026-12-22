// Everything the request pipeline and `access()` need at request time. Routes of modules are
// defined before the kernel exists (at import time), so `access()` looks the kernel up from the
// request's context, where the pipeline bound it as the very first step.
import type { Context } from 'hono';
import type { SessionResolver } from '../contract.ts';
import type { KernelRuntime } from '../runtime.ts';
import type { RateLimiter } from './rate-limit.ts';

export interface RateLimitRule {
  readonly limit: number;
  readonly windowSeconds: number;
}

export interface HttpKernel {
  readonly runtime: KernelRuntime;
  readonly sessions: SessionResolver;
  readonly rateLimiter: RateLimiter;
  readonly rateLimits: {
    readonly ip: RateLimitRule;
    readonly session: RateLimitRule;
    /** Per API token, in addition to the limit per address. */
    readonly token: RateLimitRule;
  };
  /** Origin of `PUBLIC_URL`, e.g. `https://billjack.example`. */
  readonly publicOrigin: string;
  readonly production: boolean;
  /** Client address for rate limits; see `clientAddress` for proxies. */
  readonly clientIp: (c: Context) => string;
  /**
   * Runs a request through the whole application, pipeline included – how the MCP endpoint
   * calls the token routes (`forwardAsToken`). `env` is the server binding of the outer request.
   */
  readonly dispatch: (request: Request, env: unknown) => Promise<Response>;
}

const kernels = new WeakMap<Context, HttpKernel>();

export function bindKernel(c: Context, kernel: HttpKernel): void {
  kernels.set(c, kernel);
}

export function kernelOf(c: Context): HttpKernel {
  const kernel = kernels.get(c);
  if (!kernel) throw new Error('Route reached without the kernel pipeline');
  return kernel;
}
