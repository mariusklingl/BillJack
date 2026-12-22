// OASIS UBL 2.1 `Invoice` and `CreditNote` (as XRechnung and Peppol BIS use them) → `EInvoice`.
// Namespace prefixes are gone (`parseXmlSafely`), so the local names are read.
import { attributeOf, textOf, xmlAll, xmlAt, xmlTextAt } from '../../shared/safe-xml.ts';
import type { EInvoice, EInvoiceLine, EInvoiceParty, EInvoiceTaxGroup } from './model.ts';
import { amountCents, cleanText, currencyOf, ibanOf, isoDateOf, percentToBp } from './values.ts';

const ID_MAX = 200;
const NAME_MAX = 500;

function partyOf(node: unknown): EInvoiceParty {
  const party = xmlAt(node, 'Party');
  const schemes = xmlAll(party, 'PartyTaxScheme');
  const vat = schemes.find((scheme) => xmlTextAt(scheme, 'TaxScheme', 'ID') === 'VAT');
  const other = schemes.find((scheme) => xmlTextAt(scheme, 'TaxScheme', 'ID') !== 'VAT');
  return {
    name: cleanText(
      xmlTextAt(party, 'PartyLegalEntity', 'RegistrationName') ??
        xmlTextAt(party, 'PartyName', 'Name'),
      NAME_MAX,
    ),
    vatId: cleanText(xmlTextAt(vat, 'CompanyID'), ID_MAX),
    taxNumber: cleanText(xmlTextAt(other, 'CompanyID'), ID_MAX),
  };
}

function lineOf(node: unknown): EInvoiceLine {
  return {
    id: cleanText(xmlTextAt(node, 'ID'), ID_MAX),
    name: cleanText(xmlTextAt(node, 'Item', 'Name'), NAME_MAX),
    netCents: amountCents(xmlTextAt(node, 'LineExtensionAmount')),
    category: cleanText(xmlTextAt(node, 'Item', 'ClassifiedTaxCategory', 'ID'), 10),
    rateBp: percentToBp(xmlTextAt(node, 'Item', 'ClassifiedTaxCategory', 'Percent')),
  };
}

function taxGroupOf(node: unknown): EInvoiceTaxGroup {
  return {
    category: cleanText(xmlTextAt(node, 'TaxCategory', 'ID'), 10),
    rateBp: percentToBp(xmlTextAt(node, 'TaxCategory', 'Percent')),
    basisCents: amountCents(xmlTextAt(node, 'TaxableAmount')),
    taxCents: amountCents(xmlTextAt(node, 'TaxAmount')),
  };
}

/** BG-22 BT-110 and BG-23 are in the `TaxTotal` of the document currency. */
function taxTotalIn(root: unknown, currency: string | null): unknown {
  const totals = xmlAll(root, 'TaxTotal');
  return (
    totals.find((total) => attributeOf(xmlAt(total, 'TaxAmount'), 'currencyID') === currency) ??
    totals.find((total) => xmlAll(total, 'TaxSubtotal').length > 0) ??
    totals[0]
  );
}

/** `null` when the root is neither an `Invoice` nor a `CreditNote`. */
export function readUbl(document: unknown): EInvoice | null {
  const invoice = xmlAt(document, 'Invoice');
  const creditNote = invoice === undefined ? xmlAt(document, 'CreditNote') : undefined;
  const root = invoice ?? creditNote;
  if (root === undefined) return null;
  const isCreditNote = creditNote !== undefined;
  const currency = currencyOf(xmlTextAt(root, 'DocumentCurrencyCode'));
  const sums = xmlAt(root, 'LegalMonetaryTotal');
  const taxTotal = taxTotalIn(root, currency);
  const start = isoDateOf(xmlTextAt(root, 'InvoicePeriod', 'StartDate'));
  const end = isoDateOf(xmlTextAt(root, 'InvoicePeriod', 'EndDate'));
  const amountAt = (name: string) => amountCents(xmlTextAt(sums, name));

  return {
    syntax: 'ubl',
    specification: cleanText(xmlTextAt(root, 'CustomizationID'), ID_MAX),
    typeCode: cleanText(
      xmlTextAt(root, isCreditNote ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'),
      10,
    ),
    isCreditNoteDocument: isCreditNote,
    number: cleanText(xmlTextAt(root, 'ID'), ID_MAX),
    issueDate: isoDateOf(xmlTextAt(root, 'IssueDate')),
    dueDate: isoDateOf(
      xmlTextAt(root, 'DueDate') ?? xmlTextAt(root, 'PaymentMeans', 'PaymentDueDate'),
    ),
    currency,
    seller: partyOf(xmlAt(root, 'AccountingSupplierParty')),
    buyer: partyOf(xmlAt(root, 'AccountingCustomerParty')),
    payeeIban: ibanOf(xmlTextAt(root, 'PaymentMeans', 'PayeeFinancialAccount', 'ID')),
    deliveryDate: isoDateOf(xmlTextAt(root, 'Delivery', 'ActualDeliveryDate')),
    period: start !== null && end !== null ? { start, end } : null,
    lines: xmlAll(root, isCreditNote ? 'CreditNoteLine' : 'InvoiceLine').map(lineOf),
    taxGroups: xmlAll(taxTotal, 'TaxSubtotal').map(taxGroupOf),
    totals: {
      lineTotalCents: amountAt('LineExtensionAmount'),
      allowanceTotalCents: amountAt('AllowanceTotalAmount'),
      chargeTotalCents: amountAt('ChargeTotalAmount'),
      taxBasisCents: amountAt('TaxExclusiveAmount'),
      taxCents: amountCents(textOf(xmlAt(taxTotal, 'TaxAmount'))),
      grandTotalCents: amountAt('TaxInclusiveAmount'),
      prepaidCents: amountAt('PrepaidAmount'),
      roundingCents: amountAt('PayableRoundingAmount'),
      duePayableCents: amountAt('PayableAmount'),
    },
  };
}

/** How many lines a UBL document has – checked before reading them. */
export function ublLineCount(document: unknown): number {
  return (
    xmlAll(document, 'Invoice', 'InvoiceLine').length +
    xmlAll(document, 'CreditNote', 'CreditNoteLine').length
  );
}
