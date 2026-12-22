// What the invoices module gets from outside: the PDF renderer. Exchangeable, so tests can make
// it fail (R-NUM-02) without touching `packages/pdf`.
import { renderInvoicePdf, type RenderInvoicePdf } from '@billjack/pdf';

export interface InvoicesDeps {
  readonly renderPdf: RenderInvoicePdf;
}

export const defaultDeps: InvoicesDeps = { renderPdf: renderInvoicePdf };
