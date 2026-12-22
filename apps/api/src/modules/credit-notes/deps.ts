// What the corrections module gets from outside: the PDF renderer. Exchangeable, so tests can
// make it fail (R-NUM-02) or record what it was given.
import { renderInvoicePdf, type RenderInvoicePdf } from '@billjack/pdf';

export interface CreditNotesDeps {
  readonly renderPdf: RenderInvoicePdf;
}

export const defaultDeps: CreditNotesDeps = { renderPdf: renderInvoicePdf };
