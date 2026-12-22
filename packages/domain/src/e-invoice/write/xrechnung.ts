// The XRechnung of a finalized invoice (INV-20): UN/CEFACT Cross Industry Invoice
// (CII D16B) after EN 16931 with the German rules of XRechnung 3.0, built from the frozen snapshot
// of the sheet – the amounts are the stored ones, nothing is calculated again. The XML is never
// glued by hand: a serializer writes it and escapes every text; characters XML 1.0 does not allow
// are removed before. Checked by tests and by reading it back, not by the official validator
// (KoSIT/Schematron) – that is not part of this step.
import type {
  DocumentItem,
  DocumentSnapshot,
  EInvoiceMissingField,
  EInvoiceUnsupportedReason,
  TaxCode,
} from '@billjack/contracts';
import { XMLBuilder } from 'fast-xml-parser';
import { centsToXmlAmount } from './amounts.ts';
import {
  BUSINESS_PROCESS_ID,
  DATE_FORMAT_102,
  DISCOUNT_REASON,
  INVOICE_TYPE_CODE,
  PAYMENT_MEANS_NOT_DEFINED,
  PAYMENT_MEANS_SEPA_TRANSFER,
  REVERSE_CHARGE_REASON,
  SCHEME_EMAIL,
  SCHEME_TAX_NUMBER,
  SCHEME_VAT_ID,
  SMALL_BUSINESS_EXEMPTION_REASON,
  TAX_CATEGORY,
  unitCodeOf,
  XRECHNUNG_SPECIFICATION_ID,
} from './codes.ts';

/** What the snapshot does not carry but XRechnung requires (BT-49 buyer electronic address). */
export interface XRechnungExtras {
  /** E-mail of the buyer (the billing e-mail of the contact when the XML is written). */
  readonly buyerEmail: string | null;
  /**
   * BT-10 Buyer reference (XRechnung BR-DE-15: mandatory) – the Leitweg-ID for public buyers.
   * CONTRACT-GAP: contacts have no Leitweg-ID yet; the order number of the customer is used, and
   * without one the invoice number (a reference both sides know).
   */
  readonly buyerReference: string | null;
}

export type EInvoiceMissing = EInvoiceMissingField;

/** Why no XRechnung is written (`not_finalized` is decided by the caller). */
export type EInvoiceUnsupported = Exclude<EInvoiceUnsupportedReason, 'not_finalized'>;

export type XRechnungResult =
  | { readonly ok: true; readonly xml: string; readonly totals: XRechnungTotals }
  | { readonly ok: false; readonly missing: EInvoiceMissing[] }
  | { readonly ok: false; readonly unsupported: EInvoiceUnsupported };

/** The sums written into the XML, in cents – the same as the snapshot's (tested). */
export interface XRechnungTotals {
  readonly lineTotalCents: number;
  readonly allowanceTotalCents: number;
  readonly taxBasisCents: number;
  readonly taxCents: number;
  readonly grandTotalCents: number;
  readonly duePayableCents: number;
}

// ── text and numbers ────────────────────────────────────────────────────────────────────────

/**
 * Removes what XML 1.0 does not allow (§2.2 Char: tab, line feed, carriage return, U+0020–U+D7FF,
 * U+E000–U+FFFD, U+10000–U+10FFFF) – control characters and lone surrogate halves. Escaping of
 * `<`, `&`, `>` and quotes is the serializer's job.
 */
export function xmlText(value: string): string {
  return value.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
}

const amount = centsToXmlAmount;

/** Thousandths as a decimal with three places: `1500` → `"1.500"`. */
function quantity(milli: number): string {
  const sign = milli < 0 ? '-' : '';
  const absolute = Math.abs(milli);
  return `${sign}${String(Math.trunc(absolute / 1000))}.${String(absolute % 1000).padStart(3, '0')}`;
}

/** Basis points as a percentage with two places: `1900` → `"19.00"`. */
function percent(basisPoints: number): string {
  return amount(basisPoints);
}

/** `2027-03-05` → `20270305` (format 102). */
function date102(value: string): { 'udt:DateTimeString': { '@_format': string; '#text': string } } {
  return {
    'udt:DateTimeString': { '@_format': DATE_FORMAT_102, '#text': value.replaceAll('-', '') },
  };
}

