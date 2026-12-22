// What the offers module gets from outside: the PDF renderer. Exchangeable, so tests can make it
// fail without touching `packages/pdf`.
import { renderOfferPdf, type RenderOfferPdf } from '@billjack/pdf';

export interface OffersDeps {
  readonly renderPdf: RenderOfferPdf;
}

export const defaultDeps: OffersDeps = { renderPdf: renderOfferPdf };
