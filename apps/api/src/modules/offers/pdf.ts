// The PDF of an offer: a finalized offer is always delivered from the stored file, never rendered
// again; a draft is rendered fresh, marked as a draft and never stored.
import { createHash } from 'node:crypto';
import { fileResponse, files, type Ctx } from '../../kernel/index.ts';
import { getTaxStatusAt } from '../settings/public.ts';
import type { OffersDeps } from './deps.ts';
import * as repo from './repo.ts';
import {
  buildOfferDocument,
  contentOf,
  pdfFailed,
  previewIssuer,
  renderOffer,
  requireRow,
} from './service.ts';

/** `GET /offers/:id/pdf` */
export async function offerPdfResponse(
  ctx: Ctx,
  deps: OffersDeps,
  id: string,
  download: boolean,
): Promise<Response> {
  const disposition = download ? 'attachment' : 'inline';
  const row = await requireRow(ctx, id);
  if (row.finalizedAt !== null && row.pdfFileId !== null) {
    return fileResponse(await files.read(ctx, row.pdfFileId), disposition);
  }
  const today = ctx.clock.today();
  const content = contentOf(row, await repo.loadItems(ctx, id));
  const status = await getTaxStatusAt(ctx, content.offerDate ?? today);
  const issuer = await previewIssuer(ctx, today);
  let document;
  try {
    document = await buildOfferDocument(
      ctx,
      content,
      null,
      issuer,
      status?.regime === 'standard' ? null : (status?.regime ?? null),
    );
  } catch {
    throw pdfFailed();
  }
  const bytes = await renderOffer(ctx, deps, document, content.validUntil);
  return fileResponse(
    {
      ref: {
        id: row.id,
        name: 'Angebot Entwurf.pdf',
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