/** Splits "24103 Kiel" into postcode and city; the line before are street lines. */
export function splitAddress(lines: readonly string[]): {
  street: string[];
  postcode: string | null;
  city: string | null;
} {
  const cleaned = lines.map((line) => line.trim()).filter((line) => line !== '');
  const last = cleaned.at(-1);
  if (last === undefined) return { street: [], postcode: null, city: null };
  // VERIFY: a postcode is taken as the first word when it contains a digit ("24103", "1010",
  // "SW1A 1AA" only partly) – enough for Germany and most of the EU, not for every country.
  const match = /^(\S*\d\S*)\s+(.+)$/u.exec(last);
  if (!match?.[1] || !match[2]) return { street: cleaned.slice(0, -1), postcode: null, city: last };
  return { street: cleaned.slice(0, -1), postcode: match[1], city: match[2] };
}

// ── tax groups ──────────────────────────────────────────────────────────────────────────────

interface TaxGroup {
  readonly code: TaxCode;
  readonly category: 'S' | 'Z' | 'E' | 'AE';
  readonly rateBp: number;
  netCents: number;
  taxCents: number;
}

function taxGroups(items: readonly DocumentItem[]): TaxGroup[] {
  const groups = new Map<string, TaxGroup>();
  for (const item of items) {
    const category = TAX_CATEGORY[item.taxCode];
    const key = `${category}:${String(item.taxRateBp)}`;
    const group = groups.get(key) ?? {
      code: item.taxCode,
      category,
      rateBp: item.taxRateBp,
      netCents: 0,
      taxCents: 0,
    };
    group.netCents += item.netCents;
    group.taxCents += item.taxCents;
    groups.set(key, group);
  }
  return [...groups.values()];
}

function exemptionReason(code: TaxCode): string | null {
  if (code === 'KU19') return SMALL_BUSINESS_EXEMPTION_REASON;
  if (code === 'RC') return REVERSE_CHARGE_REASON;
  return null;
}

/** BG-23 / BG-30 / BT-95 ff.: the order of the CII elements matters (XSD sequence). */
function categoryTax(group: Pick<TaxGroup, 'category' | 'rateBp'>) {
  return {
    'ram:TypeCode': 'VAT',
    'ram:CategoryCode': group.category,
    'ram:RateApplicablePercent': percent(group.rateBp),
  };
}

// ── the document ────────────────────────────────────────────────────────────────────────────

function missingOf(document: DocumentSnapshot, extras: XRechnungExtras): EInvoiceMissing[] {
  const missing: EInvoiceMissing[] = [];
  const issuer = splitAddress(document.issuer.addressLines);
  const recipient = splitAddress(document.recipient.addressLines);
  const filled = (value: string | null | undefined) =>
    value !== null && value !== undefined && value.trim() !== '';
  if (!filled(document.number)) missing.push('invoice_number');
  if (!filled(document.invoiceDate)) missing.push('invoice_date');
  if (document.service === null) missing.push('service_date');
  // XRechnung BR-DE-2/5/6/7: seller contact with name, telephone and e-mail; BT-34 the seller's
  // electronic address (the same e-mail).
  if (!filled(document.issuer.email)) missing.push('issuer_email');
  if (!filled(document.issuer.phone)) missing.push('issuer_phone');
  // BR-DE-3/4: seller city and post code.
  if (!filled(issuer.postcode)) missing.push('issuer_postcode');
  if (!filled(issuer.city)) missing.push('issuer_city');
  // BR-CO-26 / BR-DE-16: a tax registration of the seller (VAT ID or tax number).
  if (!filled(document.issuer.vatId) && !filled(document.issuer.taxNumber)) {
    missing.push('issuer_tax_id');
  }
  if (!filled(document.recipient.name)) missing.push('recipient_name');
  // BR-11 / BR-DE-8/9: buyer country, city and post code; BT-49 the buyer's electronic address.
  if (!filled(document.recipient.country)) missing.push('recipient_country');
  if (!filled(recipient.postcode)) missing.push('recipient_postcode');
  if (!filled(recipient.city)) missing.push('recipient_city');
  if (!filled(extras.buyerEmail)) missing.push('recipient_email');
  return missing;
}

