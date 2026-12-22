// The e-invoice in a stored file (RCP-13, R-KU-05) – one function for every way a file comes in:
// a mail attachment (inbox) and an upload by hand (receipts). The type of the file is the one the
// kernel detected from its content when storing it, never a name or a declared type:
// - an XML file must be an e-invoice – otherwise `unreadable`;
// - a PDF may carry one as an embedded file (ZUGFeRD / Factur-X) – the first readable one counts;
//   a PDF without one, or with none that can be read, is a plain receipt (`null`);
// - anything else (pictures) carries none (`null`).
import { RECEIPT_E_INVOICE_MIME_TYPE } from '@billjack/contracts';
import type { EInvoice } from './model.ts';
import { extractEmbeddedXml } from './pdf-embedded.ts';
import { readEInvoice, readEInvoiceBytes } from './read.ts';

export interface EInvoiceFileReading {
  readonly invoice: EInvoice;
  /** The XML was embedded in a PDF (ZUGFeRD / Factur-X). */
  readonly embedded: boolean;
}

/** The e-invoice in a file, if there is one; `unreadable` for an XML file that is none. */
export function readEInvoiceFile(
  mime: string,
  bytes: Uint8Array,
): EInvoiceFileReading | 'unreadable' | null {
  if (mime === RECEIPT_E_INVOICE_MIME_TYPE) {
    const result = readEInvoiceBytes(bytes);
    return result.ok ? { invoice: result.invoice, embedded: false } : 'unreadable';
  }
  if (mime === 'application/pdf') {
    for (const xml of extractEmbeddedXml(bytes)) {
      const result = readEInvoice(xml);
      if (result.ok) return { invoice: result.invoice, embedded: true };
    }
  }
  return null;
}
