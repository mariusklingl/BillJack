// What other modules may use from dunning: sending a letter (delivery, 3.2) and the worklist
// "Zu erledigen" (invoices that could get a reminder now). Nothing here sends anything.
import type { DunningCandidate, DunningNotice, FileRef } from '@billjack/contracts';
import { files, type Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';
import { listCandidates, noticeOf } from './service.ts';

/** The letter; `null` if unknown in this workspace. */
export async function getDunningNotice(ctx: Ctx, id: string): Promise<DunningNotice | null> {
  const row = await repo.findNotice(ctx, id);
  return row ? noticeOf(ctx, row) : null;
}

/** The stored PDF of a letter – for sending; `null` if unknown. */
export async function getDunningNoticePdf(
  ctx: Ctx,
  id: string,
): Promise<{ ref: FileRef; bytes: Uint8Array } | null> {
  const row = await repo.findNotice(ctx, id);
  return row ? files.read(ctx, row.pdfFileId) : null;
}

/** Marks the first sending of a letter; later calls change nothing. */
export async function markDunningNoticeSent(ctx: Ctx, id: string, at: Date): Promise<void> {
  const row = await repo.findNotice(ctx, id, { lock: true });
  if (!row || row.sentAt !== null) return;
  await repo.markSent(ctx, id, at);
}

/**
 * For the worklist: overdue invoices for which a level is due now (the highest level whose days
 * have passed and that is higher than the last letter), earliest due first. Suggestions only.
 */
export function listDunnableInvoices(ctx: Ctx): Promise<DunningCandidate[]> {
  return listCandidates(ctx, 'due');
}
