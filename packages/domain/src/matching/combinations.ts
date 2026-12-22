// "Several documents = one amount" (ALC-03): a customer pays two invoices with one transfer.
// The search stays small on purpose – per party at most `maxCandidates` documents and at most
// `maxSize` of them together – so it is fast and its results stay explainable.

export interface CombinationDocument {
  readonly id: string;
  readonly openCents: number;
  /** Documents of the same party (contact or name) are combined; others not. */
  readonly partyKey: string | null;
}

export interface CombinationOptions {
  /** At most this many documents in one combination (default 4). */
  readonly maxSize?: number;
  /** At most this many documents of one party are looked at, in the given order (default 12). */
  readonly maxCandidates?: number;
}

/**
 * Combinations of two or more open documents of the same party whose open amounts add up to
 * exactly `amountCents`. Per party the smallest combination wins (ties: earlier documents in the
 * given order, e.g. by due date). Returns ID lists in the given order.
 */
export function findCombinations(
  amountCents: number,
  docs: readonly CombinationDocument[],
  options: CombinationOptions = {},
): string[][] {
  const maxSize = options.maxSize ?? 4;
  const maxCandidates = options.maxCandidates ?? 12;
  if (amountCents <= 0) return [];

  const parties = new Map<string, CombinationDocument[]>();
  for (const doc of docs) {
    if (doc.partyKey === null || doc.openCents <= 0 || doc.openCents >= amountCents) continue;
    const group = parties.get(doc.partyKey) ?? [];
    if (group.length < maxCandidates) group.push(doc);
    parties.set(doc.partyKey, group);
  }

  const found: string[][] = [];
  for (const group of parties.values()) {
    if (group.length < 2) continue;
    const combination = smallestCombination(amountCents, group, maxSize);
    if (combination) found.push(combination);
  }
  return found;
}

function smallestCombination(
  amountCents: number,
  group: readonly CombinationDocument[],
  maxSize: number,
): string[] | null {
  for (let size = 2; size <= Math.min(maxSize, group.length); size += 1) {
    const picked: number[] = [];
    const search = (start: number, rest: number): boolean => {
      if (picked.length === size) return rest === 0;
      for (let index = start; index < group.length; index += 1) {
        const doc = group[index];
        if (!doc || doc.openCents > rest) continue;
        picked.push(index);
        if (search(index + 1, rest - doc.openCents)) return true;
        picked.pop();
      }
      return false;
    };
    if (search(0, amountCents)) {
      return picked.map((index) => group[index]?.id ?? '').filter((id) => id !== '');
    }
  }
  return null;
}
