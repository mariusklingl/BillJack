// The reasons of a suggestion as words (ALC-02). The API sends fixed signal codes, never texts
// with user data; the words are written here.
import type { MatchReason, MatchSignal } from '@billjack/contracts';
import { allocationText } from './allocation.messages.ts';

const SIGNAL_TEXT = {
  number_in_reference: 'signalNumber',
  amount_exact: 'signalAmountExact',
  amount_within_tolerance: 'signalAmountTolerance',
  iban_matches_contact: 'signalIban',
  name_similar: 'signalName',
  original_amount_matches: 'signalOriginal',
  date_close: 'signalDate',
  combination_sum: 'signalCombination',
  rule_matches: 'signalRule',
} as const satisfies Record<MatchSignal, string>;

export const signalText = (code: MatchSignal): string => allocationText(SIGNAL_TEXT[code]);

/** "Gleicher Betrag, Nummer im Verwendungszweck, IBAN gehört zum Kontakt." – one sentence. */
export function reasonSentence(reasons: readonly MatchReason[]): string {
  if (reasons.length === 0) return allocationText('reasonNone');
  const words = reasons.map((reason) => signalText(reason.code));
  const [first = '', ...rest] = words;
  const head = first.charAt(0).toUpperCase() + first.slice(1);
  return `${[head, ...rest].join(', ')}.`;
}
