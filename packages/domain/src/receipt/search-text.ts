// The text the receipt list searches in (RCP-02): number, other side, notes, tags and the
// descriptions of the items – lower case.

export function receiptSearchText(parts: {
  readonly number: string | null;
  readonly counterpartyName: string | null;
  readonly notes: string | null;
  readonly tags: readonly string[];
  readonly itemDescriptions: readonly (string | null)[];
}): string {
  return [
    parts.number,
    parts.counterpartyName,
    parts.notes,
    ...parts.tags,
    ...parts.itemDescriptions,
  ]
    .filter((value): value is string => value !== null && value.trim() !== '')
    .join(' ')
    .toLowerCase();
}
