// The text the transaction list searches in (BNK-04): counterparty and reference, lower case.

export function transactionSearchText(parts: {
  readonly counterpartyName: string | null;
  readonly reference: string | null;
}): string {
  return [parts.counterpartyName, parts.reference]
    .filter((value): value is string => value !== null && value.trim() !== '')
    .join(' ')
    .toLowerCase();
}
