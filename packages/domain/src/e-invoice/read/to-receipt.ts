// An e-invoice → the content of a receipt draft (RCP-13), deterministically: the same file always
// gives the same draft. One item per VAT category and rate (gross = basis + tax, the stated tax
// as information – never deducted, R-BEL-04), so the items add up to the grand total to the cent.
// What cannot be taken with certainty stays empty and is named as a finding: sums that do not add
// up, another currency than EUR, a credit note. Nothing is booked: the draft waits for a person.
import type {
  EInvoiceReadFinding,
  ReceiptDirection,
  ReceiptDraftContent,
  ReceiptDraftItem,
} from '@billjack/contracts';
import type { EInvoice, EInvoiceLine, EInvoiceTaxGroup } from './model.ts';
import { eInvoiceSumsAddUp } from './read.ts';
import { cleanText } from './values.ts';

/** UNTDID 1001 codes of credit notes – money flows back, the person decides. */
const CREDIT_NOTE_TYPES: ReadonlySet<string> = new Set([
  '81',
  '83',
  '261',
  '262',
  '296',
  '308',
  '381',
  '396',
  '420',
  '458',
  '532',
]);

/** VAT reverse charge (EN 16931 category `AE`): § 13b may apply (R-KU-09). */
const REVERSE_CHARGE_CATEGORY = 'AE';

/** At most this many items in a draft (`receiptDraftContentSchema`). */
const MAX_ITEMS = 50;

export interface EInvoiceDraft {
  readonly content: ReceiptDraftContent;
  readonly findings: readonly EInvoiceReadFinding[];
}

export interface EInvoiceDraftOptions {
  readonly direction: ReceiptDirection;
  /** A contact found for the seller (e.g. by its IBAN), else `null`. */
  readonly contactId: string | null;
}

/** The findings of an e-invoice, in a fixed order. */
export function eInvoiceFindings(invoice: EInvoice): EInvoiceReadFinding[] {
  const findings: EInvoiceReadFinding[] = [];
  if (!eInvoiceSumsAddUp(invoice)) findings.push('sums_inconsistent');
  if (invoice.currency !== 'EUR') findings.push('foreign_currency');
  if (
    invoice.isCreditNoteDocument ||
    (invoice.typeCode !== null && CREDIT_NOTE_TYPES.has(invoice.typeCode))
  ) {
    findings.push('credit_note');
  }
  const categories = [
    ...invoice.taxGroups.map((group) => group.category),
    ...invoice.lines.map((line) => line.category),
  ];
  if (categories.includes(REVERSE_CHARGE_CATEGORY)) findings.push('reverse_charge');
  return findings;
}

/** Names of lines, joined; `null` without any. */
function describe(lines: readonly EInvoiceLine[]): string | null {
  const names = [...new Set(lines.map((line) => line.name).filter((name) => name !== null))];
  return cleanText(names.join('; '), 500);
}

const sameGroup = (line: EInvoiceLine, group: EInvoiceTaxGroup): boolean =>
  line.category === group.category && line.rateBp === group.rateBp;

function itemOf(
  amountCents: number | null,
  description: string | null,
  statedTax: ReceiptDraftItem['statedTax'],
): ReceiptDraftItem {
  return {
    categoryId: null,
    amountCents,
    description,
    privateSharePct: 0,
    details: {},
    statedTax,
  };
}

/** One item per VAT group; `null` when a group cannot become an item (missing or not positive). */
function itemsByGroup(invoice: EInvoice): ReceiptDraftItem[] | null {
  const groups = invoice.taxGroups;
  if (groups.length === 0 || groups.length > MAX_ITEMS) return null;
  const items: ReceiptDraftItem[] = [];
  for (const group of groups) {
    if (group.basisCents === null || group.taxCents === null) return null;
    const gross = group.basisCents + group.taxCents;
    if (gross < 1 || group.taxCents < 0) return null;
    const lines =
      groups.length === 1 ? invoice.lines : invoice.lines.filter((line) => sameGroup(line, group));
    items.push(
      itemOf(
        gross,
        describe(lines),
        group.taxCents > 0 && group.rateBp !== null
          ? { rateBp: group.rateBp, cents: group.taxCents }
          : null,
      ),
    );
  }
  return items;
}

function itemsOf(invoice: EInvoice, amountsAllowed: boolean): ReceiptDraftItem[] {
  const description = describe(invoice.lines);
  if (!amountsAllowed) return [itemOf(null, description, null)];
  const byGroup = itemsByGroup(invoice);
  if (byGroup !== null) return byGroup;
  const grand = invoice.totals.grandTotalCents;
  return [itemOf(grand !== null && grand >= 1 ? grand : null, description, null)];
}

/** The draft content and the findings of an e-invoice. */
export function receiptDraftFromEInvoice(
  invoice: EInvoice,
  options: EInvoiceDraftOptions,
): EInvoiceDraft {
  const findings = eInvoiceFindings(invoice);
  const amountsAllowed = !findings.some(
    (finding) =>
      finding === 'sums_inconsistent' ||
      finding === 'foreign_currency' ||
      finding === 'credit_note',
  );
  const period =
    invoice.period !== null && invoice.period.start <= invoice.period.end ? invoice.period : null;
  return {
    content: {
      direction: options.direction,
      number: cleanText(invoice.number, 100),
      receiptDate: invoice.issueDate,
      contactId: options.contactId,
      counterpartyName: cleanText(invoice.seller.name, 200),
      // One day or a period, never both (R-BEL-09): the period wins.
      serviceDate: period === null ? invoice.deliveryDate : null,
      servicePeriodStart: period?.start ?? null,
      servicePeriodEnd: period?.end ?? null,
      dueDate: invoice.dueDate,
      isRecurring: false,
      original: null,
      reverseCharge: 'none',
      paymentMethod: 'bank',
      paidOn: null,
      selfMade: null,
      tags: [],
      notes: null,
      items: itemsOf(invoice, amountsAllowed),
    },
    findings,
  };
}
