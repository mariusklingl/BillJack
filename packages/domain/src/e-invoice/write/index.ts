// Writing e-invoices (INV-20): XRechnung 3.0 as UN/CEFACT CII.
//   import { buildXRechnung } from '@billjack/domain/e-invoice';
export {
  buildXRechnung,
  splitAddress,
  xmlText,
  type EInvoiceMissing,
  type EInvoiceUnsupported,
  type XRechnungExtras,
  type XRechnungResult,
  type XRechnungTotals,
} from './xrechnung.ts';
export { FALLBACK_UNIT_CODE, unitCodeOf, XRECHNUNG_SPECIFICATION_ID } from './codes.ts';
export { centsToXmlAmount, xmlAmountToCents } from './amounts.ts';
