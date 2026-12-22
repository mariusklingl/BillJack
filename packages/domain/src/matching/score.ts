// The rule-based scoring of a bank line against an open document (docs/business-rules.md,
// "Vorschlags-Bewertung", ALC-02). Every point comes from a fixed signal; the signals are the
// reasons a suggestion shows. Pure: no database, no clock.
import type { MatchReason, MatchSignal, MatchTier } from '@billjack/contracts';
import { namesSimilar } from './normalize.ts';

/** Points per signal – the table of the business rules. */
export const SIGNAL_POINTS: Readonly<Record<MatchSignal, number>> = {
  number_in_reference: 50,
  amount_exact: 30,
  amount_within_tolerance: 15,
  iban_matches_contact: 20,
  name_similar: 10,
  original_amount_matches: 30,
  date_close: 10,
  combination_sum: 25,
  rule_matches: 40,
};

/** From here a match may be confirmed with others at once (ALC-07). */
export const SURE_POINTS = 80;
/** From here a match is suggested; below it appears in the search only. */
export const LIKELY_POINTS = 40;

export function tierOf(points: number): MatchTier {
  if (points >= SURE_POINTS) return 'sure';
  if (points >= LIKELY_POINTS) return 'likely';
  return 'weak';
}

/** The points as a confidence of 0–100. */
export function confidenceOf(points: number): number {
  return Math.max(0, Math.min(100, points));
}

export interface ForeignAmount {
  /** Minor units of `currency`, positive. */
  readonly amountCents: number;
  readonly currency: string;
}

/** What matching needs to know about a bank line. */
export interface MatchLine {
  /** Signed: + money in, − money out. */
  readonly amountCents: number;
  /** What is still open on the line, positive. */
  readonly openCents: number;
  readonly bookingDate: string;
  readonly reference: string | null;
  readonly counterpartyName: string | null;
  readonly counterpartyIban: string | null;
  /** The card payment in its own currency (BNK-07). */
  readonly original: ForeignAmount | null;
}

/** An open document a bank line could settle. */
export interface MatchDocument {
  readonly type: 'invoice' | 'receipt';
  readonly id: string;
  /** An invoice of `kind: 'correction'` that owes a refund. */
  readonly isCorrection: boolean;
  readonly number: string | null;
  readonly contactId: string | null;
  readonly counterpartyName: string | null;
  readonly documentDate: string | null;
  readonly dueDate: string | null;
  readonly grossCents: number;
  /** What can still be paid (or refunded), positive. */
  readonly openCents: number;
  /** The amount of a receipt in a foreign currency (RCP-07). */
  readonly original: ForeignAmount | null;
  /** Which money settles it: `in` (invoices, income) or `out` (expenses, refunds). */
  readonly settledBy: 'in' | 'out';
  /** What settling it is: a `payment` or a `refund` (R-ZUO-03, R-KOR-05). */
  readonly kind: 'payment' | 'refund';
}

/** Facts about the line that do not depend on one document. */
export interface MatchContext {
  /** Contacts that carry the IBAN of the line. */
  readonly contactIdsOfIban: ReadonlySet<string>;
  /** Documents whose number the reference mentions. */
  readonly numberHits: ReadonlySet<string>;
  /** Contacts a matching rule of the user points to. */
  readonly ruleContactIds: ReadonlySet<string>;
  /** Up to which difference an amount counts as "nearly" (R-ZUO-04). */
  readonly toleranceCents: number;
}

export interface Score {
  readonly points: number;
  readonly reasons: MatchReason[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `to` (both `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function scoreOf(signals: readonly MatchSignal[]): Score {
  const reasons = signals.map((code) => ({ code, points: SIGNAL_POINTS[code] }));
  return { points: reasons.reduce((sum, reason) => sum + reason.points, 0), reasons };
}

/** The direction of the money of a line. */
export function directionOf(line: Pick<MatchLine, 'amountCents'>): 'in' | 'out' {
  return line.amountCents > 0 ? 'in' : 'out';
}

/** The signals that hold for this line and document, without the amount signals. */
function partySignals(line: MatchLine, doc: MatchDocument, context: MatchContext): MatchSignal[] {
  const signals: MatchSignal[] = [];
  if (doc.contactId !== null && context.contactIdsOfIban.has(doc.contactId)) {
    signals.push('iban_matches_contact');
  }
  if (namesSimilar(line.counterpartyName, doc.counterpartyName)) signals.push('name_similar');
  if (doc.contactId !== null && context.ruleContactIds.has(doc.contactId)) {
    signals.push('rule_matches');
  }
  return signals;
}

/**
 * Scores one document for a line (ALC-02). The caller passes only documents the line can
 * settle (`settledBy` = direction of the line).
 */
export function scoreDocument(line: MatchLine, doc: MatchDocument, context: MatchContext): Score {
  const signals: MatchSignal[] = [];
  if (context.numberHits.has(doc.id)) signals.push('number_in_reference');
  const difference = Math.abs(line.openCents - doc.openCents);
  if (difference === 0) signals.push('amount_exact');
  else if (difference <= context.toleranceCents) signals.push('amount_within_tolerance');
  signals.push(...partySignals(line, doc, context));
  if (
    line.original !== null &&
    doc.original !== null &&
    line.original.currency === doc.original.currency &&
    line.original.amountCents === doc.original.amountCents
  ) {
    signals.push('original_amount_matches');
  }
  if (doc.documentDate !== null) {
    const days = daysBetween(doc.documentDate, line.bookingDate);
    if (days >= 0 && days <= 10) signals.push('date_close');
  }
  return scoreOf(signals);
}

/**
 * Scores several documents settled together by one line (ALC-03): the sum matches, plus what
 * all of them share – IBAN, name, rule, and the numbers when every one is mentioned.
 */
export function scoreCombination(
  line: MatchLine,
  docs: readonly MatchDocument[],
  context: MatchContext,
): Score {
  const signals: MatchSignal[] = ['combination_sum'];
  if (docs.every((doc) => context.numberHits.has(doc.id))) signals.push('number_in_reference');
  const shared = docs
    .map((doc) => new Set(partySignals(line, doc, context)))
    .reduce((common, next) => new Set([...common].filter((signal) => next.has(signal))));
  signals.push(...shared);
  return scoreOf(signals);
}
