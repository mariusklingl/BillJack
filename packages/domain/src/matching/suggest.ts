// The capabilities `MatchSuggester` and `Categorizer` (docs/architecture.md §7) and their
// rule-based first version. A capability only proposes – it books nothing, reads nothing and
// writes nothing; the allocation module stores its results as `suggestions`. A later AI provider
// implements the same interfaces with `source: 'model:<id>'`.
import type {
  MatchReason,
  MatchTier,
  RuleAction,
  RuleConditions,
  SuggestionCapability,
  SuggestionProposal,
} from '@billjack/contracts';
import { findCombinations } from './combinations.ts';
import { normalizeText, referenceMentions } from './normalize.ts';
import { ruleMatches } from './rules.ts';
import {
  confidenceOf,
  directionOf,
  LIKELY_POINTS,
  scoreCombination,
  scoreDocument,
  scoreOf,
  tierOf,
  type MatchContext,
  type MatchDocument,
  type MatchLine,
  type Score,
} from './score.ts';

/** A rule of the user as the capabilities see it. */
export interface SuggestionRule {
  readonly id: string;
  /** Lower runs first. */
  readonly priority: number;
  readonly conditions: RuleConditions;
  readonly action: RuleAction;
}

export interface SuggestionInput {
  readonly line: MatchLine;
  /** Open documents of the workspace (any direction; the capability picks). */
  readonly documents: readonly MatchDocument[];
  /** Active rules of the user. */
  readonly rules: readonly SuggestionRule[];
  /** Contacts that carry the IBAN of the line. */
  readonly contactIdsOfIban: ReadonlySet<string>;
  /** Up to which difference an amount counts as "nearly" (R-ZUO-04). */
  readonly toleranceCents: number;
}

export interface SuggestionResult {
  readonly capability: SuggestionCapability;
  /** `rule` or `model:<id>`. */
  readonly source: string;
  readonly proposal: SuggestionProposal;
  /** Identifies the same proposal across runs. */
  readonly proposalKey: string;
  readonly confidence: number;
  readonly tier: MatchTier;
  readonly reasons: readonly MatchReason[];
  /** Sure, exact amount, and exactly one document number in the reference (ALC-07). */
  readonly bulkConfirmable: boolean;
}

/** Proposes documents a bank line settles. */
export interface MatchSuggester {
  readonly source: string;
  suggest(input: SuggestionInput): Promise<readonly SuggestionResult[]>;
}

/** Proposes a category for a bank line without a document. */
export interface Categorizer {
  readonly source: string;
  categorize(input: SuggestionInput): Promise<readonly SuggestionResult[]>;
}

/** At most this many match suggestions per line are kept. */
export const MAX_MATCH_SUGGESTIONS = 5;

export const matchProposalKey = (targets: readonly { id: string }[]): string =>
  `m:${targets
    .map((target) => target.id)
    .sort()
    .join(',')}`;

export const directProposalKey = (categoryId: string): string => `d:${categoryId}`;

/** The rules that hold for the line, in order of priority. */
export function matchingRules(line: MatchLine, rules: readonly SuggestionRule[]): SuggestionRule[] {
  return rules
    .filter((rule) => ruleMatches(rule.conditions, line))
    .sort((a, b) => a.priority - b.priority);
}

/** What does not depend on a single document: number hits, IBAN contacts, rule contacts. */
export function matchContextOf(input: SuggestionInput): MatchContext {
  const ruleContactIds = new Set<string>();
  for (const rule of matchingRules(input.line, input.rules)) {
    if (rule.action.kind === 'contact') ruleContactIds.add(rule.action.contactId);
  }
  const numberHits = new Set(
    input.documents
      .filter((doc) => referenceMentions(input.line.reference, doc.number))
      .map((doc) => doc.id),
  );
  return {
    contactIdsOfIban: input.contactIdsOfIban,
    numberHits,
    ruleContactIds,
    toleranceCents: input.toleranceCents,
  };
}

/** The documents the line can settle: same direction, something open. */
export function settleableDocuments(input: SuggestionInput): MatchDocument[] {
  const direction = directionOf(input.line);
  return input.documents.filter((doc) => doc.settledBy === direction && doc.openCents > 0);
}

