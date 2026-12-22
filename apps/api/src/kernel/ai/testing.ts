// Test-only: a provider that answers from a script instead of the network. It behaves like the
// real one where it matters – an answer is checked against the request's schema, so a scripted
// answer that does not fit arrives as `invalid` – and it records every request with the key it
// was built with, so tests can check what would have left the system. No test calls a real
// service.
import type { AiFailureKind, AiModel } from '@billjack/contracts';
import {
  AiProviderError,
  type AiOutcome,
  type AiProvider,
  type AiProviderConfig,
  type AiProviderFactory,
  type AiRequest,
  type AiUsage,
} from './provider.ts';

/** What the fake answers next: raw model output (checked like a real answer), a stop or a failure. */
export type FakeAnswer =
  | { readonly output: unknown; readonly usage?: AiUsage }
  | { readonly stop: 'refused' | 'truncated'; readonly usage?: AiUsage }
  | { readonly failure: AiFailureKind };

export interface FakeAiRecord {
  readonly config: AiProviderConfig;
  /** `null` for a connection test. */
  readonly request: AiRequest<unknown> | null;
  readonly model: AiModel;
}

export interface FakeAi {
  readonly factory: AiProviderFactory;
  /** Every request that reached the fake, in order. */
  readonly records: FakeAiRecord[];
  /** Answers in order; when empty, `fallback` answers. */
  readonly queue: FakeAnswer[];
  fallback: FakeAnswer;
  reset(): void;
}

const USAGE: AiUsage = { inputTokens: 1_000, outputTokens: 200 };

export function createFakeAi(): FakeAi {
  const records: FakeAiRecord[] = [];
  const queue: FakeAnswer[] = [];
  const fake: FakeAi = {
    records,
    queue,
    fallback: { failure: 'unavailable' },
    reset() {
      records.length = 0;
      queue.length = 0;
      fake.fallback = { failure: 'unavailable' };
    },
    factory: (config) => {
      const take = (): FakeAnswer => queue.shift() ?? fake.fallback;
      const provider: AiProvider = {
        name: 'anthropic',
        generate<Wire>(request: AiRequest<Wire>): Promise<AiOutcome<Wire>> {
          records.push({ config, request, model: request.model });
          const answer = take();
          if ('failure' in answer) return Promise.reject(new AiProviderError(answer.failure));
          const usage = answer.usage ?? USAGE;
          if ('stop' in answer) return Promise.resolve({ status: answer.stop, usage });
          const parsed = request.output.safeParse(answer.output);
          return Promise.resolve(
            parsed.success
              ? { status: 'ok', value: parsed.data, usage }
              : { status: 'invalid', usage },
          );
        },
        ping(model: AiModel): Promise<AiUsage> {
          records.push({ config, request: null, model });
          const answer = take();
          if ('failure' in answer) return Promise.reject(new AiProviderError(answer.failure));
          if ('stop' in answer && answer.stop === 'refused') {
            return Promise.reject(new AiProviderError('refused'));
          }
          return Promise.resolve({ inputTokens: 10, outputTokens: 2 });
        },
      };
      return provider;
    },
  };
  return fake;
}