function address(lines: readonly string[], country: string) {
  const { street, postcode, city } = splitAddress(lines);
  const [one, two, three] = street;
  return {
    ...(postcode ? { 'ram:PostcodeCode': xmlText(postcode) } : {}),
    ...(one ? { 'ram:LineOne': xmlText(one) } : {}),
    ...(two ? { 'ram:LineTwo': xmlText(two) } : {}),
    ...(three ? { 'ram:LineThree': xmlText(three) } : {}),
    ...(city ? { 'ram:CityName': xmlText(city) } : {}),
    'ram:CountryID': country,
  };
}

function lineItem(item: DocumentItem) {
  return {
    'ram:AssociatedDocumentLineDocument': { 'ram:LineID': String(item.position) },
    'ram:SpecifiedTradeProduct': {
      'ram:Name': xmlText(item.name),
      ...(item.description ? { 'ram:Description': xmlText(item.description) } : {}),
    },
    'ram:SpecifiedLineTradeAgreement': {
      // BT-146 net price per one unit (BT-149 base quantity left out = 1).
      'ram:NetPriceProductTradePrice': { 'ram:ChargeAmount': amount(item.unitPriceCents) },
    },
    'ram:SpecifiedLineTradeDelivery': {
      'ram:BilledQuantity': {
        '@_unitCode': unitCodeOf(item.unit),
        '#text': quantity(item.quantityMilli),
      },
    },
    'ram:SpecifiedLineTradeSettlement': {
      'ram:ApplicableTradeTax': categoryTax({
        category: TAX_CATEGORY[item.taxCode],
        rateBp: item.taxRateBp,
      }),
      ...(item.discountCents !== 0
        ? {
            'ram:SpecifiedTradeAllowanceCharge': {
              'ram:ChargeIndicator': { 'udt:Indicator': 'false' },
              'ram:ActualAmount': amount(item.discountCents),
              'ram:Reason': DISCOUNT_REASON,
            },
          }
        : {}),
      // BT-131 = quantity × net price − line allowances: the stored net of the item.
      'ram:SpecifiedTradeSettlementLineMonetarySummation': {
        'ram:LineTotalAmount': amount(item.netCents),
      },
    },
  };
}

/**
 * Writes the XRechnung (CII) of a finalized invoice, or says what is missing. Deterministic: the
 * same snapshot gives the same bytes.
 */