export interface ScoredDocument {
  readonly document: MatchDocument;
  readonly score: Score;
}

/** Every settleable document with its score, best first – the search of the workbench. */
export function scoreDocuments(input: SuggestionInput): ScoredDocument[] {
  const context = matchContextOf(input);
  return settleableDocuments(input)
    .map((document) => ({ document, score: scoreDocument(input.line, document, context) }))
    .sort(
      (a, b) =>
        b.score.points - a.score.points ||
        (a.document.dueDate ?? '9999').localeCompare(b.document.dueDate ?? '9999'),
    );
}

function resultOf(
  capability: SuggestionCapability,
  proposal: SuggestionProposal,
  proposalKey: string,
  score: Score,
  bulkConfirmable: boolean,
): SuggestionResult {
  return {
    capability,
    source: 'rule',
    proposal,
    proposalKey,
    confidence: confidenceOf(score.points),
    tier: tierOf(score.points),
    reasons: score.reasons,
    bulkConfirmable,
  };
}

const partyKeyOf = (doc: MatchDocument): string | null =>
  doc.contactId ?? (normalizeText(doc.counterpartyName) || null);

/** The rule-based `MatchSuggester` (docs/business-rules.md, "Vorschlags-Bewertung"). */
export const ruleBasedMatchSuggester: MatchSuggester = {
  source: 'rule',
  suggest: (input) => {
    const context = matchContextOf(input);
    const candidates = settleableDocuments(input);
    const hitsAmongCandidates = candidates.filter((doc) => context.numberHits.has(doc.id)).length;
    const results: SuggestionResult[] = [];

    for (const doc of candidates) {
      const score = scoreDocument(input.line, doc, context);
      if (score.points < LIKELY_POINTS) continue;
      const amountCents = Math.min(input.line.openCents, doc.openCents);
      const targets = [{ type: doc.type, id: doc.id, amountCents }];
      const codes = new Set(score.reasons.map((reason) => reason.code));
      const bulkConfirmable =
        tierOf(score.points) === 'sure' &&
        codes.has('number_in_reference') &&
        codes.has('amount_exact') &&
        hitsAmongCandidates === 1;
      results.push(
        resultOf(
          'match',
          { kind: 'match', targets },
          matchProposalKey(targets),
          score,
          bulkConfirmable,
        ),
      );
    }

    const byId = new Map(candidates.map((doc) => [doc.id, doc]));
    const ordered = [...candidates].sort((a, b) =>
      (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'),
    );
    const combinations = findCombinations(
      input.line.openCents,
      ordered.map((doc) => ({ id: doc.id, openCents: doc.openCents, partyKey: partyKeyOf(doc) })),
    );
    for (const ids of combinations) {
      const docs = ids.map((id) => byId.get(id)).filter((doc) => doc !== undefined);
      const score = scoreCombination(input.line, docs, context);
      if (score.points < LIKELY_POINTS) continue;
      const targets = docs.map((doc) => ({
        type: doc.type,
        id: doc.id,
        amountCents: doc.openCents,
      }));
      results.push(
        resultOf('match', { kind: 'match', targets }, matchProposalKey(targets), score, false),
      );
    }

    results.sort((a, b) => b.confidence - a.confidence);
    return Promise.resolve(results.slice(0, MAX_MATCH_SUGGESTIONS));
  },
};

/** The rule-based `Categorizer`: the user's rules with a direct booking (ALC-08). */
export const ruleBasedCategorizer: Categorizer = {
  source: 'rule',
  categorize: (input) => {
    const results: SuggestionResult[] = [];
    const seen = new Set<string>();
    for (const rule of matchingRules(input.line, input.rules)) {
      if (rule.action.kind !== 'direct' || seen.has(rule.action.categoryId)) continue;
      seen.add(rule.action.categoryId);
      results.push(
        resultOf(
          'categorize',
          { kind: 'direct', categoryId: rule.action.categoryId, ruleId: rule.id },
          directProposalKey(rule.action.categoryId),
          scoreOf(['rule_matches']),
          false,
        ),
      );
    }
    return Promise.resolve(results);
  },
};
