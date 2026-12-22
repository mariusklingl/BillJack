// What the index holds for each kind of record, built from the module's own read model. Only what
// the list of the owning module shows goes in: names, numbers, cities, the billing e-mail, the
// reference and amount of a bank line. Notes, descriptions, bank details of contacts, the IBAN of a
// bank line and the texts of documents stay out. The same builders serve the event handlers and the
// rebuild, so both produce the same index.
import type {
  Contact,
  Invoice,
  Product,
  Receipt,
  SearchEntityType,
  Transaction,
} from '@billjack/contracts';

export interface IndexDocument {
  readonly entityType: SearchEntityType;
  readonly entityId: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly documentDate: string | null;
  readonly amountCents: number | null;
  readonly status: string | null;
  /** Lower case, single spaces: what a query is matched against. */
  readonly searchText: string;
}

const TITLE_MAX = 300;
const TEXT_MAX = 2000;

const clip = (text: string, max: number): string =>
  text.length <= max ? text : text.slice(0, max).trimEnd();

/** The words of a record as one lower-case text. */
export function searchTextOf(parts: readonly (string | null | undefined)[]): string {
  return clip(
    parts
      .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
      .join(' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim(),
    TEXT_MAX,
  );
}

/** An amount as people type it: `119,97` – with and without the dot of the thousands. */
export function amountWords(cents: number | null): string[] {
  if (cents === null) return [];
  const abs = Math.abs(cents);
  const whole = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  const plain = `${String(whole)},${fraction}`;
  const grouped = `${String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraction}`;
  return grouped === plain ? [plain] : [plain, grouped];
}

const joinSubtitle = (parts: readonly (string | null | undefined)[]): string | null => {
  const text = parts
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' · ');
  return text === '' ? null : clip(text, TITLE_MAX);
};

/** Active contacts only – like the pickers, archived ones are not offered. */
export function contactDocument(contact: Contact): IndexDocument | null {
  if (contact.archivedAt !== null) return null;
  const address = contact.addresses.find((entry) => entry.isBilling) ?? contact.addresses[0];
  const city = address?.city ?? null;
  const email = contact.channels.find(
    (channel) => channel.kind === 'email' && channel.isBillingEmail,
  );
  return {
    entityType: 'contact',
    entityId: contact.id,
    title: clip(contact.displayName, TITLE_MAX),
    subtitle: joinSubtitle([contact.number, city]),
    documentDate: null,
    amountCents: null,
    status: null,
    searchText: searchTextOf([contact.displayName, contact.number, city, email?.value]),
  };
}

export function productDocument(product: Product): IndexDocument | null {
  if (product.archivedAt !== null) return null;
  return {
    entityType: 'product',
    entityId: product.id,
    title: clip(product.name, TITLE_MAX),
    subtitle: joinSubtitle([product.number]),
    documentDate: null,
    amountCents: product.priceCents,
    status: null,
    searchText: searchTextOf([product.name, product.number]),
  };
}

/** Finalized invoices and corrections; a draft has no number and is not searched. */
export function invoiceDocument(invoice: Invoice): IndexDocument | null {
  if (invoice.finalizedAt === null || invoice.number === null) return null;
  const recipient = invoice.recipient?.name ?? null;
  return {
    entityType: invoice.kind === 'correction' ? 'correction' : 'invoice',
    entityId: invoice.id,
    title: clip(invoice.number, TITLE_MAX),
    subtitle: joinSubtitle([recipient, invoice.subject]),
    documentDate: invoice.invoiceDate,
    amountCents: invoice.grossCents,
    status: invoice.status,
    searchText: searchTextOf([
      invoice.number,
      recipient,
      invoice.subject,
      ...amountWords(invoice.grossCents),
    ]),
  };
}

/** Finalized receipts, cancelled ones too (the list shows them). */
export function receiptDocument(receipt: Receipt): IndexDocument | null {
  if (receipt.finalizedAt === null) return null;
  const title = receipt.counterpartyName ?? receipt.number ?? 'Beleg';
  return {
    entityType: 'receipt',
    entityId: receipt.id,
    title: clip(title, TITLE_MAX),
    subtitle: receipt.counterpartyName === null ? null : joinSubtitle([receipt.number]),
    documentDate: receipt.receiptDate,
    amountCents: receipt.grossCents,
    status: receipt.status,
    searchText: searchTextOf([
      receipt.counterpartyName,
      receipt.number,
      ...amountWords(receipt.grossCents),
    ]),
  };
}

/** Bank movements: counterparty, reference and amount – as the movement list shows them. */
export function transactionDocument(transaction: Transaction): IndexDocument {
  const title = transaction.counterpartyName ?? transaction.reference ?? 'Bankbewegung';
  return {
    entityType: 'transaction',
    entityId: transaction.id,
    title: clip(title, TITLE_MAX),
    subtitle: transaction.counterpartyName === null ? null : joinSubtitle([transaction.reference]),
    documentDate: transaction.bookingDate,
    amountCents: transaction.amountCents,
    status: transaction.state,
    searchText: searchTextOf([
      transaction.counterpartyName,
      transaction.reference,
      ...amountWords(transaction.amountCents),
    ]),
  };
}
