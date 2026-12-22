// Cancelling a finalized receipt nothing is paid on (R-BEL-03). With `reenter`, a new draft with
// the same content and the same file is made in the same transaction – the way to correct a
// mistake: the old receipt stays as it was, cancelled.
import { receiptEvents, type CancelReceiptRequest, type Receipt } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { alreadyCancelled, hasPayments, notFinalizedError } from './errors.ts';
import * as repo from './repo.ts';
import { contentOf, insertDraft, requireReceipt, requireRow } from './service.ts';

/** `POST /receipts/:id/cancel` */
export async function cancelReceipt(
  ctx: Ctx,
  id: string,
  request: CancelReceiptRequest,
): Promise<{ receipt: Receipt; draft: Receipt | null }> {
  const row = await requireRow(ctx, id, { lock: true });
  if (row.finalizedAt === null) throw notFinalizedError();
  if (row.cancelledAt !== null) throw alreadyCancelled();
  // "Nothing paid" means the open amount is still the total.
  if (row.openCents !== row.grossCents) throw hasPayments();

  await repo.markCancelled(ctx, id, request.reason, ctx.clock.now());

  let draftId: string | null = null;
  if (request.reenter) {
    const content = contentOf(row, await repo.loadItems(ctx, id));
    draftId = await insertDraft(ctx, content, {
      source: row.source,
      file:
        row.fileId !== null && row.fileSha256 !== null
          ? { id: row.fileId, sha256: row.fileSha256 }
          : null,
      sourceTransactionId: row.sourceTransactionId,
      replacesReceiptId: id,
    });
  }
  await ctx.emit(
    receiptEvents.ReceiptCancelled,
    { receiptId: id, replacementId: draftId },
    {
      entity: { type: 'receipt', id },
      summary: `${row.direction === 'expense' ? 'Ausgabenbeleg' : 'Einnahmenbeleg'} storniert`,
    },
  );
  return {
    receipt: await requireReceipt(ctx, id),
    draft: draftId === null ? null : await requireReceipt(ctx, draftId),
  };
}
