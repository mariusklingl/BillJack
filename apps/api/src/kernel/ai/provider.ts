// The port between BillJack and an AI provider (docs/architecture.md §7). The kernel knows
// capabilities and this interface only; the first implementation is Claude (`claude.ts`), tests
// use `FakeAiProvider` (`testing.ts`). A provider has no tools and executes nothing: it gets a
// request and returns an answer constrained to a schema – or why there is none.
import type { AiCallPurpose, AiFailureKind, AiModel, AiProviderName } from '@billjack/contracts';
import type { z } from 'zod';

export type AiEffort = 'low' | 'medium' | 'high';

/** What goes to the model besides the instructions: text, a PDF or a picture. */
export type AiContentPart =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'document'; readonly mime: 'application/pdf'; readonly bytes: Uint8Array }
  | {
      readonly type: 'image';
      readonly mime: 'image/png' | 'image/jpeg';
      readonly bytes: Uint8Array;
    };

export interface AiRequest<Wire> {
  readonly purpose: AiCallPurpose;
  readonly model: AiModel;
  /** The instructions; content of documents never goes here. */
  readonly system: string;
  readonly content: readonly AiContentPart[];
  /**
   * The answer's shape. The provider constrains the model to it (structured output) and the
   * answer is checked against it again – nothing else is ever read from an answer.
   */
  readonly output: z.ZodType<Wire>;
  readonly maxTokens: number;
  readonly effort: AiEffort;
}

export interface AiUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

/**
 * An answer arrived. `refused`: the model declined; `truncated`: it was cut off; `invalid`: it
 * did not match `output`. Only `ok` carries a value.
 */
export type AiOutcome<Wire> =
  | { readonly status: 'ok'; readonly value: Wire; readonly usage: AiUsage }
  | { readonly status: 'refused' | 'truncated' | 'invalid'; readonly usage: AiUsage };

export interface AiProvider {
  readonly name: AiProviderName;
  /** Throws `AiProviderError` when no answer arrived. */
  generate<Wire>(request: AiRequest<Wire>): Promise<AiOutcome<Wire>>;
  /** The smallest call: does the provider take the key and know the model? */
  ping(model: AiModel): Promise<AiUsage>;
}

/** No answer arrived. The kind is all it carries – never a text of the provider. */
export class AiProviderError extends Error {
  readonly kind: AiFailureKind;

  constructor(kind: AiFailureKind) {
    super(`AI provider failed: ${kind}`);
    this.name = 'AiProviderError';
    this.kind = kind;
  }
}

/** What a provider is built from: the opened key of the workspace and its optional address. */
export interface AiProviderConfig {
  readonly apiKey: string;
  /** `null`: the provider's own address. */
  readonly baseUrl: string | null;
}

export type AiProviderFactory = (config: AiProviderConfig) => AiProvider;
