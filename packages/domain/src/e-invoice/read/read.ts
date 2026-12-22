// Reading an e-invoice (RCP-13): XRechnung/ZUGFeRD/Factur-X as CII, XRechnung/Peppol as UBL 2.1.
// The file comes from outside and is treated as hostile: limited size, no document type or
// entity declarations at all (XXE is impossible, nothing is ever loaded), limited nesting and
// number of lines. The syntax is recognised by the namespace of the document, not by a name.
import { hasXmlDeclarations, isWellFormedXml, parseXmlSafely } from '../../shared/safe-xml.ts';
import { ciiLineCount, readCii } from './cii.ts';
import {
  E_INVOICE_MAX_CHARS,
  E_INVOICE_MAX_DEPTH,
  E_INVOICE_MAX_LINES,
  type EInvoice,
  type EInvoiceReadResult,
} from './model.ts';
import { readUbl, ublLineCount } from './ubl.ts';

const CII_NAMESPACE = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const UBL_NAMESPACES = [
  'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
];

const refuse = (reason: Exclude<EInvoiceReadResult, { ok: true }>['reason']) =>
  ({ ok: false, reason }) as const;

/** Reads the text of an XML file as an e-invoice, or says why it is not one. */
export function readEInvoice(text: string): EInvoiceReadResult {
  if (text.length > E_INVOICE_MAX_CHARS) return refuse('too_large');
  if (hasXmlDeclarations(text)) return refuse('declarations');
  if (!isWellFormedXml(text)) return refuse('xml_invalid');
  const cii = text.includes(CII_NAMESPACE);
  const ubl = UBL_NAMESPACES.some((namespace) => text.includes(namespace));
  if (!cii && !ubl) return refuse('not_an_e_invoice');

  let document: unknown;
  try {
    document = parseXmlSafely(text, E_INVOICE_MAX_DEPTH);
  } catch {
    // Too deep, or a name that could pollute objects: the parser refuses, so do we.
    return refuse('xml_invalid');
  }
  if (Math.max(ciiLineCount(document), ublLineCount(document)) > E_INVOICE_MAX_LINES) {
    return refuse('too_many_lines');
  }
  const invoice = (cii ? readCii(document) : null) ?? (ubl ? readUbl(document) : null);
  return invoice === null ? refuse('not_an_e_invoice') : { ok: true, invoice };
}

/** Reads the bytes of a file as UTF-8 XML (a byte order mark is dropped); other encodings are refused. */
export function readEInvoiceBytes(bytes: Uint8Array): EInvoiceReadResult {
  if (bytes.length > E_INVOICE_MAX_CHARS) return refuse('too_large');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return refuse('xml_invalid');
  }
  return readEInvoice(text);
}

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/**
 * True when the sums of the e-invoice add up (EN 16931 BR-CO-10 … BR-CO-16): the lines give the
 * line total, line total − allowances + charges the tax basis, the VAT breakdown the tax basis and
 * the tax total, basis + tax the grand total, and grand total − prepaid + rounding the amount due.
 * A required sum that is missing or unreadable counts as not adding up.
 */
export function eInvoiceSumsAddUp(invoice: EInvoice): boolean {
  const totals = invoice.totals;
  const grand = totals.grandTotalCents;
  const basis = totals.taxBasisCents;
  if (grand === null || basis === null) return false;
  const tax = totals.taxCents ?? 0;

  if (invoice.lines.length > 0) {
    const nets = invoice.lines.map((line) => line.netCents);
    if (nets.some((net) => net === null) || totals.lineTotalCents === null) return false;
    if (sum(nets.map((net) => net ?? 0)) !== totals.lineTotalCents) return false;
  }
  if (totals.lineTotalCents !== null) {
    const expected =
      totals.lineTotalCents - (totals.allowanceTotalCents ?? 0) + (totals.chargeTotalCents ?? 0);
    if (expected !== basis) return false;
  }
  if (invoice.taxGroups.length > 0) {
    const groups = invoice.taxGroups;
    if (groups.some((group) => group.basisCents === null || group.taxCents === null)) return false;
    if (sum(groups.map((group) => group.basisCents ?? 0)) !== basis) return false;
    if (sum(groups.map((group) => group.taxCents ?? 0)) !== tax) return false;
  } else if (totals.taxCents === null) {
    return false;
  }
  if (basis + tax !== grand) return false;
  if (totals.duePayableCents !== null) {
    const due = grand - (totals.prepaidCents ?? 0) + (totals.roundingCents ?? 0);
    if (due !== totals.duePayableCents) return false;
  }
  return true;
}
