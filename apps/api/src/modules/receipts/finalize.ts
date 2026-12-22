// Finalizing (R-BEL-03): one transaction, all or nothing. Lock the receipt → revision → check →
// total, § 13b values, retention → items with their final values → the receipt → event. A repeated
// request finds the receipt finalized and answers with it; no second event is raised.
import { receiptEvents, type FinalizeReceiptRequest, type Receipt } from '@billjack/contracts';
import {
  foreignRate,
  receiptStatus,
  receiptTotal,
  retainUntil,
  reverseChargeResult,
} from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import { runCheck } from './check.ts';
import { incompleteError, staleError } from './errors.ts';
import * as repo from './repo.ts';
import { contentColumns, itemColumns, requireReceipt, requireRow } from './service.ts';

/** `POST /receipts/:id/finalize` */
export async function finalizeReceipt(
  ctx: Ctx,
  id: string,
  request: FinalizeReceiptRequest,
): Promise<Receipt> {
  const row = await requireRow(ctx, id, { lock: true });
  // Finalized already (a repeated request): the receipt as it is, no second event.
  if (row.finalizedAt !== null) return requireReceipt(ctx, id);
  if (row.revision !== request.revision) throw staleError();

  const { findings, content } = await runCheck(ctx, row, await repo.loadItems(ctx, id));
  const blockers = findings.filter((finding) => finding.severity === 'blocker');
  if (blockers.length > 0) throw incompleteError(blockers);

  const grossCents = receiptTotal(content.items);
  // R-KU-09: when the tax arises follows from the kind of case – service day (at a period its
  // last day) and invoice date; in foreign currency the base entered in EUR (R-BEL-05). What is
  // missing is assumed and stored with the result. The check made sure the receipt date is there.
  const charge =
    content.reverseCharge === 'none'
      ? null
      : reverseChargeResult({
          kind: content.reverseCharge,
          grossCents,
          foreignCurrency: content.original !== null,
          baseInputCents: content.reverseChargeBaseCents ?? null,
          serviceDay: content.serviceDate ?? content.servicePeriodEnd,
          invoiceDate: content.receiptDate,
        });
  // R-BEL-05: the rate of a foreign amount – estimated from the EUR amounts entered until a
  // payment settles the receipt (the allocation then stores the rate of the payment).
  const exchangeRate =
    content.original !== null && grossCents > 0
      ? foreignRate(content.original.amountCents, grossCents)
      : null;
  const now = ctx.clock.now();

  // Items first: once `finalized_at` is set, the trigger locks them.
  await repo.replaceItems(ctx, id, itemColumns(content));
  await repo.updateReceipt(ctx, id, {
    ...contentColumns(content),
    status: receiptStatus({ grossCents, openCents: grossCents, cancelled: false }),
    grossCents,
    openCents: grossCents,
    rcBaseCents: charge?.baseCents ?? null,
    rcTaxCents: charge?.taxCents ?? null,
    rcPeriod: charge?.period ?? null,
    rcAssumptions: charge === null ? [] : [...charge.assumptions],
    exchangeRate,
    exchangeRateSource: exchangeRate === null ? null : 'estimated',
    finalizedAt: now,
    retainUntil: retainUntil(ctx.clock.today()),
  });

  await ctx.emit(
    receiptEvents.ReceiptFinalized,
    {
      receiptId: id,
      direction: content.direction,
      contactId: content.contactId,
      // The check made sure the date is there.
      receiptDate: content.receiptDate ?? ctx.clock.today(),
      dueDate: content.dueDate,
      grossCents,
      paymentMethod: content.paymentMethod,
      paidOn: content.paidOn,
      sourceTransactionId: row.sourceTransactionId,
      reverseCharge: content.reverseCharge,
      fileId: row.fileId,
    },
    {
      entity: { type: 'receipt', id },
      summary: `${content.direction === 'expense' ? 'Ausgabenbeleg' : 'Einnahmenbeleg'} festgeschrieben`,
    },
  );
  return requireReceipt(ctx, id);
}
