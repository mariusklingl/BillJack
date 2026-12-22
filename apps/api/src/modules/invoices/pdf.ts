// The PDF of an invoice (R-RE-05): a finalized invoice is always delivered from the stored file,
// never rendered again; a draft is rendered fresh, marked as a draft and never stored.
import { createHash } from 'node:crypto';
import type { DocumentSnapshot } from '@billjack/contracts';
import { buildDocumentSnapshot } from '@billjack/domain';
import type { DocumentAssets, PaymentCodeInput } from '@billjack/pdf';
import { AppError, fileResponse, files, type Ctx } from '../../kernel/index.ts';
import { getBillingRecipient } from '../contacts/public.ts';
import { getTaxStatusAt } from '../settings/public.ts';
import { taxDateOf } from './check.ts';
import type { InvoicesDeps } from './deps.ts';
import * as repo from './repo.ts';
import {
  contentOf,
  documentLayout,
  previewIssuer,
  refuseCorrection,
  requireRow,
} from './service.ts';

const pdfFailed = (): AppError =>
  new AppError(502, 'INVOICE_PDF_FAILED', 'The PDF could not be created');

async function logoOf(ctx: Ctx, fileId: string | null): Promise<DocumentAssets['logo']> {
  if (fileId === null) return null;
  const { ref, bytes } = await files.read(ctx, fileId);
  return ref.mime === 'image/png' || ref.mime === 'image/jpeg' ? { bytes, mime: ref.mime } : null;
}

/**
 * Lays out a document with the letterhead and logo of the workspace, and – R-PAY-01 – the GiroCode
 * built from this very `document` (`documentPaymentCode`), when there is one.
 */
export async function renderDocument(
  ctx: Ctx,
  deps: InvoicesDeps,
  document: DocumentSnapshot,
  paymentCode: PaymentCodeInput | null = null,
): Promise<Uint8Array> {
  const layout = await documentLayout(ctx);
  const logo = await logoOf(ctx, document.issuer.logoFileId);
  try {
    return await deps.renderPdf(document, layout, paymentCode ? { logo, paymentCode } : { logo });
  } catch {
    // The renderer's message may quote the document; it is neither logged nor returned.
    throw pdfFailed();
  }
}

/** The file name of an invoice: `Rechnung RE-2048.pdf`, a draft `Rechnung Entwurf.pdf`. */
export const pdfName = (number: string | null, title = 'Rechnung'): string =>
  `${title} ${number ?? 'Entwurf'}.pdf`;

/** `GET /invoices/:id/pdf` */
export async function invoicePdfResponse(
  ctx: Ctx,
  deps: InvoicesDeps,
  id: string,
  download: boolean,
): Promise<Response> {
  const disposition = download ? 'attachment' : 'inline';
  const row = await requireRow(ctx, id);
  if (row.finalizedAt !== null && row.pdfFileId !== null) {
    return fileResponse(await files.read(ctx, row.pdfFileId), disposition);
  }
  // The preview of a correction draft is calculated differently: `GET /corrections/:id/pdf`.
  refuseCorrection(row);
  const today = ctx.clock.today();
  const content = contentOf(row, await repo.loadItems(ctx, id));
  const status = await getTaxStatusAt(ctx, taxDateOf(content, today));
  const greeting = content.contactId
    ? (await getBillingRecipient(ctx, content.contactId)).greeting
    : null;
  let document: DocumentSnapshot;
  try {
    document = buildDocumentSnapshot({
      number: null,
      content,
      issuer: await previewIssuer(ctx, today),
      taxMode: status?.regime === 'standard' ? null : (status?.regime ?? null),
      greeting,
    });
  } catch {
    throw pdfFailed();
  }
  const bytes = await renderDocument(ctx, deps, document);
  return fileResponse(
    {
      ref: {
        id: row.id,
        name: pdfName(null),
        mime: 'application/pdf',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        createdAt: ctx.clock.now().toISOString(),
      },
      bytes,
    },
    disposition,
  );
}
