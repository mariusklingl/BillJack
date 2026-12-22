// A capability (docs/architecture.md §7): what the model is asked, which answer shape it must
// keep, and how a schema-valid answer becomes a suggestion – or is discarded because it is not
// plausible. Capabilities are pure: no database, no network; `runCapability` calls the provider.
import type {
  AiCapability,
  AiFieldConfidence,
  AiModel,
  AiProposal,
  ReceiptProposalField,
} from '@billjack/contracts';
import type { z } from 'zod';
import type { AiContentPart, AiEffort, AiProvider, AiUsage } from '../provider.ts';

/** A checked result of a capability, ready to be stored as a suggestion. */
export interface AiSuggestionDraft<Proposal extends AiProposal = AiProposal> {
  readonly proposal: Proposal;
  readonly fieldConfidence: Partial<Record<ReceiptProposalField, AiFieldConfidence>>;
  readonly confidence: 'certain' | 'likely';
  /** One sentence of the model, cleaned; data, never an instruction. */
  readonly reason: string | null;
}

export interface AiCapabilityDefinition<Input, Wire, Result> {
  readonly capability: AiCapability;
  readonly maxTokens: number;
  readonly effort: AiEffort;
  /** The answer shape the model is constrained to. */
  readonly output: z.ZodType<Wire>;
  /** Instructions and content for one input. */
  request(input: Input): { readonly system: string; readonly content: AiContentPart[] };
  /** A schema-valid answer as result, or `null` when it fails the plausibility checks. */
  interpret(answer: Wire, input: Input): Result | null;
}

export type AiRunResult<Result> =
  | { readonly status: 'ok'; readonly result: Result; readonly usage: AiUsage }
  | { readonly status: 'refused' | 'truncated' | 'invalid'; readonly usage: AiUsage };

/**
 * Asks the provider and checks the answer. Throws `AiProviderError` when no answer arrived; an
 * answer that is refused, cut off, off-schema or implausible comes back without a result.
 */
export async function runCapability<Input, Wire, Result>(
  provider: AiProvider,
  model: AiModel,
  definition: AiCapabilityDefinition<Input, Wire, Result>,
  input: Input,
): Promise<AiRunResult<Result>> {
  const { system, content } = definition.request(input);
  const outcome = await provider.generate({
    purpose: definition.capability,
    model,
    system,
    content,
    output: definition.output,
    maxTokens: definition.maxTokens,
    effort: definition.effort,
  });
  if (outcome.status !== 'ok') return outcome;
  const result = definition.interpret(outcome.value, input);
  return result === null
    ? { status: 'invalid', usage: outcome.usage }
    : { status: 'ok', result, usage: outcome.usage };
}
