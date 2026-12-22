export {
  findCombinations,
  type CombinationDocument,
  type CombinationOptions,
} from './combinations.ts';
export {
  documentNumberPattern,
  namesSimilar,
  normalizeText,
  referenceMentions,
} from './normalize.ts';
export { conditionHolds, ruleMatches, type RuleLine } from './rules.ts';
export {
  confidenceOf,
  daysBetween,
  directionOf,
  LIKELY_POINTS,
  scoreCombination,
  scoreDocument,
  scoreOf,
  SIGNAL_POINTS,
  SURE_POINTS,
  tierOf,
  type ForeignAmount,
  type MatchContext,
  type MatchDocument,
  type MatchLine,
  type Score,
} from './score.ts';
export {
  directProposalKey,
  matchContextOf,
  matchingRules,
  matchProposalKey,
  MAX_MATCH_SUGGESTIONS,
  ruleBasedCategorizer,
  ruleBasedMatchSuggester,
  scoreDocuments,
  settleableDocuments,
  type Categorizer,
  type MatchSuggester,
  type ScoredDocument,
  type SuggestionInput,
  type SuggestionResult,
  type SuggestionRule,
} from './suggest.ts';
export { tenDayRule, type TenDayRuleInput, type TenDayRuleResult } from './ten-day-rule.ts';
