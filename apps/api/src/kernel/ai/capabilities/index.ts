// The capability register (docs/architecture.md §7): every capability the AI layer offers,
// by its name in `AI_CAPABILITIES`. A module runs one through `runCapability` after checking the
// workspace's switches, agreement and limit.
import { categorizer } from './categorizer.ts';
import { matchSuggester } from './match-suggester.ts';
import { receiptExtractor } from './receipt-extractor.ts';
import { textDrafter } from './text-drafter.ts';

export const aiCapabilityRegister = {
  receipt_extraction: receiptExtractor,
  categorization: categorizer,
  match_assist: matchSuggester,
  text_draft: textDrafter,
} as const;

export {
  runCapability,
  type AiCapabilityDefinition,
  type AiRunResult,
  type AiSuggestionDraft,
} from './capability.ts';
export { categorizer, type BankLineForAi, type CategorizationInput } from './categorizer.ts';
export {
  matchSuggester,
  type MatchAssistInput,
  type MatchCandidateForAi,
} from './match-suggester.ts';
export {
  interpretReceiptExtraction,
  receiptExtractor,
  type ReceiptExtractionInput,
  type ReceiptExtractionOutput,
  type ReceiptFileMime,
} from './receipt-extractor.ts';
export { textDrafter, type TextDraftInput } from './text-drafter.ts';
