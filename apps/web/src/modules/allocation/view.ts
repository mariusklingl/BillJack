// What the workbench shows of a suggestion: the card text, the hint in the queue. Suggestions
// carry only IDs and amounts; the numbers and names come from the scored candidates of the same
// bank line (`GET /candidates`) and from the categories.
import type { Category, MatchCandidate, Suggestion, Transaction } from '@billjack/contracts';
import { formatDate, formatMoney, type Suggestion as CardSuggestion } from '../../ui/index.ts';
import { allocationText } from './allocation.messages.ts';
import { reasonSentence } from './signals.ts';

export type Lookup = {
  readonly candidates: ReadonlyMap<string, MatchCandidate>;
  readonly categories: ReadonlyMap<string, Category>;
};

export const EMPTY_LOOKUP: Lookup = { candidates: new Map(), categories: new Map() };

export const lookupOf = (
  candidates: readonly MatchCandidate[],
  categories: readonly Category[],
): Lookup => ({
  candidates: new Map(candidates.map((candidate) => [candidate.id, candidate])),
  categories: new Map(categories.map((category) => [category.id, category])),
});

/** The best suggestion first: sure before likely, then the higher score. */
export function bySureness(suggestions: readonly Suggestion[]): Suggestion[] {
  const rank = { sure: 0, likely: 1, weak: 2 } as const;
  return [...suggestions]
    .filter((suggestion) => suggestion.status === 'open')
    .sort((a, b) => rank[a.tier] - rank[b.tier] || b.confidence - a.confidence);
}

/** Which group of the queue a line belongs to (its best open suggestion). */
export type Bucket = 'sure' | 'likely' | 'none';

export function bucketOf(suggestions: readonly Suggestion[] | undefined): Bucket {
  const best = suggestions ? bySureness(suggestions)[0] : undefined;
  if (!best) return 'none';
  return best.tier === 'sure' ? 'sure' : 'likely';
}

/** The name of a document for a sentence: its number, or "Beleg" without one. */
function titleOfCandidate(candidate: MatchCandidate): string {
  const number = candidate.number ?? allocationText('candNoNumber');
  if (candidate.isCorrection) return allocationText('suggestionCorrection', { number });
  if (candidate.kind === 'refund') return allocationText('suggestionRefundReceipt', { number });
  return candidate.type === 'invoice'
    ? allocationText('suggestionDocument', { number })
    : candidate.number
      ? allocationText('suggestionReceipt', { number })
      : allocationText('suggestionReceiptNoNumber');
}

/** The queue hint: a few words about what the best suggestion is. */
export function hintOf(
  line: Transaction,
  suggestions: readonly Suggestion[] | undefined,
  lookup: Lookup,
): string {
  if (line.state === 'ignored') return allocationText('hintIgnored');
  if (line.state === 'allocated') return allocationText('hintAllocated');
  if (line.state === 'partial') return allocationText('hintPartial');
  if (suggestions === undefined) return allocationText('hintLoading');
  const best = bySureness(suggestions)[0];
  if (!best) return allocationText('hintNone');
  if (best.proposal.kind === 'direct') {
    const category = lookup.categories.get(best.proposal.categoryId);
    return category
      ? allocationText('hintDirect', { name: category.name })
      : allocationText('hintDirectNoName');
  }
  const targets = best.proposal.targets;
  const first = targets[0] ? lookup.candidates.get(targets[0].id) : undefined;
  if (targets.length === 1) {
    if (first?.number) return first.number;
    return first?.type === 'receipt'
      ? allocationText('hintReceipt')
      : allocationText('hintInvoice');
  }
  const types = new Set(targets.map((target) => target.type));
  if (types.size > 1) return allocationText('hintMixed');
  return types.has('receipt') ? allocationText('hintReceipts') : allocationText('hintInvoices');
}

export function cardOf(suggestion: Suggestion, line: Transaction, lookup: Lookup): CardSuggestion {
  const base = {
    confidence: suggestion.tier === 'sure' ? ('certain' as const) : ('likely' as const),
    source: 'rule' as const,
    reason: reasonSentence(suggestion.reasons),
  };
  if (suggestion.proposal.kind === 'direct') {
    const category = lookup.categories.get(suggestion.proposal.categoryId);
    return {
      ...base,
      kind: 'category',
      subject: {
        title: category?.name ?? allocationText('hintDirectNoName'),
        detail: category?.description ?? allocationText('suggestionDirectDetail'),
        amount: line.openCents,
      },
      consequence: allocationText('consequenceDirect'),
    };
  }
  const targets = suggestion.proposal.targets;
  const found = targets.map((target) => lookup.candidates.get(target.id));
  const total = targets.reduce((sum, target) => sum + target.amountCents, 0);
  const numbers = found.map(
    (candidate) => candidate?.number ?? allocationText('suggestionUnknown'),
  );
  const names = [...new Set(found.map((candidate) => candidate?.counterpartyName).filter(Boolean))];
  const only = found[0];
  const title =
    targets.length === 1 && only
      ? titleOfCandidate(only)
      : targets.length === 1
        ? allocationText('suggestionUnknown')
        : allocationText('suggestionMany', {
            count: targets.length,
            numbers: joinWords(numbers),
          });
  const name = names.join(', ');
  const target = targets[0];
  let detail: string | undefined;
  if (targets.length === 1 && only && target) {
    detail =
      target.amountCents < only.openCents
        ? allocationText('suggestionDetailPartial', {
            name,
            amount: formatMoney(target.amountCents),
            open: formatMoney(only.openCents),
          })
        : only.dueDate
          ? allocationText('suggestionDetailDue', {
              name,
              open: formatMoney(only.openCents),
              due: formatDate(only.dueDate),
            })
          : allocationText('suggestionDetailInvoice', { name, open: formatMoney(only.openCents) });
  } else if (name) {
    detail = name;
  }
  const refund = found.some((candidate) => candidate?.kind === 'refund');
  const partial = targets.some((one, index) => {
    const candidate = found[index];
    return candidate !== undefined && one.amountCents < candidate.openCents;
  });
  let consequence: string | undefined;
  if (refund) consequence = allocationText('consequenceRefund', { amount: formatMoney(total) });
  else if (partial) {
    const rest = targets.reduce((sum, one, index) => {
      const candidate = found[index];
      return sum + (candidate ? candidate.openCents - one.amountCents : 0);
    }, 0);
    consequence = allocationText('consequencePartial', { rest: formatMoney(rest) });
  } else {
    consequence = allocationText('consequencePaid', {
      numbers: joinWords(numbers),
      date: formatDate(line.bookingDate),
    });
  }
  return {
    ...base,
    kind: 'match',
    subject: {
      title,
      ...(detail ? { detail } : {}),
      amount: total,
    },
    ...(consequence ? { consequence } : {}),
  };
}

/** "RE-1", "RE-1 und RE-2", "RE-1, RE-2 und RE-3". */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  const head = words.slice(0, -1).join(', ');
  return `${head} und ${words[words.length - 1] ?? ''}`;
}

/** The year of a day (`2027-03-05` → 2027). */
export const yearOf = (day: string): number => Number(day.slice(0, 4));

/** Typing into a field (or working inside a dialog or menu) is not a shortcut. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[role=dialog], [role=alertdialog], [role=listbox], [role=menu]') !== null
  );
}

/** A key that belongs to a control that has the focus (button, link, tab, row). */
export function isOnControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('button, a, tr, [role=tab], [role=switch], [role=radio], summary') !== null
  );
}
