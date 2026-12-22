// Documents as PDF. The interface (`contract.ts`) is fixed; `render.ts` fulfils it.
//   import { renderInvoicePdf } from '@billjack/pdf';
export type {
  AssetRegisterPdfInput,
  DocumentAssets,
  DunningPdfInput,
  RenderDunningPdf,
  EuerPdfInput,
  OfferPdfInput,
  RenderOfferPdf,
  PaymentCode as PaymentCodeInput,
  RenderAssetRegisterPdf,
  RenderEuerPdf,
  RenderInvoicePdf,
} from './contract.ts';
export { PaymentCode, PAYMENT_CODE_SIZE_MM } from './parts/payment-code.ts';
export { renderInvoicePdf, renderOfferPdf } from './render.ts';
export { renderDunningPdf } from './dunning.ts';
export { renderEuerPdf } from './parts/euer.ts';
export { renderAssetRegisterPdf } from './parts/asset-register.ts';