export function buildXRechnung(
  document: DocumentSnapshot,
  extras: XRechnungExtras,
): XRechnungResult {
  if (document.kind !== 'invoice' || document.correction !== null) {
    return { ok: false, unsupported: 'not_an_invoice' };
  }
  if (document.currency !== 'EUR') return { ok: false, unsupported: 'currency' };
  const missing = missingOf(document, extras);
  if (missing.length > 0) return { ok: false, missing };

  const groups = taxGroups(document.items);
  const lineTotalCents = document.items.reduce((sum, item) => sum + item.netCents, 0);
  const allowanceTotalCents = document.totalDiscountCents;
  // A discount on the total needs the tax category it belongs to (BR-32); with one group that
  // is clear, with several it would have to be split – BillJack does not write that yet.
  const [onlyGroup] = groups;
  if (allowanceTotalCents !== 0 && (groups.length !== 1 || !onlyGroup)) {
    return { ok: false, unsupported: 'mixed_tax_with_total_discount' };
  }
  const totals: XRechnungTotals = {
    lineTotalCents,
    allowanceTotalCents,
    taxBasisCents: document.netCents,
    taxCents: document.taxCents,
    grandTotalCents: document.grossCents,
    duePayableCents: document.grossCents,
  };
  // BR-CO-10/13/15 must hold with the stored sums; if not, nothing is written.
  const groupTax = groups.reduce((sum, group) => sum + group.taxCents, 0);
  if (
    lineTotalCents !== document.subtotalCents ||
    lineTotalCents - allowanceTotalCents !== document.netCents ||
    document.netCents + document.taxCents !== document.grossCents ||
    groupTax !== document.taxCents
  ) {
    return { ok: false, unsupported: 'sums_inconsistent' };
  }

  const { issuer, recipient } = document;
  // Checked by `missingOf`; the fallbacks keep the types honest.
  const number = document.number ?? '';
  const invoiceDate = document.invoiceDate ?? '';
  const sellerEmail = xmlText(issuer.email ?? '');
  const buyerEmail = xmlText(extras.buyerEmail ?? '');
  const notes = [document.subject, ...document.notices]
    .map((note) => xmlText(note).trim())
    .filter((note) => note !== '');
  const bank = issuer.bank;
  const iban = bank?.iban.replace(/\s+/g, '').toUpperCase() ?? '';
  const bic = bank?.bic?.replace(/\s+/g, '').toUpperCase() ?? '';
  const service = document.service;

  const tree = {
    '?xml': { '@_version': '1.0', '@_encoding': 'UTF-8' },
    'rsm:CrossIndustryInvoice': {
      '@_xmlns:rsm': 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
      '@_xmlns:ram':
        'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
      '@_xmlns:qdt': 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
      '@_xmlns:udt': 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
      'rsm:ExchangedDocumentContext': {
        'ram:BusinessProcessSpecifiedDocumentContextParameter': { 'ram:ID': BUSINESS_PROCESS_ID },
        'ram:GuidelineSpecifiedDocumentContextParameter': { 'ram:ID': XRECHNUNG_SPECIFICATION_ID },
      },
      'rsm:ExchangedDocument': {
        'ram:ID': xmlText(number),
        'ram:TypeCode': INVOICE_TYPE_CODE,
        'ram:IssueDateTime': date102(invoiceDate),
        ...(notes.length > 0
          ? { 'ram:IncludedNote': notes.map((note) => ({ 'ram:Content': note })) }
          : {}),
      },
      'rsm:SupplyChainTradeTransaction': {
        'ram:IncludedSupplyChainTradeLineItem': document.items.map(lineItem),
        'ram:ApplicableHeaderTradeAgreement': {
          'ram:BuyerReference': xmlText(extras.buyerReference ?? document.reference ?? number),
          'ram:SellerTradeParty': {
            'ram:Name': xmlText(issuer.name),
            'ram:DefinedTradeContact': {
              'ram:PersonName': xmlText(issuer.owner ?? issuer.name),
              'ram:TelephoneUniversalCommunication': {
                'ram:CompleteNumber': xmlText(issuer.phone ?? ''),
              },
              'ram:EmailURIUniversalCommunication': { 'ram:URIID': sellerEmail },
            },
            'ram:PostalTradeAddress': address(issuer.addressLines, issuer.country),
            'ram:URIUniversalCommunication': {
              'ram:URIID': { '@_schemeID': SCHEME_EMAIL, '#text': sellerEmail },
            },
            'ram:SpecifiedTaxRegistration': [
              ...(issuer.vatId
                ? [{ 'ram:ID': { '@_schemeID': SCHEME_VAT_ID, '#text': xmlText(issuer.vatId) } }]
                : []),
              ...(issuer.taxNumber
                ? [
                    {
                      'ram:ID': {
                        '@_schemeID': SCHEME_TAX_NUMBER,
                        '#text': xmlText(issuer.taxNumber),
                      },
                    },
                  ]
                : []),
            ],
          },
          'ram:BuyerTradeParty': {
            'ram:Name': xmlText(recipient.name),
            ...(recipient.contactPerson
              ? {
                  'ram:DefinedTradeContact': {
                    'ram:PersonName': xmlText(recipient.contactPerson),
                  },
                }
              : {}),
            'ram:PostalTradeAddress': address(recipient.addressLines, recipient.country ?? ''),
            'ram:URIUniversalCommunication': {
              'ram:URIID': { '@_schemeID': SCHEME_EMAIL, '#text': buyerEmail },
            },
            ...(recipient.vatId
              ? {
                  'ram:SpecifiedTaxRegistration': {
                    'ram:ID': { '@_schemeID': SCHEME_VAT_ID, '#text': xmlText(recipient.vatId) },
                  },
                }
              : {}),
          },
          ...(document.reference
            ? {
                'ram:BuyerOrderReferencedDocument': {
                  'ram:IssuerAssignedID': xmlText(document.reference),
                },
              }
            : {}),
        },
        'ram:ApplicableHeaderTradeDelivery':
          service && 'date' in service
            ? {
                'ram:ActualDeliverySupplyChainEvent': {
                  'ram:OccurrenceDateTime': date102(service.date),
                },
              }
            : {},
        'ram:ApplicableHeaderTradeSettlement': {
          // BT-83 Remittance information: the invoice number, as on the GiroCode (R-PAY-01).
          'ram:PaymentReference': xmlText(number),
          'ram:InvoiceCurrencyCode': 'EUR',
          'ram:SpecifiedTradeSettlementPaymentMeans':
            bank && iban !== ''
              ? {
                  'ram:TypeCode': PAYMENT_MEANS_SEPA_TRANSFER,
                  'ram:PayeePartyCreditorFinancialAccount': {
                    'ram:IBANID': xmlText(iban),
                    ...(bank.holder.trim() !== ''
                      ? { 'ram:AccountName': xmlText(bank.holder) }
                      : {}),
                  },
                  ...(bic !== ''
                    ? {
                        'ram:PayeeSpecifiedCreditorFinancialInstitution': {
                          'ram:BICID': xmlText(bic),
                        },
                      }
                    : {}),
                }
              : { 'ram:TypeCode': PAYMENT_MEANS_NOT_DEFINED },
          'ram:ApplicableTradeTax': groups.map((group) => {
            const reason = exemptionReason(group.code);
            // BT-116: the items of the group less the discount on the total (one group only).
            const basis = group.netCents - (groups.length === 1 ? allowanceTotalCents : 0);
            return {
              'ram:CalculatedAmount': amount(group.taxCents),
              'ram:TypeCode': 'VAT',
              ...(reason ? { 'ram:ExemptionReason': reason } : {}),
              'ram:BasisAmount': amount(basis),
              'ram:CategoryCode': group.category,
              'ram:RateApplicablePercent': percent(group.rateBp),
            };
          }),
          ...(service && 'start' in service
            ? {
                'ram:BillingSpecifiedPeriod': {
                  'ram:StartDateTime': date102(service.start),
                  'ram:EndDateTime': date102(service.end),
                },
              }
            : {}),
          ...(allowanceTotalCents !== 0 && onlyGroup
            ? {
                'ram:SpecifiedTradeAllowanceCharge': {
                  'ram:ChargeIndicator': { 'udt:Indicator': 'false' },
                  'ram:ActualAmount': amount(allowanceTotalCents),
                  'ram:Reason': DISCOUNT_REASON,
                  'ram:CategoryTradeTax': categoryTax(onlyGroup),
                },
              }
            : {}),
          'ram:SpecifiedTradePaymentTerms': {
            ...(document.paymentTermDays !== null
              ? {
                  'ram:Description': `Zahlbar innerhalb von ${String(document.paymentTermDays)} Tagen`,
                }
              : {}),
            ...(document.dueDate ? { 'ram:DueDateDateTime': date102(document.dueDate) } : {}),
          },
          'ram:SpecifiedTradeSettlementHeaderMonetarySummation': {
            'ram:LineTotalAmount': amount(totals.lineTotalCents),
            'ram:ChargeTotalAmount': amount(0),
            'ram:AllowanceTotalAmount': amount(totals.allowanceTotalCents),
            'ram:TaxBasisTotalAmount': amount(totals.taxBasisCents),
            'ram:TaxTotalAmount': { '@_currencyID': 'EUR', '#text': amount(totals.taxCents) },
            'ram:GrandTotalAmount': amount(totals.grandTotalCents),
            'ram:TotalPrepaidAmount': amount(0),
            'ram:DuePayableAmount': amount(totals.duePayableCents),
          },
        },
      },
    },
  };

  const builder = new XMLBuilder({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
    format: true,
    indentBy: '  ',
    suppressEmptyNode: false,
    processEntities: true,
  });
  const xml: unknown = builder.build(tree);
  if (typeof xml !== 'string') throw new Error('The XML serializer returned no text');
  return { ok: true, xml, totals };
}
