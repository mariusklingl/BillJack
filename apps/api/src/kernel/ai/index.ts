// What modules use from the AI layer: the provider port, the Claude provider,
// the policy for base addresses and the capability register.
export {
  aiCapabilityRegister,
  categorizer,
  interpretReceiptExtraction,
  matchSuggester,
  receiptExtractor,
  runCapability,
  textDrafter,
  type AiCapabilityDefinition,
  type AiRunResult,
  type AiSuggestionDraft,
  type BankLineForAi,
  type CategorizationInput,
  type MatchAssistInput,
  type MatchCandidateForAi,
  type ReceiptExtractionInput,
  type ReceiptFileMime,
  type TextDraftInput,
} from './capabilities/index.ts';
export { ANTHROPIC_BASE_URL, createClaudeProvider, type ClaudeProviderOptions } from './claude.ts';
export { aiPolicyFromEnv, STRICT_AI_POLICY, type AiPolicy } from './policy.ts';
export {
  AiProviderError,
  type AiContentPart,
  type AiEffort,
  type AiOutcome,
  type AiProvider,
  type AiProviderConfig,
  type AiProviderFactory,
  type AiRequest,
  type AiUsage,
} from './provider.ts';
