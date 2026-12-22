// Runs the dispatcher in the worker: as long as events are waiting it dispatches batch after
// batch, otherwise it polls at a short interval. Errors are logged and retried with a pause.
import type { KernelRuntime } from '../runtime.ts';
import { dispatchPendingEvents } from './dispatcher.ts';
import type { HandlerIndex } from './handlers.ts';

export interface DispatchLoop {
  stop(): Promise<void>;
}

export interface DispatchLoopOptions {
  readonly intervalMs?: number;
  readonly batchSize?: number;
}

export function startDispatchLoop(
  runtime: KernelRuntime,
  handlers: HandlerIndex,
  options: DispatchLoopOptions = {},
): DispatchLoop {
  const intervalMs = options.intervalMs ?? 1_000;
  const batchSize = options.batchSize ?? 100;
  const logger = runtime.logger.child({ component: 'dispatcher' });
  let running = true;
  let wake: (() => void) | undefined;

  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  const loop = (async () => {
    while (running) {
      try {
        const dispatched = await dispatchPendingEvents(runtime, handlers, batchSize);
        if (dispatched < batchSize) await pause(intervalMs);
      } catch (error) {
        logger.error('event dispatch failed', { error });
        await pause(intervalMs * 5);
      }
    }
  })();

  return {
    stop: async () => {
      running = false;
      wake?.();
      await loop;
    },
  };
}
