// The logger of a workspace route: the structured logger of the kernel with
// the request ID. Log what happened (a name, a status), never the data of the request.
import type { Context } from 'hono';
import type { AppEnv } from '../contract.ts';
import type { Logger } from '../logger.ts';
import { kernelOf } from './kernel-binding.ts';

export function requestLogger(c: Context<AppEnv>, component: string): Logger {
  return kernelOf(c).runtime.logger.child({ component, requestId: c.get('requestId') });
}
