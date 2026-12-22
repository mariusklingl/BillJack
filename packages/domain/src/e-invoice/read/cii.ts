// UN/CEFACT Cross Industry Invoice (D16B, as XRechnung and ZUGFeRD/Factur-X use it) → `EInvoice`.
// Namespace prefixes are gone (`parseXmlSafely`), so the local names are read.
import { attributeOf, textOf, xmlAll, xmlAt, xmlTextAt } from '../../shared/safe-xml.ts';
import type { EInvoice, EInvoiceLine, EInvoiceParty, EInvoiceTaxGroup } from './model.ts';
import { amountCents, cleanText, currencyOf, ibanOf, isoDateOf, percentToBp } from './values.ts';

const ID_MAX = 200;
const NAME_MAX = 500;

function dateAt(node: unknown, ...path: readonly string[]): string | null {
  const element = xmlAt(node, ...path, 'DateTimeString');
  return isoDateOf(textOf(element), attributeOf(element, 'format'));
}

function partyOf(node: unknown): EInvoiceParty {
  const registrations = xmlAll(node, 'SpecifiedTaxRegistration', 'ID');
  const registration = (scheme: string): string | null =>
    cleanText(
      textOf(registrations.find((entry) => attributeOf(entry, 'schemeID') === scheme)),
      ID_MAX,
    );
  return {
    name: cleanText(xmlTextAt(node, 'Name'), NAME_MAX),
    vatId: registration('VA'),
    taxNumber: registration('FC'),
  };
}

function lineOf(node: unknown): EInvoiceLine {
  const settlement = xmlAt(node, 'SpecifiedLineTradeSettlement');
  return {
    id: cleanText(xmlTextAt(node, 'AssociatedDocumentLineDocument', 'LineID'), ID_MAX),
    name: cleanText(xmlTextAt(node, 'SpecifiedTradeProduct', 'Name'), NAME_MAX),
    netCents: amountCents(
      xmlTextAt(settlement, 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount'),
    ),
    category: cleanText(xmlTextAt(settlement, 'ApplicableTradeTax', 'CategoryCode'), 10),
    rateBp: percentToBp(xmlTextAt(settlement, 'ApplicableTradeTax', 'RateApplicablePercent')),
  };
}

function taxGroupOf(node: unknown): EInvoiceTaxGroup {
  return {
    category: cleanText(xmlTextAt(node, 'CategoryCode'), 10),
    rateBp: percentToBp(xmlTextAt(node, 'RateApplicablePercent')),
    basisCents: amountCents(xmlTextAt(node, 'BasisAmount')),
    taxCents: amountCents(xmlTextAt(node, 'CalculatedAmount')),
  };
}

/** BT-110: the tax total in the document currency (a second one may state the tax currency). */
function taxTotalOf(sums: unknown, currency: string | null): number | null {
  const totals = xmlAll(sums, 'TaxTotalAmount');
  const inCurrency =
    totals.find((entry) => attributeOf(entry, 'currencyID') === currency) ??
    totals.find((entry) => attributeOf(entry, 'currencyID') === null) ??
    (totals.length === 1 ? totals[0] : undefined);
  return amountCents(textOf(inCurrency));
}

/** `null` when the root is not a `CrossIndustryInvoice`. */
export function readCii(document: unknown): EInvoice | null {
  const root = xmlAt(document, 'CrossIndustryInvoice');
  if (root === undefined) return null;
  const header = xmlAt(root, 'ExchangedDocument');
  const transaction = xmlAt(root, 'SupplyChainTradeTransaction');
  const agreement = xmlAt(transaction, 'ApplicableHeaderTradeAgreement');
  const settlement = xmlAt(transaction, 'ApplicableHeaderTradeSettlement');
  const sums = xmlAt(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
  const currency = currencyOf(xmlTextAt(settlement, 'InvoiceCurrencyCode'));
  const start = dateAt(settlement, 'BillingSpecifiedPeriod', 'StartDateTime');
  const end = dateAt(settlement, 'BillingSpecifiedPeriod', 'EndDateTime');
  const amountAt = (name: string) => amountCents(xmlTextAt(sums, name));

  return {
    syntax: 'cii',
    specification: cleanText(
      xmlTextAt(
        root,
        'ExchangedDocumentContext',
        'GuidelineSpecifiedDocumentContextParameter',
        'ID',
      ),
      ID_MAX,
    ),
    typeCode: cleanText(xmlTextAt(header, 'TypeCode'), 10),
    isCreditNoteDocument: false,
    number: cleanText(xmlTextAt(header, 'ID'), ID_MAX),
    issueDate: dateAt(header, 'IssueDateTime'),
    dueDate: dateAt(settlement, 'SpecifiedTradePaymentTerms', 'DueDateDateTime'),
    currency,
    seller: partyOf(xmlAt(agreement, 'SellerTradeParty')),
    buyer: partyOf(xmlAt(agreement, 'BuyerTradeParty')),
    payeeIban: ibanOf(
      xmlTextAt(
        settlement,
        'SpecifiedTradeSettlementPaymentMeans',
        'PayeePartyCreditorFinancialAccount',
        'IBANID',
      ),
    ),
    deliveryDate: dateAt(
      transaction,
      'ApplicableHeaderTradeDelivery',
      'ActualDeliverySupplyChainEvent',
      'OccurrenceDateTime',
    ),
    period: start !== null && end !== null ? { start, end } : null,
    lines: xmlAll(transaction, 'IncludedSupplyChainTradeLineItem').map(lineOf),
    taxGroups: xmlAll(settlement, 'ApplicableTradeTax').map(taxGroupOf),
    totals: {
      lineTotalCents: amountAt('LineTotalAmount'),
      allowanceTotalCents: amountAt('AllowanceTotalAmount'),
      chargeTotalCents: amountAt('ChargeTotalAmount'),
      taxBasisCents: amountAt('TaxBasisTotalAmount'),
      taxCents: taxTotalOf(sums, currency),
      grandTotalCents: amountAt('GrandTotalAmount'),
      prepaidCents: amountAt('TotalPrepaidAmount'),
      roundingCents: amountAt('RoundingAmount'),
      duePayableCents: amountAt('DuePayableAmount'),
    },
  };
}

/** How many lines a CII document has – checked before reading them. */
export function ciiLineCount(document: unknown): number {
  return xmlAll(
    document,
    'CrossIndustryInvoice',
    'SupplyChainTradeTransaction',
    'IncludedSupplyChainTradeLineItem',
  ).length;
}
