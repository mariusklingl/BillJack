// What dunning gets from outside: the PDF renderer. Exchangeable, so tests can make it fail.
import { renderDunningPdf, type RenderDunningPdf } from '@billjack/pdf';

export interface DunningDeps {
  readonly renderPdf: RenderDunningPdf;
}

export const defaultDeps: DunningDeps = { renderPdf: renderDunningPdf };
