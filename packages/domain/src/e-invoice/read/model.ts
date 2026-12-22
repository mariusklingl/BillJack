// What BillJack reads from an e-invoice (RCP-13): the fields of EN 16931 a
// receipt needs, in both syntaxes – UN/CEFACT CII (XRechnung, ZUGFeRD/Factur-X) and OASIS UBL 2.1.
// Every value is as written in the file, checked for its form; amounts in cents (never a float).
// A field the file lacks or writes in a form BillJack does not read is `null`.
import type { EInvoiceSyntax } from '@billjack/contracts';

export interface EInvoiceParty {
  /** BT-27 / BT-44. */
  readonly name: string | null;
  /** BT-31 / BT-48, scheme `VA`. */
  readonly vatId: string | null;
  /** BT-32, scheme `FC`. */
  readonly taxNumber: string | null;
}

export interface EInvoiceLine {
  /** BT-126. */
  readonly id: string | null;
  /** BT-153. */
  readonly name: string | null;
  /** BT-131: net amount of the line. */
  readonly netCents: number | null;
  /** BT-151 / BT-152. */
  readonly category: string | null;
  readonly rateBp: number | null;
}

/** BG-23: one VAT category and rate of the document. */
export interface EInvoiceTaxGroup {
  /** BT-118, e.g. `S`, `Z`, `E`, `AE`. */
  readonly category: string | null;
  /** BT-119 in basis points (19 % = 1900). */
  readonly rateBp: number | null;
  /** BT-116. */
  readonly basisCents: number | null;
  /** BT-117. */
  readonly taxCents: number | null;
}

/** BG-22. */
export interface EInvoiceTotals {
  /** BT-106. */
  readonly lineTotalCents: number | null;
  /** BT-107. */
  readonly allowanceTotalCents: number | null;
  /** BT-108. */
  readonly chargeTotalCents: number | null;
  /** BT-109. */
  readonly taxBasisCents: number | null;
  /** BT-110 (in the document currency). */
  readonly taxCents: number | null;
  /** BT-112. */
  readonly grandTotalCents: number | null;
  /** BT-113. */
  readonly prepaidCents: number | null;
  /** BT-114. */
  readonly roundingCents: number | null;
  /** BT-115. */
  readonly duePayableCents: number | null;
}

export interface EInvoice {
  readonly syntax: EInvoiceSyntax;
  /** BT-24, e.g. `urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`. */
  readonly specification: string | null;
  /** BT-3 (UNTDID 1001): `380` invoice, `381` credit note … */
  readonly typeCode: string | null;
  /** A UBL `CreditNote` document. */
  readonly isCreditNoteDocument: boolean;
  /** BT-1. */
  readonly number: string | null;
  /** BT-2. */
  readonly issueDate: string | null;
  /** BT-9. */
  readonly dueDate: string | null;
  /** BT-5. */
  readonly currency: string | null;
  readonly seller: EInvoiceParty;
  readonly buyer: EInvoiceParty;
  /** BT-84: the account to pay to. */
  readonly payeeIban: string | null;
  /** BT-72. */
  readonly deliveryDate: string | null;
  /** BT-73 / BT-74 – both or none. */
  readonly period: { readonly start: string; readonly end: string } | null;
  readonly lines: readonly EInvoiceLine[];
  readonly taxGroups: readonly EInvoiceTaxGroup[];
  readonly totals: EInvoiceTotals;
}

/** Why a file is not read as an e-invoice at all. */
export type EInvoiceRefusal =
  /** Larger than `E_INVOICE_MAX_CHARS`. */
  | 'too_large'
  /** A document type or entity declaration (XXE, entity expansion). */
  | 'declarations'
  /** Not well-formed XML, or nested too deep. */
  | 'xml_invalid'
  /** Well-formed, but neither a CII nor a UBL invoice. */
  | 'not_an_e_invoice'
  /** More than `E_INVOICE_MAX_LINES` lines. */
  | 'too_many_lines';

export type EInvoiceReadResult =
  | { readonly ok: true; readonly invoice: EInvoice }
  | { readonly ok: false; readonly reason: EInvoiceRefusal };

/** Characters of XML read at most (5 MB of text; an e-invoice is far smaller). */
export const E_INVOICE_MAX_CHARS = 5 * 1024 * 1024;
/** Lines read at most. */
export const E_INVOICE_MAX_LINES = 2000;
/** The deepest nesting a CII or UBL invoice needs is about 10; far deeper is refused. */
export const E_INVOICE_MAX_DEPTH = 40;
