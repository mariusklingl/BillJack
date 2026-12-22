// The text the invoice list searches in (INV-02): number, recipient, contact person, subject.

export function invoiceSearchText(parts: {
  readonly number: string | null;
  readonly recipientName: string | null;
  readonly contactPerson: string | null;
  readonly subject: string | null;
}): string {
  return [parts.number, parts.recipientName, parts.contactPerson, parts.subject]
    .filter((value): value is string => value !== null && value.trim() !== '')
    .join(' ')
    .toLowerCase();
}
